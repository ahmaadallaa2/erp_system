import base64
import hashlib
import json
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from io import StringIO
from unittest import mock

import httpx
from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.x509.oid import NameOID
from django.core.management import call_command
from django.test import SimpleTestCase, override_settings
from lxml import etree

from apps.core.tests.erp import ErpAtOnceTestCase, ErpTestCase
from apps.inventory.models import ProductUnit, Unit
from apps.returns.models import InvoiceReturn
from apps.users.roles import ROLE_ACCOUNTANT, ROLE_SALES_USER
from apps.zatca import qr, services, signing
from apps.zatca.api.serializers import UnitSerializer
from apps.zatca.models import FIRST_HASH, EInvoice, ZatcaUnit
from apps.zatca.secrets import SecretUnreadable, seal, unseal
from apps.zatca.xml import CAC, CBC, INVOICE

D = Decimal
NS = {"i": INVOICE, "cac": CAC, "cbc": CBC, "ds": signing.DS, "xades": signing.XADES}


class FakeZatca:
    """Answers like the servers of ZATCA, with a certificate authority of its own."""

    def __init__(self):
        self.key = ec.generate_private_key(ec.SECP256K1())
        self.name = x509.Name(
            [
                x509.NameAttribute(NameOID.DOMAIN_COMPONENT, "local"),
                x509.NameAttribute(NameOID.DOMAIN_COMPONENT, "gov"),
                x509.NameAttribute(NameOID.COMMON_NAME, "TEST-CA"),
            ]
        )
        self.asked, self.documents, self.answer = [], [], (200, {"validationResults": {"status": "PASS"}})
        self.transport = httpx.MockTransport(self.handle)

    def certificate(self, request):
        now = datetime.now(timezone.utc)
        built = (
            x509.CertificateBuilder()
            .subject_name(request.subject)
            .issuer_name(self.name)
            .public_key(request.public_key())
            .serial_number(x509.random_serial_number())
            .not_valid_before(now - timedelta(days=1))
            .not_valid_after(now + timedelta(days=365))
            .sign(self.key, hashes.SHA256())
        )
        body = base64.b64encode(built.public_bytes(serialization.Encoding.DER))
        return base64.b64encode(body).decode()

    def handle(self, request):
        path, body = request.url.path, json.loads(request.content)
        self.asked.append((path, dict(request.headers)))
        if path.endswith("/compliance"):
            if request.headers["otp"] != "123456":
                return httpx.Response(400, json={"errors": [{"code": "Invalid-OTP", "message": "The code is wrong"}]})
            self.request = x509.load_pem_x509_csr(base64.b64decode(body["csr"]))
            return httpx.Response(
                200, json={"requestID": 7, "binarySecurityToken": self.certificate(self.request), "secret": "trial"}
            )
        if path.endswith("/production/csids"):
            assert body == {"compliance_request_id": "7"}
            return httpx.Response(
                200, json={"requestID": 8, "binarySecurityToken": self.certificate(self.request), "secret": "real"}
            )
        self.documents.append((path, body))
        status, answer = self.answer
        if status is None:
            raise httpx.ConnectError("down")
        return httpx.Response(status, json=answer)


class Linked:
    """What a linked company needs. For a TestCase of `apps.core.tests.erp`."""

    @classmethod
    def setUpTestData(cls):
        super().setUpTestData()
        cls.company.name = "شركة الأفق"
        cls.company.tax_number, cls.company.commercial_record = "300000000000003", "1010010000"
        cls.company.vat_registered = True
        cls.company.save()
        cls.zatca_unit = ZatcaUnit.objects.create(
            company=cls.company, branch_name="Riyadh", industry="Trade", street="King Fahd", building_number="1234",
            district="Olaya", city="Riyadh", postal_code="12211",
        )  # fmt: skip

    def setUp(self):
        super().setUp()
        self.zatca = FakeZatca()

    def link(self):
        services.link(self.zatca_unit, "123456", self.zatca.transport)
        self.zatca.documents.clear()

    def business(self):
        for name, value in {
            "tax_number": "311111111111113", "street": "Tahlia", "building_number": "2222", "district": "Rawdah",
            "city": "Jeddah", "postal_code": "23434",
        }.items():  # fmt: skip
            setattr(self.customer, name, value)
        self.customer.save()

    def give_back(self, sale, quantity):
        item = sale.items.get()
        body = {
            "kind": "sales", "invoice": str(sale.pk), "date": "2026-11-02", "reason": "Broken", "warehouse": None,
            "lines": [{"item": str(item.pk), "quantity": quantity}],
        }  # fmt: skip
        made = self.client.post("/api/returns/", body, format="json").data
        reply = self.client.post(f"/api/returns/{made['id']}/post/")
        self.assertEqual(reply.status_code, 200, reply.data)
        return InvoiceReturn.objects.get(pk=made["id"])


@override_settings(ANALYTICS_FIXED_TODAY="2026-11-15")
class ZatcaTestCase(Linked, ErpTestCase):
    pass


@override_settings(ANALYTICS_FIXED_TODAY="2026-11-15")
class VatRateTests(Linked, ErpAtOnceTestCase):
    def test_a_new_rate_and_a_posting_do_not_block_each_other(self):
        self.link()
        self.sale()  # makes the VAT account, so that only the chain of ZATCA is left to wait for
        sale = self.sale(post=False)
        posted, changed = self.at_once(
            ("post", f"/api/sales/invoices/{sale.pk}/post/"), ("patch", "/api/company/", {"vat_rate": "5"}), hold=[sale]
        )
        self.assertEqual((posted.status_code, changed.status_code), (200, 200))
        sale.refresh_from_db()
        self.assertEqual((sale.status, sale.tax_amount), ("posted", D("6.00")))


class UnitTests(ZatcaTestCase):
    def test_a_line_in_cartons_is_issued_as_it_was_written(self):
        """100.00 for a carton of 12 is no price in cents for a piece: 12 x 8.33 is not 100."""
        self.link()
        carton = ProductUnit.objects.create(product=self.product, unit=Unit.objects.create(name="Carton", short_name="ctn"), factor=12)
        sale = self.sale(post=False)
        sale.items.all().delete()
        body = {
            "invoice": str(sale.pk), "product": str(self.product.pk), "unit": str(carton.pk), "entered_quantity": "2", "entered_price": "100",
        }  # fmt: skip
        self.assertEqual(self.client.post("/api/sales/invoice-items/", body, format="json").status_code, 201)
        self.assertEqual(self.client.post(f"/api/sales/invoices/{sale.pk}/post/").status_code, 200)
        issued = EInvoice.objects.get()
        line = etree.fromstring(issued.xml.encode()).find(".//cac:InvoiceLine", NS)
        found = [line.findtext(path, namespaces=NS) for path in ("cbc:InvoicedQuantity", "cbc:LineExtensionAmount", "cac:Price/cbc:PriceAmount")]
        self.assertEqual([D(value) for value in found], [D("2"), D("200"), D("100")])


class ChainTests(ZatcaTestCase):
    """The unit is read, a sale is posted, and then the unit is saved."""

    def setUp(self):
        super().setUp()
        self.link()

    def _next_place_is_free(self):
        self.zatca_unit.refresh_from_db()
        self.assertEqual((self.zatca_unit.counter, self.zatca_unit.last_hash), (1, EInvoice.objects.get().hash))
        if self.zatca_unit.linked_at:
            self.sale()
            self.assertEqual(sorted(EInvoice.objects.values_list("counter", flat=True)), [1, 2])

    def test_a_change_of_the_address(self):
        check = UnitSerializer.is_valid

        def with_a_sale(serializer, **options):
            result = check(serializer, **options)
            self.sale()
            return result

        with mock.patch.object(UnitSerializer, "is_valid", with_a_sale):
            reply = self.client.patch("/api/zatca/unit/", {"street": "Tahlia"}, format="json")
        self.assertEqual((reply.status_code, reply.data["street"]), (200, "Tahlia"))
        self._next_place_is_free()

    def test_linking_again(self):
        old = ZatcaUnit.objects.get(pk=self.zatca_unit.pk)
        self.sale()
        services.link(old, "123456", self.zatca.transport)
        self._next_place_is_free()

    def test_the_environment_belongs_to_the_certificates(self):
        old = ZatcaUnit.objects.get(pk=self.zatca_unit.pk)
        ZatcaUnit.objects.filter(pk=old.pk).update(environment="production" if old.environment != "production" else "simulation")
        services.link(old, "123456", self.zatca.transport)
        self.zatca_unit.refresh_from_db()
        self.assertEqual(self.zatca_unit.environment, old.environment)

    def test_unlinking(self):
        old = ZatcaUnit.objects.get(pk=self.zatca_unit.pk)
        self.sale()
        services.unlink(old)
        self._next_place_is_free()


class SigningTests(ZatcaTestCase):
    def test_a_simplified_invoice(self):
        self.link()
        sale = self.sale((self.product, "3", "33.33"))  # 99.99 + 15.00
        issued = sale.e_invoice
        self.assertEqual((issued.subtype, issued.counter, issued.previous_hash), ("simplified", 1, FIRST_HASH))
        root = etree.fromstring(issued.xml.encode())
        text = lambda path: root.xpath(f"string({path})", namespaces=NS)  # noqa: E731

        self.assertEqual(text("cbc:ID"), sale.invoice_number)
        self.assertEqual(text("cbc:InvoiceTypeCode/@name") + text("cbc:InvoiceTypeCode"), "0200000388")
        self.assertEqual(text("cac:AccountingSupplierParty//cbc:CompanyID"), "300000000000003")
        self.assertEqual(text("cac:LegalMonetaryTotal/cbc:PayableAmount"), "114.99")
        self.assertEqual(text("cac:TaxTotal[1]/cac:TaxSubtotal/cbc:TaxAmount"), "15.00")

        # The hash is that of the document without the parts that the signature added.
        self.assertEqual(base64.b64encode(signing.invoice_hash(root)).decode(), issued.hash)
        self.assertEqual(text("//ds:Reference[@Id='invoiceSignedData']/ds:DigestValue"), issued.hash)
        # The signature is that of the key in the certificate.
        certificate = x509.load_der_x509_certificate(base64.b64decode(text("//ds:X509Certificate")))
        signature = base64.b64decode(text("//ds:SignatureValue"))
        certificate.public_key().verify(signature, base64.b64decode(issued.hash), ec.ECDSA(hashes.SHA256()))
        # The signed properties hash to what the signature says, read from the finished document.
        properties = root.xpath("//xades:SignedProperties", namespaces=NS)[0]
        canonical = etree.tostring(properties, method="c14n", exclusive=True)
        digest = base64.b64encode(hashlib.sha256(canonical).hexdigest().encode()).decode()
        self.assertEqual(text("//ds:Reference[@URI='#xadesSignedProperties']/ds:DigestValue"), digest)
        self.assertEqual(text("//ds:X509IssuerName"), "CN=TEST-CA, DC=gov, DC=local")

        tags = qr.decode(issued.qr)
        self.assertEqual(sorted(tags), [1, 2, 3, 4, 5, 6, 7, 8, 9])
        self.assertEqual((tags[1].decode(), tags[4], tags[5], tags[6].decode()), ("شركة الأفق", b"114.99", b"15.00", issued.hash))
        self.assertEqual(text("cac:AdditionalDocumentReference[cbc:ID='QR']//cbc:EmbeddedDocumentBinaryObject"), issued.qr)

    def test_the_parts_are_in_the_order_of_the_schema(self):
        self.link()
        self.business()
        root = etree.fromstring(self.sale().e_invoice.xml.encode())
        names = [etree.QName(node).localname for node in root]
        self.assertEqual(
            names,
            ["UBLExtensions", "ProfileID", "ID", "UUID", "IssueDate", "IssueTime", "InvoiceTypeCode", "DocumentCurrencyCode",
             "TaxCurrencyCode", "AdditionalDocumentReference", "AdditionalDocumentReference", "AdditionalDocumentReference",
             "Signature", "AccountingSupplierParty", "AccountingCustomerParty", "Delivery", "PaymentMeans", "TaxTotal",
             "TaxTotal", "LegalMonetaryTotal", "InvoiceLine"],
        )  # fmt: skip

    def test_the_chain(self):
        self.link()
        first, second = self.sale().e_invoice, self.sale().e_invoice
        note = self.give_back(first.sales_invoice, "1").e_invoice
        self.assertEqual([first.counter, second.counter, note.counter], [1, 2, 3])
        self.assertEqual((second.previous_hash, note.previous_hash), (first.hash, second.hash))
        self.zatca_unit.refresh_from_db()
        self.assertEqual((self.zatca_unit.counter, self.zatca_unit.last_hash), (3, note.hash))

    def test_a_credit_note_names_its_invoice(self):
        self.link()
        sale = self.sale((self.product, "3", "10"))
        root = etree.fromstring(self.give_back(sale, "1").e_invoice.xml.encode())
        text = lambda path: root.xpath(f"string({path})", namespaces=NS)  # noqa: E731
        self.assertEqual(text("cbc:InvoiceTypeCode"), "381")
        self.assertEqual(text("cac:BillingReference//cbc:ID"), sale.invoice_number)
        self.assertEqual(text("cac:PaymentMeans/cbc:InstructionNote"), "Broken")
        self.assertEqual(text("cac:LegalMonetaryTotal/cbc:PayableAmount"), "11.50")

    def test_discounts_are_on_the_lines(self):
        self.link()
        sale = self.sale((self.product, "2", "50"), post=False)
        self.client.patch(f"/api/sales/invoices/{sale.pk}/", {"discount_amount": "10"}, format="json")
        self.client.post(f"/api/sales/invoices/{sale.pk}/post/")
        root = etree.fromstring(EInvoice.objects.get(sales_invoice=sale).xml.encode())
        line = root.find(f"{{{CAC}}}InvoiceLine")
        self.assertEqual(line.findtext(f"{{{CAC}}}AllowanceCharge/{{{CBC}}}Amount"), "10.00")
        self.assertEqual(line.findtext(f"{{{CBC}}}LineExtensionAmount"), "90.00")

    def test_a_product_without_vat_says_why(self):
        self.link()
        lease = self.new_product("Export", stock="5", cost="1", tax_category="Z")
        refused = self.sale((lease, "1", "50"), post=False)
        reply = self.client.post(f"/api/sales/invoices/{refused.pk}/post/")
        self.assertIn("must say why", str(reply.data))
        refused.refresh_from_db()
        self.assertEqual((refused.status, self.stock_of(lease)), ("draft", D("5")))  # nothing happened
        lease.tax_reason = "VATEX-SA-32"
        lease.save()
        self.client.post(f"/api/sales/invoices/{refused.pk}/post/")
        self.assertIn("VATEX-SA-32", EInvoice.objects.get(sales_invoice=refused).xml)


class LinkTests(ZatcaTestCase):
    def test_linking(self):
        self.link()
        self.assertTrue(self.zatca_unit.is_linked)
        self.assertEqual(unseal(self.zatca_unit.secret), "real")
        paths = [path.rsplit("e-invoicing/", 1)[1] for path, _ in self.zatca.asked]
        self.assertEqual(
            paths, ["simulation/compliance"] + ["simulation/compliance/invoices"] * 6 + ["simulation/production/csids"]
        )
        request = self.zatca.request
        self.assertEqual(request.public_key().curve.name, "secp256k1")
        self.assertIn(b"PREZATCA-Code-Signing", request.public_bytes(serialization.Encoding.DER))
        self.assertIn(b"300000000000003", request.public_bytes(serialization.Encoding.DER))

    def test_the_keys_are_sealed_and_never_shown(self):
        self.link()
        row = ZatcaUnit.objects.values().get(pk=self.zatca_unit.pk)
        self.assertNotIn("PRIVATE KEY", str(row))
        self.assertNotIn("real", (row["secret"], row["token"]))
        shown = json.dumps(self.client.get("/api/zatca/unit/").data, default=str)
        for secret in ("private_key", "token", "secret"):
            self.assertNotIn(secret, shown)

    def test_a_wrong_code_and_a_refused_sample(self):
        with self.assertRaisesMessage(Exception, "The code is wrong"):
            services.link(self.zatca_unit, "000000", self.zatca.transport)
        self.zatca.answer = (400, {"validationResults": {"errorMessages": [{"code": "BR-1", "message": "No"}]}})
        with self.assertRaisesMessage(Exception, "BR-1: No"):
            services.link(self.zatca_unit, "123456", self.zatca.transport)
        self.zatca_unit.refresh_from_db()
        self.assertFalse(self.zatca_unit.is_linked)
        self.assertEqual(self.zatca_unit.private_key, "")

    def test_what_is_missing(self):
        self.client.patch("/api/zatca/unit/", {"street": "", "building_number": "12"}, format="json")
        self.assertEqual(self.client.patch("/api/zatca/unit/", {"building_number": "12"}, format="json").status_code, 400)
        read = self.client.patch("/api/zatca/unit/", {"street": ""}, format="json").data
        self.assertEqual(read["missing"], ["street"])
        reply = self.client.post("/api/zatca/unit/link/", {"otp": "123456"}, format="json")
        self.assertIn("street", str(reply.data))
        self.assertEqual(self.client.post("/api/zatca/unit/link/", {"otp": "12"}, format="json").status_code, 400)

    def test_who(self):
        self.as_user(self.person("accountant", ROLE_ACCOUNTANT))
        self.assertEqual(self.client.get("/api/zatca/unit/").status_code, 403)
        self.assertEqual(self.client.get("/api/zatca/documents/").status_code, 200)
        self.as_user(self.person("rep", ROLE_SALES_USER))
        self.assertEqual(self.client.get("/api/zatca/documents/").status_code, 403)


class SendTests(ZatcaTestCase):
    def send(self, issued):
        return services.send(issued.pk, self.zatca.transport)

    def test_a_simplified_one_is_reported_and_a_standard_one_cleared(self):
        self.link()
        self.assertEqual(self.send(self.sale().e_invoice).status, "accepted")
        self.business()
        self.zatca.answer = (202, {"clearedInvoice": "PHhtbC8+", "validationResults": {"warningMessages": [{"code": "W1", "message": "Hm"}]}})
        standard = self.send(self.sale().e_invoice)
        self.assertEqual((standard.subtype, standard.status, standard.messages), ("standard", "warned", ["W1: Hm"]))
        self.assertEqual(standard.cleared_xml, "PHhtbC8+")
        paths = [path.rsplit("simulation", 1)[1] for path, _ in self.zatca.documents]
        self.assertEqual(paths, ["/invoices/reporting/single", "/invoices/clearance/single"])
        body = self.zatca.documents[0][1]
        self.assertEqual(hashlib.sha256().name, "sha256")
        self.assertEqual(base64.b64decode(body["invoice"]).decode()[:5], "<?xml")
        headers = self.zatca.asked[-1][1]
        self.assertEqual((headers["clearance-status"], headers["accept-version"]), ("1", "V2"))

    def test_the_code_of_a_cleared_invoice_is_that_of_zatca(self):
        self.link()
        self.business()
        issued = self.sale().e_invoice
        stamped = issued.xml.replace(issued.qr, "U1RBTVA=")
        self.zatca.answer = (200, {"clearedInvoice": base64.b64encode(stamped.encode()).decode()})
        self.assertEqual(self.send(issued).qr, "U1RBTVA=")

    def test_a_request_of_a_user_ends_in_time(self):
        self.link()
        self.sale()
        done = services.send_waiting(self.company, self.zatca.transport, seconds=-1)
        self.assertEqual(done, {"sent": 0, "rejected": 0, "waiting": 1})

    def test_a_business_without_an_address(self):
        self.link()
        self.customer.tax_number = "311111111111113"
        self.customer.save()
        sale = self.sale(post=False)
        self.assertIn("building_number", str(self.client.post(f"/api/sales/invoices/{sale.pk}/post/").data))

    def test_no_connection_keeps_it_waiting(self):
        self.link()
        first, _ = self.sale().e_invoice, self.sale()
        self.zatca.answer = (None, None)
        self.assertEqual(services.send_waiting(self.company, self.zatca.transport), {"sent": 0, "rejected": 0, "waiting": 2})
        first.refresh_from_db()
        self.assertEqual((first.status, first.tries), ("waiting", 1))
        self.zatca.answer = (200, {})
        self.assertEqual(services.send_waiting(self.company, self.zatca.transport)["sent"], 2)

    def test_refused(self):
        self.link()
        self.zatca.answer = (400, {"validationResults": {"errorMessages": [{"code": "BR-KSA-01", "message": "Wrong"}]}})
        issued = self.send(self.sale().e_invoice)
        self.assertEqual((issued.status, issued.messages), ("rejected", ["BR-KSA-01: Wrong"]))
        listed = self.client.get("/api/zatca/documents/", {"status": "rejected"}).data["results"][0]
        self.assertEqual((listed["kind"], listed["customer_name"]), ("invoice", "Customer"))
        xml = self.client.get(f"/api/zatca/documents/{issued.pk}/xml/")
        self.assertEqual(xml.content.decode(), issued.xml)

    def test_an_issued_invoice_is_not_cancelled(self):
        self.link()
        sale = self.sale()
        reply = self.client.post(f"/api/sales/invoices/{sale.pk}/cancel/", {}, format="json")
        self.assertIn("ZATCA", str(reply.data))

    def test_the_command_without_anything_to_send(self):
        out = StringIO()
        call_command("zatca_send", stdout=out)
        self.assertEqual(out.getvalue().strip(), "sent 0, rejected 0, waiting 0")


class QrTests(ZatcaTestCase):
    def test_a_company_that_is_not_linked(self):
        sale = self.sale()
        self.assertFalse(EInvoice.objects.exists())
        read = self.client.get("/api/zatca/qr/", {"kind": "invoice", "id": str(sale.pk)}).data
        self.assertEqual(sorted(qr.decode(read["qr"])), [1, 2, 3, 4, 5])
        self.assertTrue(read["image"].startswith("data:image/svg+xml"))
        self.assertIsNone(read["document"])

    def test_no_code_for_a_draft_or_without_vat(self):
        draft = self.sale(post=False)
        self.assertEqual(self.client.get("/api/zatca/qr/", {"kind": "invoice", "id": str(draft.pk)}).data["qr"], "")


class PlainTests(SimpleTestCase):
    def test_a_known_code(self):
        # The example of the guideline: tag 1, length 0x15, the name.
        code = qr.encode("Bobs Basement Records", "100025906700003", "2022-04-25T15:30:00Z", "2100100.99", "315015.15")
        self.assertEqual(base64.b64decode(code)[:2], bytes((1, 0x15)))
        self.assertEqual(qr.decode(code)[5], b"315015.15")
        with self.assertRaises(ValueError):
            qr.encode("a" * 256)

    def test_sealed_with_another_key(self):
        sealed = seal("hidden")
        self.assertEqual(unseal(sealed), "hidden")
        with override_settings(SECRET_KEY="another-key" * 10), self.assertRaises(SecretUnreadable):
            unseal(sealed)

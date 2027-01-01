"""Issuing e-invoices, linking a company to ZATCA, and sending what was issued."""

import base64
import binascii
import re
import time
import uuid
from datetime import datetime, timedelta
from datetime import timezone as dt_timezone
from decimal import Decimal

from django.db import transaction
from django.utils import timezone
from lxml import etree

from apps.core.models.pricing import cents
from apps.returns.models import InvoiceReturn
from apps.sales.models import SalesInvoice

from . import qr as qr_code
from . import signing, xml
from .client import Fatoora, Refused, Unreachable, messages_of
from .models import EInvoice, ZatcaUnit
from .secrets import seal, unseal

RIYADH = dt_timezone(timedelta(hours=3))  # no daylight saving time
VAT_NUMBER = re.compile(r"^3\d{13}3$")
ADDRESS = ("street", "building_number", "district", "city", "postal_code")


# --- What is still missing ---------------------------------------------------


def missing_for_unit(unit) -> list[str]:
    """What the company has to fill in before it can be linked, as field names."""
    company = unit.company
    missing = [] if company.vat_registered else ["vat_registered"]
    if not VAT_NUMBER.match(company.tax_number or ""):
        missing.append("tax_number")
    if not company.commercial_record:
        missing.append("commercial_record")
    return missing + [name for name in (*ADDRESS, "branch_name", "industry") if not getattr(unit, name)]


def is_simplified(customer) -> bool:
    """A business gets a tax invoice, which ZATCA clears first; anyone else a simplified one, which is reported."""
    return not (customer.tax_number or customer.commercial_record)


def missing_for_customer(customer) -> list[str]:
    if is_simplified(customer):
        return []
    missing = [name for name in ADDRESS if not getattr(customer, name)]
    if customer.tax_number and not VAT_NUMBER.match(customer.tax_number):
        missing.append("tax_number")
    return missing


# --- Issuing -----------------------------------------------------------------


def linked_unit(company):
    return ZatcaUnit.objects.filter(company=company, linked_at__isnull=False).first()


@transaction.atomic
def issue(document):
    """
    Signs a sales invoice or a credit note that is being posted, and adds it to the chain of the company. Called inside
    the transaction of the posting: either both happen or neither.
    """
    unit = linked_unit(document.company)
    if unit is None:
        return None
    # One at a time: each document holds the hash of the one before it. The company is read and not locked.
    unit = ZatcaUnit.objects.select_for_update(of=("self",), no_key=True).select_related("company").get(pk=unit.pk)
    customer = document.partner if isinstance(document, InvoiceReturn) else document.customer
    missing = missing_for_customer(customer)
    if missing:
        raise ValueError(f"The tax invoice needs more about '{customer.name}': {', '.join(missing)}.")

    moment = timezone.now()
    draft = _document(unit, document, customer, moment)
    signed = _sign(unit, draft, moment)
    issued = EInvoice.objects.create(
        company=document.company,
        unit=unit,
        **{"invoice_return" if isinstance(document, InvoiceReturn) else "sales_invoice": document},
        subtype=EInvoice.Subtype.SIMPLIFIED if draft.simplified else EInvoice.Subtype.STANDARD,
        uuid=draft.uuid,
        counter=draft.counter,
        previous_hash=draft.previous_hash,
        hash=signed.hash,
        xml=signed.xml,
        qr=signed.qr,
        issued_at=moment,
    )
    unit.counter, unit.last_hash = draft.counter, signed.hash
    unit.save(update_fields=["counter", "last_hash", "updated_at"])
    return issued


def _seller(unit):
    company = unit.company
    return xml.Party(
        name=company.name,
        vat_number=company.tax_number or "",
        commercial_record=company.commercial_record or "",
        **{name: getattr(unit, name) for name in ADDRESS},
    )


def _buyer(customer):
    if is_simplified(customer):
        return xml.Party(name=customer.name)
    return xml.Party(
        name=customer.name,
        vat_number=customer.tax_number or "",
        commercial_record=customer.commercial_record or "",
        **{name: getattr(customer, name) or "" for name in ADDRESS},
    )


def _document(unit, document, customer, moment):
    returned = isinstance(document, InvoiceReturn)
    lines, taxes = _lines(document, returned), []
    rows = document.tax_lines()
    reasons = {}
    for item in _items(document, returned):
        if item.tax_category in ("Z", "E"):
            code = item.product.tax_reason
            if not code:
                raise ValueError(f"'{item.product.name}' has no VAT, and the invoice must say why. Choose the reason.")
            reasons.setdefault(item.tax_category, (code, item.product.get_tax_reason_display()))
    for row in rows:
        code, reason = reasons.get(row["category"], ("", ""))
        taxes.append(xml.TaxTotal(row["category"], row["rate"], row["taxable"], row["tax"], code, reason))
    day = document.date
    clock = moment.astimezone(RIYADH)
    return xml.Document(
        number=document.number if returned else document.invoice_number,
        uuid=str(uuid.uuid4()),
        issued_at=datetime(day.year, day.month, day.day, clock.hour, clock.minute, clock.second),
        type_code=xml.TYPE_CREDIT if returned else xml.TYPE_INVOICE,
        simplified=is_simplified(customer),
        counter=unit.counter + 1,
        previous_hash=unit.last_hash,
        seller=_seller(unit),
        buyer=_buyer(customer),
        lines=lines,
        taxes=taxes,
        net=document.net_amount,
        tax=document.tax_amount,
        total=document.total_amount,
        refers_to=document.invoice.invoice_number if returned else "",
        reason=document.reason if returned else "",
        supply_date=day.isoformat(),
    )


def _items(document, returned):
    if returned:
        return list(document.lines.select_related("product"))
    return list(document.items.select_related("product").order_by("created_at", "id"))


def _lines(document, returned):
    lines = []
    for item in _items(document, returned):
        net, quantity = (item.net_amount if returned else item.line_total), item.quantity
        if returned:
            # The price after the discounts of the invoice, so that quantity x price is what goes back.
            price = cents(net / item.quantity)
            gross = cents(price * item.quantity)
            if gross < net:
                price += Decimal("0.01")
                gross = cents(price * item.quantity)
        else:
            price, gross = item.unit_price, item.gross_value
            if item.unit_id:
                # As it is written on the invoice: price x quantity has to give the value of the line.
                price, quantity = item.entered_price, item.entered_quantity
        lines.append(
            xml.Line(
                name=item.product.name,
                quantity=quantity,
                unit_price=price,
                gross=gross,
                net=net,
                tax_category=item.tax_category or "S",
                tax_rate=item.tax_rate,
                tax_amount=cents(net * item.tax_rate / 100),
            )
        )
    return lines


def _sign(unit, draft, moment, token=None):
    return signing.sign(
        xml.build(draft),
        key_pem=unseal(unit.private_key),
        token=token or unseal(unit.token),
        signed_at=moment.astimezone(RIYADH),
        seller=draft.seller.name,
        vat_number=draft.seller.vat_number,
        issued_at=draft.issued_at,
        total=draft.total,
        tax=draft.tax,
        simplified=draft.simplified,
    )


# --- The QR code of a printed invoice ----------------------------------------


def qr_of(document) -> str:
    """The code on the paper: of the signed document, or the five tags of phase 1 when the company is not linked."""
    issued = EInvoice.objects.filter(
        **{"invoice_return" if isinstance(document, InvoiceReturn) else "sales_invoice": document}
    ).first()
    if issued:
        return issued.qr
    company = document.company
    if document.status == "draft" or not company.in_saudi or not company.vat_registered or not company.tax_number:
        return ""
    clock = (document.posted_at or timezone.now()).astimezone(RIYADH)
    moment = datetime(document.date.year, document.date.month, document.date.day, clock.hour, clock.minute, clock.second)
    return qr_code.encode(
        company.name,
        company.tax_number,
        moment.strftime("%Y-%m-%dT%H:%M:%S"),
        f"{document.total_amount:.2f}",
        f"{document.tax_amount:.2f}",
    )


# --- Linking the company -----------------------------------------------------


# What linking writes. The place in the chain is not a part of it: a posting may take the next one at the same moment.
LINK = ["private_key", "token", "secret", "certificate_expires", "linked_at", "updated_by", "updated_at"]


def link(unit, otp, transport=None):
    """
    Links the company with a one-time code from its Fatoora account: a new key, a certificate for trying, the six
    documents ZATCA wants to see, and the certificate for real invoices. Nothing is kept unless all of it works.
    """
    missing = missing_for_unit(unit)
    if missing:
        raise ValueError(f"Fill these in first: {', '.join(missing)}.")
    company = unit.company
    key = signing.new_key()
    request = signing.certificate_request(
        key,
        environment=unit.environment,
        unit_name=unit.unit_name,
        serial=f"1-Wethaq|2-1.0|3-{unit.pk}",
        vat_number=company.tax_number,
        branch=unit.branch_name,
        organization=company.name,
        address=f"{unit.building_number} {unit.street}, {unit.city}"[:64],
        industry=unit.industry,
    )
    trial = Fatoora(unit.environment, transport=transport).compliance_certificate(request, otp)
    api = Fatoora(unit.environment, trial["binarySecurityToken"], trial["secret"], transport)
    unit.private_key = seal(key)
    for draft in _samples(unit):
        signed = _sign(unit, draft, timezone.now(), token=trial["binarySecurityToken"])
        status, answer = api.check(signed.hash, draft.uuid, signed.xml)
        if status not in (200, 202):
            raise Refused(status, messages_of(answer))
    final = api.production_certificate(trial["requestID"])

    _, certificate = signing.certificate_of(final["binarySecurityToken"])
    unit.token, unit.secret = seal(final["binarySecurityToken"]), seal(final["secret"])
    unit.certificate_expires = certificate.not_valid_after_utc
    unit.linked_at = timezone.now()
    # The certificates are for this environment, whatever was chosen while ZATCA was asked.
    unit.save(update_fields=[*LINK, "environment"])
    return unit


def _samples(unit):
    """An invoice, a credit note and a debit note, standard and simplified."""
    seller = _seller(unit)
    amount, tax = Decimal("100.00"), Decimal("15.00")
    line = xml.Line("Sample", Decimal("1"), amount, amount, amount, "S", Decimal("15"), tax)
    previous, number = unit.last_hash, 0
    for simplified in (False, True):
        buyer = xml.Party(name="Sample customer") if simplified else xml.Party(
            name="Sample customer", vat_number="399999999900003", street="Sample", building_number="1111",
            district="Sample", city="Riyadh", postal_code="12222",
        )  # fmt: skip
        for code in (xml.TYPE_INVOICE, xml.TYPE_CREDIT, xml.TYPE_DEBIT):
            number += 1
            note = code != xml.TYPE_INVOICE
            now = timezone.now().astimezone(RIYADH).replace(tzinfo=None, microsecond=0)
            yield xml.Document(
                number=f"TRY-{number}", uuid=str(uuid.uuid4()), issued_at=now, type_code=code, simplified=simplified,
                counter=number, previous_hash=previous, seller=seller, buyer=buyer, lines=[line],
                taxes=[xml.TaxTotal("S", Decimal("15"), amount, tax)], net=amount, tax=tax, total=amount + tax,
                refers_to="TRY-1" if note else "", reason="Sample" if note else "", supply_date=now.date().isoformat(),
            )  # fmt: skip


@transaction.atomic
def unlink(unit):
    """Stops issuing. What was issued stays, and so does the place in the chain."""
    unit.linked_at = None
    unit.private_key = unit.token = unit.secret = ""
    unit.certificate_expires = None
    unit.save(update_fields=LINK)


# --- Sending -----------------------------------------------------------------


def send(pk, transport=None) -> EInvoice:
    """
    Sends one document: a standard one is cleared, a simplified one reported. The server of ZATCA may be slow, so the
    row is not locked meanwhile; sending the same document twice does no harm, ZATCA answers that it has it.
    """
    issued = EInvoice.objects.select_related("unit").get(pk=pk)
    if issued.status != EInvoice.Status.WAITING:
        return issued
    unit = issued.unit
    if not unit.is_linked:
        raise ValueError("The company is not linked to ZATCA.")
    api = Fatoora(unit.environment, unseal(unit.token), unseal(unit.secret), transport)
    call = api.report if issued.subtype == EInvoice.Subtype.SIMPLIFIED else api.clear
    issued.tries += 1
    try:
        status, answer = call(issued.hash, issued.uuid, issued.xml)
    except Unreachable as exc:
        issued.messages = [str(exc)]
        issued.save(update_fields=["tries", "messages"])
        return issued
    issued.messages = messages_of(answer)
    issued.sent_at = timezone.now()
    issued.cleared_xml = answer.get("clearedInvoice") or ""
    issued.status = {200: EInvoice.Status.ACCEPTED, 202: EInvoice.Status.WARNED, 409: EInvoice.Status.ACCEPTED}.get(
        status, EInvoice.Status.REJECTED
    )
    issued.qr = _stamped_qr(issued.cleared_xml) or issued.qr
    issued.save(update_fields=["tries", "messages", "sent_at", "cleared_xml", "status", "qr"])
    return issued


def _stamped_qr(cleared) -> str:
    """A cleared invoice comes back with the stamp of ZATCA and a new QR code, which is the one to print."""
    try:
        root = etree.fromstring(base64.b64decode(cleared), etree.XMLParser(resolve_entities=False, no_network=True))
    except (etree.XMLSyntaxError, binascii.Error, ValueError):
        return ""
    names = {"cac": xml.CAC, "cbc": xml.CBC}
    path = "string(cac:AdditionalDocumentReference[cbc:ID='QR']//cbc:EmbeddedDocumentBinaryObject)"
    return root.xpath(path, namespaces=names).strip()


def send_waiting(company=None, transport=None, seconds=None) -> dict:
    """
    Sends everything that waits, oldest first. It stops at the first one that ZATCA cannot be reached for, and after
    `seconds`, so that a request of a user ends in time.
    """
    end = time.monotonic() + seconds if seconds else None
    waiting = EInvoice.objects.filter(status=EInvoice.Status.WAITING, unit__linked_at__isnull=False)
    if company:
        waiting = waiting.filter(company=company)
    done = {"sent": 0, "rejected": 0, "waiting": 0}
    stopped = set()
    for issued in waiting.order_by("unit", "counter").only("pk", "unit"):
        if issued.unit_id in stopped or (end and time.monotonic() > end):
            done["waiting"] += 1
            continue
        status = send(issued.pk, transport).status
        if status == EInvoice.Status.WAITING:
            stopped.add(issued.unit_id)
            done["waiting"] += 1
        else:
            done["rejected" if status == EInvoice.Status.REJECTED else "sent"] += 1
    return done


def document_of(company, kind, pk):
    model = SalesInvoice if kind == "invoice" else InvoiceReturn
    return model.objects.filter(company=company, pk=pk)

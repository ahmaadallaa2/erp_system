"""
The XML of an e-invoice: UBL 2.1 with the rules of ZATCA (XML Implementation Standard).

`build` writes everything but the signature and the QR code; signing.py adds those.
"""

from dataclasses import dataclass, field
from datetime import datetime
from decimal import Decimal

from lxml import etree

INVOICE = "urn:oasis:names:specification:ubl:schema:xsd:Invoice-2"
CAC = "urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2"
CBC = "urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2"
EXT = "urn:oasis:names:specification:ubl:schema:xsd:CommonExtensionComponents-2"
NS = {None: INVOICE, "cac": CAC, "cbc": CBC, "ext": EXT}

TYPE_INVOICE, TYPE_CREDIT, TYPE_DEBIT = "388", "381", "383"
CURRENCY = "SAR"


@dataclass(frozen=True)
class Party:
    name: str
    vat_number: str = ""
    commercial_record: str = ""
    street: str = ""
    building_number: str = ""
    district: str = ""
    city: str = ""
    postal_code: str = ""
    country: str = "SA"


@dataclass(frozen=True)
class Line:
    name: str
    quantity: Decimal
    unit_price: Decimal
    gross: Decimal  # quantity x price
    net: Decimal  # after every discount, before VAT
    tax_category: str
    tax_rate: Decimal
    tax_amount: Decimal


@dataclass(frozen=True)
class TaxTotal:
    category: str
    rate: Decimal
    taxable: Decimal
    tax: Decimal
    reason_code: str = ""
    reason: str = ""


@dataclass(frozen=True)
class Document:
    number: str
    uuid: str
    issued_at: datetime  # in the time of Riyadh
    type_code: str
    simplified: bool
    counter: int
    previous_hash: str
    seller: Party
    buyer: Party
    lines: list[Line]
    taxes: list[TaxTotal]
    net: Decimal
    tax: Decimal
    total: Decimal
    refers_to: str = ""  # the invoice of a credit or debit note
    reason: str = ""  # why there is a credit or debit note
    supply_date: str = ""
    payment_means: str = "30"  # credit transfer; 10 is cash
    extra: dict = field(default_factory=dict)


def _text(parent, tag, value, namespace=CBC, **attributes):
    node = etree.SubElement(parent, f"{{{namespace}}}{tag}", **attributes)
    node.text = str(value)
    return node


def _group(parent, name):
    return etree.SubElement(parent, f"{{{CAC}}}{name}")


def _money(parent, name, value):
    return _text(parent, name, f"{value:.2f}", currencyID=CURRENCY)


def build(doc: Document) -> etree._Element:
    root = etree.Element(f"{{{INVOICE}}}Invoice", nsmap=NS)
    _text(root, "ProfileID", "reporting:1.0")
    _text(root, "ID", doc.number)
    _text(root, "UUID", doc.uuid)
    _text(root, "IssueDate", doc.issued_at.strftime("%Y-%m-%d"))
    _text(root, "IssueTime", doc.issued_at.strftime("%H:%M:%S"))
    _text(root, "InvoiceTypeCode", doc.type_code, name="0200000" if doc.simplified else "0100000")
    _text(root, "DocumentCurrencyCode", CURRENCY)
    _text(root, "TaxCurrencyCode", CURRENCY)
    if doc.refers_to:
        _text(_group(_group(root, "BillingReference"), "InvoiceDocumentReference"), "ID", doc.refers_to)
    counter = _group(root, "AdditionalDocumentReference")
    _text(counter, "ID", "ICV")
    _text(counter, "UUID", doc.counter)
    _attachment(root, "PIH", doc.previous_hash)
    _party(_group(root, "AccountingSupplierParty"), doc.seller)
    _party(_group(root, "AccountingCustomerParty"), doc.buyer)
    if doc.supply_date:
        _text(_group(root, "Delivery"), "ActualDeliveryDate", doc.supply_date)
    means = _group(root, "PaymentMeans")
    _text(means, "PaymentMeansCode", doc.payment_means)
    if doc.reason:
        _text(means, "InstructionNote", doc.reason)
    _tax_totals(root, doc)
    _totals(root, doc)
    for number, line in enumerate(doc.lines, start=1):
        _line(root, number, line)
    return root


def _attachment(root, name, content, at=None):
    reference = _group(root, "AdditionalDocumentReference")
    _text(reference, "ID", name)
    _text(_group(reference, "Attachment"), "EmbeddedDocumentBinaryObject", content, mimeCode="text/plain")
    if at is not None:
        root.insert(at, reference)
    return reference


def add_qr(root, qr):
    """After the PIH, where the schema wants it."""
    references = root.findall(f"{{{CAC}}}AdditionalDocumentReference")
    _attachment(root, "QR", qr, at=root.index(references[-1]) + 1)


def _party(parent, party):
    node = _group(parent, "Party")
    if party.commercial_record:
        _text(_group(node, "PartyIdentification"), "ID", party.commercial_record, schemeID="CRN")
    if party.street or party.city:
        address = _group(node, "PostalAddress")
        for name, value in (
            ("StreetName", party.street),
            ("BuildingNumber", party.building_number),
            ("CitySubdivisionName", party.district),
            ("CityName", party.city),
            ("PostalZone", party.postal_code),
        ):
            if value:
                _text(address, name, value)
        _text(_group(address, "Country"), "IdentificationCode", party.country)
    if party.vat_number:
        scheme = _group(node, "PartyTaxScheme")
        _text(scheme, "CompanyID", party.vat_number)
        _text(_group(scheme, "TaxScheme"), "ID", "VAT")
    if party.name:
        _text(_group(node, "PartyLegalEntity"), "RegistrationName", party.name)


def _tax_category(parent, name, category, rate, reason_code="", reason=""):
    node = _group(parent, name)
    _text(node, "ID", category, schemeID="UN/ECE 5305", schemeAgencyID="6")
    _text(node, "Percent", f"{rate:.2f}")
    if reason_code:
        _text(node, "TaxExemptionReasonCode", reason_code)
        _text(node, "TaxExemptionReason", reason)
    _text(_group(node, "TaxScheme"), "ID", "VAT", schemeID="UN/ECE 5153", schemeAgencyID="6")


def _tax_totals(root, doc):
    total = _group(root, "TaxTotal")
    _money(total, "TaxAmount", doc.tax)
    for tax in doc.taxes:
        part = _group(total, "TaxSubtotal")
        _money(part, "TaxableAmount", tax.taxable)
        _money(part, "TaxAmount", tax.tax)
        _tax_category(part, "TaxCategory", tax.category, tax.rate, tax.reason_code, tax.reason)
    # Once more in the currency of the tax, without parts (BT-111).
    _money(_group(root, "TaxTotal"), "TaxAmount", doc.tax)


def _totals(root, doc):
    totals = _group(root, "LegalMonetaryTotal")
    _money(totals, "LineExtensionAmount", doc.net)
    _money(totals, "TaxExclusiveAmount", doc.net)
    _money(totals, "TaxInclusiveAmount", doc.total)
    # The discounts are on the lines, so there is none on the document.
    _money(totals, "AllowanceTotalAmount", Decimal("0"))
    _money(totals, "PrepaidAmount", Decimal("0"))
    _money(totals, "PayableAmount", doc.total)


def _line(root, number, line):
    node = _group(root, "InvoiceLine")
    _text(node, "ID", number)
    _text(node, "InvoicedQuantity", f"{line.quantity:.6f}", unitCode="PCE")
    _money(node, "LineExtensionAmount", line.net)
    if line.gross != line.net:
        allowance = _group(node, "AllowanceCharge")
        _text(allowance, "ChargeIndicator", "false")
        _text(allowance, "AllowanceChargeReasonCode", "95")
        _text(allowance, "AllowanceChargeReason", "Discount")
        _money(allowance, "Amount", line.gross - line.net)
        _money(allowance, "BaseAmount", line.gross)
    tax = _group(node, "TaxTotal")
    _money(tax, "TaxAmount", line.tax_amount)
    _money(tax, "RoundingAmount", line.net + line.tax_amount)
    item = _group(node, "Item")
    _text(item, "Name", line.name)
    category = _group(item, "ClassifiedTaxCategory")
    _text(category, "ID", line.tax_category)
    _text(category, "Percent", f"{line.tax_rate:.2f}")
    _text(_group(category, "TaxScheme"), "ID", "VAT")
    _money(_group(node, "Price"), "PriceAmount", line.unit_price)

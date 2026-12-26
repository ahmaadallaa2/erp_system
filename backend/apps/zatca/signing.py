"""
The hash, the stamp and the QR code of an e-invoice, and the request for a certificate.

From "Security Features Implementation Standards" (19 May 2023) and the "Detailed Technical Guideline" of ZATCA. What
could not be tried against the servers of ZATCA is listed in docs/adr/0010-zatca-e-invoicing.md.
"""

import base64
import hashlib
from dataclasses import dataclass
from datetime import datetime

from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.x509.oid import NameOID, ObjectIdentifier
from lxml import etree

from . import qr as qr_code
from .xml import CAC, CBC, EXT, INVOICE, add_qr

SIG = "urn:oasis:names:specification:ubl:schema:xsd:CommonSignatureComponents-2"
SAC = "urn:oasis:names:specification:ubl:schema:xsd:SignatureAggregateComponents-2"
SBC = "urn:oasis:names:specification:ubl:schema:xsd:SignatureBasicComponents-2"
DS = "http://www.w3.org/2000/09/xmldsig#"
XADES = "http://uri.etsi.org/01903/v1.3.2#"
C14N11 = "http://www.w3.org/2006/12/xmlc14n11"
SHA256 = "http://www.w3.org/2001/04/xmlenc#sha256"
XPATHS = (
    "not(//ancestor-or-self::ext:UBLExtensions)",
    "not(//ancestor-or-self::cac:Signature)",
    "not(//ancestor-or-self::cac:AdditionalDocumentReference[cbc:ID='QR'])",
)

# The template of the certificate, by environment.
TEMPLATES = {
    "sandbox": "TSTZATCA-Code-Signing",
    "simulation": "PREZATCA-Code-Signing",
    "production": "ZATCA-Code-Signing",
}
TEMPLATE_OID = ObjectIdentifier("1.3.6.1.4.1.311.20.2")


@dataclass(frozen=True)
class Signed:
    xml: str
    hash: str
    qr: str


# --- Keys and certificates ---------------------------------------------------


def new_key() -> str:
    key = ec.generate_private_key(ec.SECP256K1())
    return key.private_bytes(
        serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption()
    ).decode()


def _key(pem):
    return serialization.load_pem_private_key(pem.encode(), password=None)


def certificate_request(key_pem, *, environment, unit_name, serial, vat_number, branch, organization, address, industry):
    """The CSR in base64, as the API wants it. "1100": the unit issues standard and simplified invoices."""
    name = x509.Name(
        [
            x509.NameAttribute(NameOID.COUNTRY_NAME, "SA"),
            x509.NameAttribute(NameOID.ORGANIZATIONAL_UNIT_NAME, branch[:64]),
            x509.NameAttribute(NameOID.ORGANIZATION_NAME, organization[:64]),
            x509.NameAttribute(NameOID.COMMON_NAME, unit_name[:64]),
        ]
    )
    details = x509.Name(
        [
            x509.NameAttribute(NameOID.SURNAME, serial),  # "SN" in the configuration files of ZATCA
            x509.NameAttribute(NameOID.USER_ID, vat_number),
            x509.NameAttribute(NameOID.TITLE, "1100"),
            x509.NameAttribute(ObjectIdentifier("2.5.4.26"), address),
            x509.NameAttribute(NameOID.BUSINESS_CATEGORY, industry),
        ]
    )
    template = TEMPLATES[environment].encode("ascii")
    request = (
        x509.CertificateSigningRequestBuilder()
        .subject_name(name)
        # A PrintableString: its tag, its length, its text.
        .add_extension(x509.UnrecognizedExtension(TEMPLATE_OID, bytes((0x13, len(template))) + template), False)
        .add_extension(x509.SubjectAlternativeName([x509.DirectoryName(details)]), False)
        .sign(_key(key_pem), hashes.SHA256())
    )
    return base64.b64encode(request.public_bytes(serialization.Encoding.PEM)).decode()


def certificate_of(token) -> tuple[str, x509.Certificate]:
    """The token of the API is the certificate in base64, and in base64 once more."""
    body = base64.b64decode(token).decode()
    return body, x509.load_der_x509_certificate(base64.b64decode(body))


# --- Hash and stamp ----------------------------------------------------------


def invoice_hash(root) -> bytes:
    """SHA-256 of the invoice without its signature parts and its QR code, in canonical form."""
    copy = etree.fromstring(etree.tostring(root))
    for path in ("ext:UBLExtensions", "cac:Signature", "cac:AdditionalDocumentReference[cbc:ID='QR']"):
        for node in copy.xpath(path, namespaces={"ext": EXT, "cac": CAC, "cbc": CBC}):
            _drop(node)
    # C14N 1.1 differs from 1.0 only in xml:id and xml:base, which an invoice does not have.
    return hashlib.sha256(etree.tostring(copy, method="c14n")).digest()


def _drop(node):
    """Takes a node out and leaves the text after it, as a transform does."""
    parent, before = node.getparent(), node.getprevious()
    if node.tail:
        if before is not None:
            before.tail = (before.tail or "") + node.tail
        else:
            parent.text = (parent.text or "") + node.tail
    parent.remove(node)


def _hex64(data: bytes) -> str:
    """ZATCA writes the hash of the certificate and of the signed properties as base64 of the hex text."""
    return base64.b64encode(hashlib.sha256(data).hexdigest().encode()).decode()


def sign(root, *, key_pem, token, signed_at: datetime, seller, vat_number, issued_at: datetime, total, tax, simplified):
    certificate_body, certificate = certificate_of(token)
    digest = invoice_hash(root)
    digest64 = base64.b64encode(digest).decode()
    signature = _key(key_pem).sign(digest, ec.ECDSA(hashes.SHA256()))
    signature64 = base64.b64encode(signature).decode()

    properties = _signed_properties(certificate_body, certificate, signed_at)
    properties64 = _hex64(etree.tostring(properties, method="c14n", exclusive=True))
    _put_signature(root, digest64, properties64, signature64, certificate_body, properties)

    values = [
        seller, vat_number, issued_at.strftime("%Y-%m-%dT%H:%M:%S"), f"{total:.2f}", f"{tax:.2f}",
        digest64, signature64,
        certificate.public_key().public_bytes(
            serialization.Encoding.DER, serialization.PublicFormat.SubjectPublicKeyInfo
        ),
    ]  # fmt: skip
    if simplified:
        values.append(certificate.signature)
    code = qr_code.encode(*values)
    add_qr(root, code)
    _add_signature_reference(root)
    xml = etree.tostring(root, xml_declaration=True, encoding="UTF-8").decode()
    return Signed(xml=xml, hash=digest64, qr=code)


def _node(parent, namespace, name, text=None, **attributes):
    node = etree.SubElement(parent, f"{{{namespace}}}{name}", **attributes)
    if text is not None:
        node.text = str(text)
    return node


def _signed_properties(body, certificate, signed_at):
    root = etree.Element(
        f"{{{XADES}}}SignedProperties", nsmap={"xades": XADES, "ds": DS}, Id="xadesSignedProperties"
    )
    properties = _node(root, XADES, "SignedSignatureProperties")
    _node(properties, XADES, "SigningTime", signed_at.strftime("%Y-%m-%dT%H:%M:%S"))
    cert = _node(_node(properties, XADES, "SigningCertificate"), XADES, "Cert")
    digest = _node(cert, XADES, "CertDigest")
    _node(digest, DS, "DigestMethod", Algorithm=SHA256)
    _node(digest, DS, "DigestValue", _hex64(body.encode()))
    issuer = _node(cert, XADES, "IssuerSerial")
    _node(issuer, DS, "X509IssuerName", ", ".join(certificate.issuer.rfc4514_string().split(",")))
    _node(issuer, DS, "X509SerialNumber", certificate.serial_number)
    return root


def _put_signature(root, digest64, properties64, signature64, certificate_body, properties):
    extensions = etree.Element(f"{{{EXT}}}UBLExtensions", nsmap={"ext": EXT})
    extension = _node(extensions, EXT, "UBLExtension")
    _node(extension, EXT, "ExtensionURI", "urn:oasis:names:specification:ubl:dsig:enveloped:xades")
    content = _node(extension, EXT, "ExtensionContent")
    document = etree.SubElement(
        content, f"{{{SIG}}}UBLDocumentSignatures", nsmap={"sig": SIG, "sac": SAC, "sbc": SBC}
    )
    information = _node(document, SAC, "SignatureInformation")
    _node(information, CBC, "ID", "urn:oasis:names:specification:ubl:signature:1")
    _node(information, SBC, "ReferencedSignatureID", "urn:oasis:names:specification:ubl:signature:Invoice")
    signature = etree.SubElement(information, f"{{{DS}}}Signature", nsmap={"ds": DS}, Id="signature")

    signed = _node(signature, DS, "SignedInfo")
    _node(signed, DS, "CanonicalizationMethod", Algorithm=C14N11)
    _node(signed, DS, "SignatureMethod", Algorithm="http://www.w3.org/2001/04/xmldsig-more#ecdsa-sha256")
    reference = _node(signed, DS, "Reference", Id="invoiceSignedData", URI="")
    transforms = _node(reference, DS, "Transforms")
    for path in XPATHS:
        transform = _node(transforms, DS, "Transform", Algorithm="http://www.w3.org/TR/1999/REC-xpath-19991116")
        _node(transform, DS, "XPath", path)
    _node(transforms, DS, "Transform", Algorithm=C14N11)
    _node(reference, DS, "DigestMethod", Algorithm=SHA256)
    _node(reference, DS, "DigestValue", digest64)
    reference = _node(
        signed, DS, "Reference", Type="http://www.w3.org/2000/09/xmldsig#SignatureProperties",
        URI="#xadesSignedProperties",
    )  # fmt: skip
    _node(reference, DS, "DigestMethod", Algorithm=SHA256)
    _node(reference, DS, "DigestValue", properties64)

    _node(signature, DS, "SignatureValue", signature64)
    _node(_node(_node(signature, DS, "KeyInfo"), DS, "X509Data"), DS, "X509Certificate", certificate_body)
    qualifying = etree.SubElement(
        _node(signature, DS, "Object"), f"{{{XADES}}}QualifyingProperties", nsmap={"xades": XADES}, Target="signature"
    )
    qualifying.append(properties)
    root.insert(0, extensions)


def _add_signature_reference(root):
    """`cac:Signature` goes after the document references and before the parties."""
    node = etree.Element(f"{{{CAC}}}Signature")
    _node(node, CBC, "ID", "urn:oasis:names:specification:ubl:signature:Invoice")
    _node(node, CBC, "SignatureMethod", "urn:oasis:names:specification:ubl:dsig:enveloped:xades")
    root.insert(root.index(root.find(f"{{{CAC}}}AccountingSupplierParty")), node)


__all__ = ["INVOICE", "Signed", "certificate_of", "certificate_request", "invoice_hash", "new_key", "sign"]

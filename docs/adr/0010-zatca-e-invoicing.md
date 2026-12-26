# 0010. E-invoicing with ZATCA

Date: 2026-12-26
Status: Accepted
Deciders: Ahmed Alaa (Team Leader)
Related: [ADR-0007](0007-complete-erp-beside-the-evaluation.md) · [ADR-0008](0008-vat-and-discounts.md) · [ADR-0009](0009-returns.md)

## Context

A company in Saudi Arabia that is registered for VAT must issue e-invoices. Phase 1 asks for a QR code on the invoice. Phase 2, which reaches companies in waves, asks for a signed XML document that is sent to ZATCA: a tax invoice to a business is **cleared** before the customer gets it, and a simplified invoice is **reported** within 24 hours.

Sources: *Security Features Implementation Standards* (19 May 2023), *Detailed Technical Guideline*, and the developer portal of ZATCA.

## Decision

1. **Its own app, `zatca`.** Sales and returns call one function, `issue()`, inside the transaction of posting. A company that is not linked issues nothing, and its invoices behave as before.
2. **Phase 1 without any setting.** Every posted invoice of a company with VAT and a tax number prints the five-tag QR code.
3. **One unit (EGS) per company.** All branches share one chain: a counter (ICV) and the hash of the document before (PIH). The row of the unit is locked while a document is issued.
4. **Issuing and sending are separate.** An invoice is signed while it is posted, offline. It is sent afterwards, with the button or with `python manage.py zatca_send`, so a slow or unreachable server never stops a sale. ZATCA's answer is kept with the document.
5. **An issued invoice is never cancelled.** It is returned, which issues a credit note.
6. **Linking asks for the one-time code** of the company's Fatoora account. The server makes the key, asks for the trial certificate, sends the six documents ZATCA wants to see, and gets the final certificate. Nothing is saved unless all of it works.
7. **The key and the secrets are encrypted in the database** (Fernet), with `ZATCA_ENCRYPTION_KEY`, or with a key made from `SECRET_KEY`. No API returns them.
8. **Written with `cryptography`, `lxml`, `httpx` and `segno`**, without the Java SDK of ZATCA: the demo has no Java, and the steps stay readable.

## What was not tried

No request has reached ZATCA. The tests use a stand-in for its servers and a certificate made in the test. They prove that the document is consistent: the chain, the hash, the signature and the QR code can all be checked from the finished XML. They do not prove that ZATCA accepts it. Before a company goes live, link it to the **simulation** and send an invoice, a tax invoice and a credit note of each. Look first at these points, where the documents of ZATCA can be read in more than one way:

| Point | What the code does |
| --- | --- |
| Curve of the key | `secp256k1`, as in the guideline for the certificate request |
| Hash of the signed properties | SHA-256 of the properties in exclusive C14N, as hexadecimal text, then base64. The whitespace of the element is part of the hash |
| `Type` of the reference to the signed properties | `http://www.w3.org/2000/09/xmldsig#SignatureProperties`, as in the samples of the SDK |
| Name of the issuer | `CN=…, DC=…, DC=…`, with a space after each comma |

The XML can also be checked with the SDK of ZATCA: download it from the page of e-invoices and run `fatoora -validate -invoice <file>`.

## Consequences

- If `SECRET_KEY` changes and `ZATCA_ENCRYPTION_KEY` is not set, the company has to be linked again.
- Something has to run `zatca_send` every few minutes on the server. Without it a simplified invoice can miss the 24 hours.
- The date on the document is the date of the invoice. An invoice posted with an old date is sent with that date, and ZATCA may warn about it.
- The final XML of a cleared invoice, with the stamp of ZATCA, is kept in `cleared_xml`, and its QR code replaces ours. So a tax invoice to a business is printed after it is accepted.

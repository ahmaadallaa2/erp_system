# 0016. Files on documents, the logo and product pictures

Date: 2026-12-27
Status: Accepted
Deciders: Ahmed Alaa (Team Leader)
Related: [ADR-0007](0007-complete-erp-beside-the-evaluation.md)

## Context

An expense needs its receipt and a purchase its invoice. The database had a general `Attachment` model, a logo on the company and an image on the product, but no API and no page. Files from users are also the easiest way to bring something harmful into a system.

## Decision

1. **A file follows its document.** `apps/attachments` has one table of the records that take files. Whoever may read the record reads its files, whoever may write records of that kind adds them, also after posting. The one who added a file deletes it, and so does the company admin.
2. **A closed list of types**: PDF, JPG, PNG, WebP, XLSX and DOCX, at most 10 MB and 10 files for each record. The content must be what the name says. HTML and SVG are refused, because a browser runs what is inside them.
3. **Nothing in `media/` has a public address.** A file is read through the API with the token of the user, and only as a download.
4. **Pictures are written again** as WebP, with 600 pixels for a logo and 800 for a product. So they load fast, and the place where a photo was taken is not kept.
5. **Pictures have a signed address**, because an `<img>` sends no token. The address stays the same for a day, so the browser keeps the picture, and stops working at the end of the next one.
6. **A deleted draft takes its files with it.** A record that is only marked as deleted keeps them.

## Consequences

- The files are in the `media` volume of the backend. A backup of the database alone does not have them.
- No virus scan. The type check stops programs with a wrong name, and not a harmful PDF.
- Changing `SECRET_KEY` breaks the addresses of the pictures until a page is loaded again.

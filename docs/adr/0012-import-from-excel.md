# 0012. Import from Excel

Date: 2026-12-26
Status: Accepted
Deciders: Ahmed Alaa (Team Leader)
Related: [ADR-0007](0007-complete-erp-beside-the-evaluation.md)

## Context

A company that starts with the system has hundreds of products and partners in Excel. Nobody types them again.

## Decision

1. **Three files**: products, partners and opening stock, each with a template that explains its columns in Arabic or in English.
2. **Check, then save.** Choosing a file only checks it. It is saved when no row has a mistake: all of it, or nothing. The server keeps no file and no state between the two; saving checks again.
3. **The rules are those of the screens.** Each row goes through the serializer of its page, so a permission or a limit cannot be passed with a file.
4. **A code that exists changes its record**, and empty cells change nothing. A row without a code whose name exists is a mistake: otherwise the same file sent twice doubles the company.
5. **Opening stock becomes a draft receipt** with the reason "opening". Someone reviews it and posts it like any other.
6. **`openpyxl`**, with `defusedxml` against hostile XML. The limits are 5 MB, 60 MB unpacked and 2000 rows, so that a request ends in seconds and no worker queue is needed.

## Consequences

- Units are shared by all companies, so an import never creates one. Categories are created when the user may.
- Images, and invoices of the past, are not imported. What a partner owes is written as their opening balance.
- Numbers are rounded to two decimals, as Excel shows them.

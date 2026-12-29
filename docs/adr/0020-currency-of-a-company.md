# 0020. The currency belongs to a company

Date: 2026-12-29
Status: Accepted
Deciders: Ahmed Alaa (Team Leader)
Related: [ADR-0010](0010-zatca-e-invoicing.md), [ADR-0015](0015-payroll-and-advances.md), [ADR-0019](0019-system-administration.md) (replaces its item 5)

## Context

One server can serve companies in several countries. The currency was one setting for the whole system, so a company in Egypt and one in Saudi Arabia would have shown the same one. ZATCA was offered to every company too, although it exists in Saudi Arabia only.

## Decision

1. Each company has its own `currency`. A system admin chooses it when the company is added. Users get it with their account, and the pages, the prints and Ask Wethaq show it.
2. One company has **one** currency. An invoice in another currency, exchange rates and exchange differences are not supported (SRS 7).
3. The currencies are SAR, EGP, AED, QAR, MAD, EUR and USD: those with two decimals, as every amount in the database. The dinars of Kuwait, Bahrain and Jordan and the riyal of Oman have three, and need another design.
4. The currency can change while nothing is posted and the company is not linked to ZATCA. After that it is refused: another name beside old amounts would change what they say. Nothing is ever converted.
5. A new company starts with the usual VAT rate of the country that its currency names (SAR 15 %, EGP 14 %, AED 5 %, MAD 20 %), otherwise with 0. VAT stays off until the company turns it on, and the company admin can change the rate.
6. A company that keeps its books in riyals is taken to be in Saudi Arabia (`Company.in_saudi`). Only there: the permissions, pages and QR code of ZATCA, the address and the exemption reasons that ZATCA asks for, and the limits of the Saudi labour law on the payroll.

## Consequences

- Migration `core.0010` gives every existing company the currency that was set for the system.
- `GET/PATCH /api/system/settings/` is gone. `SystemSetting.default_currency` is read by no code any more; the synthetic generator still writes it.
- The column is in `ADDED_LATER` of the snapshot, so the fingerprint of `wethaq-syn-v1` does not change.
- Not covered: the Egyptian e-invoice, the tax rules and payroll law of other countries, and a time zone for each company (days follow UTC).

## Alternatives considered

- **A server for each country.** No code to change, but every update and backup is done several times, and one group cannot have companies in two countries.
- **A country on the company, with the currency taken from it.** Clearer for the rules of a country. It is the next step when a second country gets rules of its own; today only Saudi Arabia has any.

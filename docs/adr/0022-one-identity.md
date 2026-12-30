# 0022. One identity, before and after signing in

Date: 2026-12-30
Status: Accepted
Deciders: Ahmed Alaa (Team Leader)
Related: `frontend/shared/css/tokens.css` · amends [ADR-0018](0018-dark-theme-and-list-tools.md) (decision 3) · [ADR-0021](0021-public-page-one-thread.md) (the public pages)

## Context

- The public page and the login page are night and gold. Behind them the app was a white sheet with green buttons, so signing in looked like leaving for another product.
- Green had four meanings in the app: a button, a link, good news, and the open tab.
- The pages behind sign-in are used all day. They must stay calm and readable.

## Decision

1. **The dark theme is the default, and it is the night of the public page.** The frame and the menu are `--color-frame`, the sheet is ink, and what lies on it is lighter. Light stays a choice of the user, on the device. Paper is always white.
2. **Gold has two meanings: the one action of a page, and where the user is.** The action is `--color-brand-gold` with `--color-on-gold`, in the shape of the public page. The place is `--color-here` with `--color-here-soft`: the open tab, the field in use, a chosen option, the focus. On white `--color-here` is darker, because the brand gold does not show there.
3. **Green means good news**: posted, paid, up. Links stay green. Red is for what cannot be undone.
4. **No 3D and no new movement behind sign-in.** The two worlds share colour, shape and type, not the spectacle.

## Consequences

- Everything is in the tokens and the shared rules. No page got a style of its own.
- A user who never chose a theme sees the dark one after this change. A choice that was made is kept.
- A page has one primary button. A second one on the same page takes the meaning away from the first.
- Contrast was measured: text 4.5:1 or more on the sheet and on fields, the edge of a field 3:1 or more, in both themes.

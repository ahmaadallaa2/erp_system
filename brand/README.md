# Wethaq brand

Everything that carries the name وثاق / Wethaq, ready to use. Start with the guide: [Arabic](guidelines/wethaq-brand-guidelines-ar.pdf) · [English](guidelines/wethaq-brand-guidelines-en.pdf).

![Wethaq](social/og-image-1200x630.png)

The same identity as editable layers, with the components and the screens of the product: [the Figma file](https://www.figma.com/design/35z7WHGaC8Bkqlprr04ryt). It needs an invitation from its owner. Figma does not offer IBM Plex Sans Arabic online, so the file shows Noto Sans Arabic until the family of the `AR/` text styles is changed on a computer that has it.

## What to take

| You need | Take |
| --- | --- |
| The logo on a dark ground | `logo/svg/wethaq-horizontal-ar-on-dark.svg` (or `-en-`) |
| The logo on white | `logo/svg/wethaq-horizontal-ar-on-light.svg` |
| The logo for a printer | `logo/pdf/` |
| One colour: engraving, a stamp, embroidery | the versions `white` and `ink` |
| App and website icons | `icon/` |
| Colours for CSS, for code, for Adobe apps | `color/wethaq-colors.css`, `.json`, `.ase` |
| Typeface | `typography/README.md` |
| Business card, letterhead, envelope, badge, banner, stamp | `print/` |
| Letter, quotation, proposal, memo, minutes (Word) | `documents/` |
| Slides (PowerPoint) | `presentation/wethaq-presentation.pptx` |
| E-mail signature | `digital/` |
| Posts, stories, covers | `social/` |
| The thread and the diamonds | `pattern/` |

## Rules in short

1. The logo comes from `logo/`. It is never typed, stretched, tilted or recoloured, and has one diamond of space on every side.
2. Gold is the one action on a screen, or where the user is. Green is good news. Red is what cannot be undone.
3. One thread in a space, from edge to edge, never behind words.
4. Arabic text is formal. A sample is marked «بيانات تجريبية».

## To fill in before use

Text in `[brackets]` is not known yet: address, phone, e-mail, website, commercial registration and VAT number, and the legal name on the stamp. The quotation has no contract terms of its own; have a specialist check the terms you add.

## For the printer

The PDFs in `print/` have 3 mm of bleed and a trim box, and their colours are **RGB**. The CMYK values in the guide are computed from RGB. Ask the printer to convert with the profile of the press, and approve gold and night on a proof.

## Rebuild

The files are made from `source/`, so a change is made there and never in the output. The mark and the names are read from `frontend/shared/assets/`, which is the same drawing that the product shows. The colours come from `source/art.py` and have the same values as `frontend/shared/css/tokens.css`.

```bash
cd frontend && npm ci && cd ../brand/source     # the typeface is in the frontend's packages
pip install -r requirements.txt && playwright install chromium
npm install
python build_kit.py               # logo, icons, colours, patterns, social media
python build_print.py             # printed matter, stamp, e-mail signature
python build_art_for_office.py    # pictures inside the Office files
node build_word.cjs && node build_deck.cjs
python build_guide.py             # last: it shows the files above. Needs LibreOffice and Poppler
```

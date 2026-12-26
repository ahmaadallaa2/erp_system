"""Reading the file a user sends, and writing the empty one they start from."""

from dataclasses import dataclass
from decimal import ROUND_HALF_UP, Decimal, InvalidOperation
from io import BytesIO
from zipfile import BadZipFile, ZipFile

from django.core.exceptions import ValidationError
from openpyxl import Workbook, load_workbook
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import get_column_letter
from openpyxl.worksheet.datavalidation import DataValidation

from apps.core.api.lists import fold

from .columns import CHOICE, TEXT, WHOLE

MAX_BYTES = 5 * 1024 * 1024
MAX_UNPACKED = 60 * 1024 * 1024
MAX_ROWS = 2000
MAX_COLUMNS = 60
CENT = Decimal("0.01")


class CellError(ValueError):
    pass


@dataclass
class Sheet:
    # {column key: the title as the user wrote it}
    titles: dict
    ignored: list
    # (number of the row in Excel, {column key: value})
    rows: list


def _refuse(message):
    raise ValidationError({"file": message})


def _open(upload):
    if upload.size > MAX_BYTES:
        _refuse("The file is larger than 5 MB.")
    content = BytesIO(upload.read())
    try:
        # A small file can unpack into a huge one.
        with ZipFile(content) as package:
            if sum(part.file_size for part in package.infolist()) > MAX_UNPACKED:
                _refuse("The file is too large when it is opened.")
        return load_workbook(content, read_only=True, data_only=True)
    except ValidationError:
        raise
    except (BadZipFile, KeyError, ValueError, OSError, TypeError, AttributeError):
        _refuse("This is not an Excel file. Save it as .xlsx and choose it again.")


def _name(text):
    return " ".join(fold(str(text).replace("*", " ")).split())


def read(upload, columns) -> Sheet:
    """The first sheet of the file. Columns are found by their title, in Arabic or in English, in any order."""
    book = _open(upload)
    known = {_name(title): c.key for c in columns for title in (c.ar, c.en, c.key)}
    rows = book.worksheets[0].iter_rows(max_col=MAX_COLUMNS, values_only=True) if book.worksheets else iter(())
    places, ignored, found, titles = None, [], [], {}
    empty = 0
    for number, cells in enumerate(rows, start=1):
        if all(cell is None or str(cell).strip() == "" for cell in cells):
            # A sheet may be formatted a million rows down.
            empty += 1
            if empty > 1000:
                break
            continue
        empty = 0
        if places is None:
            places = {}
            for at, cell in enumerate(cells):
                if cell is None or not str(cell).strip():
                    continue
                key = known.get(_name(cell))
                if key is None:
                    ignored.append(str(cell).strip()[:60])
                elif key in titles:
                    _refuse(f"The column '{str(cell).strip()[:60]}' is there twice.")
                else:
                    places[at], titles[key] = key, str(cell).strip(" *")
            missing = [c.ar + " / " + c.en for c in columns if c.required and c.key not in titles]
            if not titles or missing:
                _refuse(f"The first row must hold the titles of the template. Missing: {', '.join(missing) or 'all of them'}.")
            continue
        found.append((number, {key: cells[at] for at, key in places.items() if at < len(cells)}))
        if len(found) > MAX_ROWS:
            _refuse(f"The file has more than {MAX_ROWS} rows. Split it into smaller files.")
    if not found:
        _refuse("The file has no rows.")
    return Sheet(titles, ignored, found)


def value_of(cell, column):
    """The cell as the serializers take it: text, or None when it is empty."""
    if cell is None or (isinstance(cell, str) and not cell.strip()):
        return None
    if column.kind == TEXT:
        # Excel keeps a phone number as the number 966500000000.0
        return str(int(cell)) if isinstance(cell, float) and cell.is_integer() else str(cell).strip()
    if column.kind == CHOICE:
        for value, words in column.choices.items():
            if _name(cell) in {_name(value), *map(_name, words)}:
                return value
        raise CellError("Choose one of: " + ", ".join(f"{ar} / {en}" for ar, en in column.choices.values()))
    number = _number(cell)
    if number < 0 and not column.signed:
        raise CellError("Ensure this value is greater than or equal to 0.")
    if column.kind == WHOLE:
        if number != number.to_integral_value():
            raise CellError("Enter a whole number.")
        return str(int(number))
    return str(number.quantize(CENT, rounding=ROUND_HALF_UP))


def _number(cell):
    if isinstance(cell, bool):
        raise CellError("A valid number is required.")
    text = fold(str(cell)).replace("٫", ".").translate({ord(c): None for c in ", ٬\u00a0"})
    try:
        number = Decimal(text)
    except InvalidOperation:
        number = None
    if number is None or not number.is_finite() or abs(number) >= Decimal("1e10"):
        raise CellError("A valid number is required.")
    return number


def template(columns, lang, lists=None) -> bytes:
    """An empty sheet with the titles, and a second one that explains them. `lists`: {column key: known values}."""
    book = Workbook()
    sheet = book.active
    sheet.title = "البيانات" if lang == "ar" else "Data"
    guide = book.create_sheet("شرح الأعمدة" if lang == "ar" else "Columns")
    fill, bold = PatternFill("solid", fgColor="146C43"), Font(bold=True, color="FFFFFF")
    for tab in (sheet, guide):
        tab.sheet_view.rightToLeft = lang == "ar"
        tab.freeze_panes = "A2"
    guide.append(["العمود", "مطلوب", "ما يُكتب فيه"] if lang == "ar" else ["Column", "Required", "What to write"])
    yes = "نعم" if lang == "ar" else "Yes"
    word = 0 if lang == "ar" else 1
    for at, column in enumerate(columns, start=1):
        letter = get_column_letter(at)
        sheet.cell(1, at, column.title(lang))
        sheet.column_dimensions[letter].width = max(14, len(column.title(lang)) + 6)
        if column.kind == TEXT:
            # Otherwise Excel drops the zero that a phone number or a code begins with.
            for row in range(2, 502):
                sheet.cell(row, at).number_format = "@"
        words = [pair[word] for pair in column.choices.values()]
        if words:
            choice = DataValidation(type="list", formula1='"' + ",".join(words) + '"', allow_blank=True)
            sheet.add_data_validation(choice)
            choice.add(f"{letter}2:{letter}{MAX_ROWS + 1}")
        about = [getattr(column, f"hint_{lang}"), " / ".join([*words, *(lists or {}).get(column.key, [])])]
        guide.append([getattr(column, lang), yes if column.required else "", " ".join(filter(None, about))])
    for tab in (sheet, guide):
        for cell in tab[1]:
            cell.fill, cell.font = fill, bold
    for letter, width in zip("ABC", (24, 10, 90), strict=True):
        guide.column_dimensions[letter].width = width
    for row in guide.iter_rows(min_row=2):
        row[2].alignment = Alignment(wrap_text=True, vertical="top")
    out = BytesIO()
    book.save(out)
    return out.getvalue()

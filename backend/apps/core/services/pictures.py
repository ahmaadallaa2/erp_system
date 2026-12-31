"""Pictures of the company and its products: made small and clean when they arrive, and read through a signed address."""

from datetime import timedelta
from io import BytesIO

from django.core import signing
from django.core.exceptions import ValidationError
from django.core.files.base import ContentFile
from django.utils import timezone
from PIL import Image, ImageOps, UnidentifiedImageError

MAX_MB = 5
MAX_PIXELS = 40_000_000
FORMATS = ("JPEG", "PNG", "WEBP")
SALT = "wethaq.picture"


def open_picture(file):
    """The picture in an uploaded file. Raises a ValidationError when it is not one."""
    try:
        file.seek(0)
        picture = Image.open(file, formats=FORMATS)
        if picture.width * picture.height > MAX_PIXELS:
            raise ValidationError({"file": "The picture is too large. Make it smaller first."})
        picture.load()
    except (UnidentifiedImageError, OSError, SyntaxError, ValueError, Image.DecompressionBombError) as exc:
        raise ValidationError({"file": "This is not a JPG, PNG or WebP picture."}) from exc
    return picture


def clean_picture(file, *, side) -> ContentFile:
    """
    A WebP copy that fits in a square of `side` pixels. Only the picture is written again: the place where a photo was
    taken, and anything else that hides in a file, stays out.
    """
    if file.size > MAX_MB * 1024 * 1024:
        raise ValidationError({"file": f"The file is larger than {MAX_MB} MB."})
    picture = ImageOps.exif_transpose(open_picture(file))
    picture = picture.convert("RGBA" if picture.has_transparency_data else "RGB")
    picture.thumbnail((side, side))
    out = BytesIO()
    picture.save(out, "WEBP", quality=88)
    return ContentFile(out.getvalue(), name="picture.webp")


def picture_url(picture) -> str | None:
    """
    An address that an <img> can open without a token of its own. It is the same for a whole day, so that browsers keep
    the picture, and it stops working at the end of the next one.
    """
    if not picture:
        return None
    until = timezone.localdate() + timedelta(days=2)
    return f"/api/pictures/{signing.Signer(salt=SALT).sign_object([picture.name, until.isoformat()], compress=True)}/"


def name_from(token) -> str | None:
    """The stored name in a signed address, or None when it is wrong or too old."""
    try:
        name, until = signing.Signer(salt=SALT).unsign_object(token)
    except (signing.BadSignature, ValueError):
        return None
    return name if timezone.localdate().isoformat() < until else None


def replace_picture(record, field, content):
    """Saves a new picture, or none, and deletes the file of the old one."""
    old = getattr(record, field)
    storage, old_name = old.storage, old.name
    setattr(record, field, content)
    record.save(update_fields=[field, "updated_by", "updated_at"])
    if old_name:
        storage.delete(old_name)

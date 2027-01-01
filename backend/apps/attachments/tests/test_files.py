"""Files on documents, the logo of the company and the pictures of products (ADR-0016)."""

import shutil
import tempfile
import time
from io import BytesIO
from unittest import mock
from zipfile import ZipFile

from django.core.files.storage import default_storage
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import override_settings
from PIL import Image

from apps.accounting.models import Account, Expense
from apps.core.models import Attachment
from apps.core.models.company import Branch, Company
from apps.core.tests.erp import ErpTestCase
from apps.users.roles import ROLE_ACCOUNTANT, ROLE_ACCOUNTING_MANAGER, ROLE_AUDITOR, ROLE_SALES_USER

FILES = "/api/attachments/"
PDF = b"%PDF-1.4\n1 0 obj\n"


def picture(name="photo.jpg", size=(1200, 600), kind="JPEG", **options):
    out = BytesIO()
    Image.new("RGB", size, "#116a43").save(out, kind, **options)
    return SimpleUploadedFile(name, out.getvalue())


def office(name="list.xlsx", folder="xl/workbook.xml"):
    out = BytesIO()
    with ZipFile(out, "w") as parts:
        parts.writestr("[Content_Types].xml", "<Types/>")
        parts.writestr(folder, "<x/>")
    return SimpleUploadedFile(name, out.getvalue())


class FilesCase(ErpTestCase):
    @classmethod
    def setUpTestData(cls):
        super().setUpTestData()
        accounts = {a.code: a for a in Account.objects.filter(company=cls.company)}
        cls.expense = Expense.objects.create(
            company=cls.company, branch=cls.branch, date="2026-10-10", account=accounts["5002"], paid_from=accounts["1001"], amount=50
        )  # fmt: skip
        cls.accountant = cls.person("accountant", ROLE_ACCOUNTANT)

    def setUp(self):
        super().setUp()
        folder = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, folder, ignore_errors=True)
        settings = override_settings(MEDIA_ROOT=folder)
        settings.enable()
        self.addCleanup(settings.disable)

    def add(self, file, status=201, by=None, record=None, on="expense", **more):
        body = {"on": on, "id": (record or self.expense).pk, "file": file, **more}
        reply = self.as_user(by or self.admin).post(FILES, body, format="multipart")
        self.assertEqual(reply.status_code, status, getattr(reply, "data", None))
        return reply.data

    def listed(self, by=None, on="expense", record=None):
        return self.as_user(by or self.admin).get(FILES, {"on": on, "id": (record or self.expense).pk})


class AttachmentTests(FilesCase):
    def test_a_record_that_is_deleted_meanwhile(self):
        def deleted(file):
            Expense.objects.filter(pk=self.expense.pk).delete()

        with mock.patch("apps.attachments.services.check_file", side_effect=deleted):
            self.assertIn("deleted", str(self.add(SimpleUploadedFile("a.pdf", PDF), 400)))

    def test_a_receipt_is_added_read_and_deleted(self):
        added = self.add(SimpleUploadedFile("إيصال.pdf", PDF), by=self.accountant, note="October")
        self.assertEqual((added["name"], added["file_type"], added["size"], added["added_by"]), ("إيصال.pdf", "pdf", len(PDF), "Accountant"))
        self.assertEqual([row["note"] for row in self.listed().data], ["October"])
        reply = self.client.get(f"{FILES}{added['id']}/")
        self.assertEqual(b"".join(reply.streaming_content), PDF)
        self.assertEqual((reply["Content-Type"], reply["X-Content-Type-Options"]), ("application/pdf", "nosniff"))
        self.assertIn("attachment", reply["Content-Disposition"])
        stored = Attachment.objects.get().file.name
        self.assertEqual(self.client.delete(f"{FILES}{added['id']}/").status_code, 204)
        self.assertFalse(default_storage.exists(stored))

    def test_the_content_must_be_what_the_name_says(self):
        self.add(office())
        self.add(office("letter.docx", "word/document.xml"))
        self.add(picture())
        for name, content in (
            ("run.exe", b"MZ"),
            ("page.html", b"<script>"),
            ("drawing.svg", b"<svg/>"),
            ("receipt.pdf", b"MZ program"),
            ("photo.png", b"not a picture"),
            ("list.xlsx", b"PK broken"),
            ("list.xlsx", office("letter.docx", "word/document.xml").read()),
        ):
            with self.subTest(name):
                self.assertIn("file", self.add(SimpleUploadedFile(name, content), 400))

    def test_size_and_number_have_a_limit(self):
        with mock.patch("apps.attachments.services.MAX_MB", 0):
            self.add(SimpleUploadedFile("a.pdf", PDF), 400)
        with mock.patch("apps.attachments.services.MAX_FILES", 1):
            self.add(SimpleUploadedFile("a.pdf", PDF))
            self.add(SimpleUploadedFile("b.pdf", PDF), 400)

    def test_files_follow_the_permissions_of_the_document(self):
        added = self.add(SimpleUploadedFile("a.pdf", PDF))
        auditor, seller = self.person("auditor", ROLE_AUDITOR), self.person("seller", ROLE_SALES_USER)
        self.assertEqual(self.listed(by=auditor).status_code, 200)
        self.add(SimpleUploadedFile("b.pdf", PDF), 403, by=auditor)
        self.assertEqual(self.listed(by=seller).status_code, 404)
        self.assertEqual(self.as_user(seller).get(f"{FILES}{added['id']}/").status_code, 404)
        self.assertEqual(self.as_user(self.accountant).delete(f"{FILES}{added['id']}/").status_code, 403)

    def test_another_branch_and_another_company(self):
        added = self.add(SimpleUploadedFile("a.pdf", PDF))
        far = self.person("far", ROLE_ACCOUNTANT, branch=Branch.objects.create(company=self.company, name="Jeddah"))
        stranger = self.person("stranger", ROLE_ACCOUNTING_MANAGER)
        stranger.company, stranger.branch = Company.objects.create(name="Other"), None
        stranger.save()
        for user in (far, stranger):
            self.assertEqual(self.listed(by=user).status_code, 404)
            self.assertEqual(self.as_user(user).get(f"{FILES}{added['id']}/").status_code, 404)
            self.assertEqual(self.as_user(user).delete(f"{FILES}{added['id']}/").status_code, 404)
            self.add(SimpleUploadedFile("b.pdf", PDF), 404, by=user)

    def test_a_deleted_draft_leaves_no_files(self):
        order = self.client.post(
            "/api/orders/",
            {"kind": "sales", "branch": self.branch.pk, "partner": self.customer.pk, "date": "2026-10-10",
             "lines": [{"product": self.product.pk, "quantity": "1", "unit_price": "10"}]},
            format="json",
        )  # fmt: skip
        self.assertEqual(order.status_code, 201, order.data)
        body = {"on": "order", "id": order.data["id"], "file": SimpleUploadedFile("a.pdf", PDF)}
        self.assertEqual(self.client.post(FILES, body, format="multipart").status_code, 201)
        stored = Attachment.objects.get().file.name
        self.assertEqual(self.client.delete(f"/api/orders/{order.data['id']}/").status_code, 204)
        self.assertFalse(Attachment.objects.exists() or default_storage.exists(stored))


class PictureTests(FilesCase):
    LOGO = "/api/company/logo/"

    def put(self, path, file, status=200, by=None):
        reply = self.as_user(by or self.admin).put(path, {"file": file}, format="multipart")
        self.assertEqual(reply.status_code, status, reply.data)
        return reply.data

    def test_a_logo_is_made_small_and_clean_and_opens_without_a_token(self):
        exif = Image.Exif()
        exif[0x010E] = "secret place"
        address = self.put(self.LOGO, picture(size=(3000, 1500), exif=exif))["picture"]
        self.assertEqual(self.client.get("/api/company/").data["logo"], address)
        self.assertEqual(self.client.get("/api/auth/context/").data["company"]["logo"], address)
        self.client.force_authenticate(None)
        reply = self.client.get(address)
        self.assertEqual((reply.status_code, reply["Content-Type"]), (200, "image/webp"))
        content = b"".join(reply.streaming_content)
        shown = Image.open(BytesIO(content))
        self.assertEqual((shown.size, b"secret place" in content), ((600, 300), False))

    def test_an_address_cannot_be_made_up_and_gets_old(self):
        address = self.put(self.LOGO, picture())["picture"]
        self.assertEqual(self.client.get(address[:-2] + "x/").status_code, 404)
        with mock.patch("apps.core.services.pictures.timezone.localdate") as today:
            today.return_value.isoformat.return_value = "2999-01-01"
            self.assertEqual(self.client.get(address).status_code, 404)

    def test_a_new_picture_replaces_the_file_of_the_old_one(self):
        path = f"/api/inventory/products/{self.product.pk}/picture/"
        self.put(path, picture())
        self.product.refresh_from_db()
        first = self.product.image.name
        address = self.put(path, picture(kind="PNG", name="b.png"))["picture"]
        self.assertFalse(default_storage.exists(first))
        # The same address later in the day too, so that browsers keep the picture.
        with mock.patch("django.core.signing.time.time", return_value=time.time() + 3600):
            self.assertEqual(self.client.get(f"/api/inventory/products/{self.product.pk}/").data["image"], address)
        self.assertEqual(self.client.delete(path).data, {"picture": None})

    def test_what_is_not_a_picture_and_who_may_not(self):
        for name in ("a.jpg", "a.svg"):
            self.assertIn("file", self.put(self.LOGO, SimpleUploadedFile(name, b"<svg/>"), 400))
        self.put(self.LOGO, picture(), 403, by=self.accountant)
        self.put(f"/api/inventory/products/{self.product.pk}/picture/", picture(), 403, by=self.accountant)

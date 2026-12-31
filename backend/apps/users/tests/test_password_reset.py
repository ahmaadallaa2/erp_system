import re

from django.core import mail
from django.core.cache import cache
from django.test import override_settings

from apps.core.models import AuditLog
from apps.core.tests.erp import ErpTestCase

FORGOT, RESET, LOGIN, ME = (f"/api/auth/{p}/" for p in ("password/forgot", "password/reset", "login", "me"))
NEW = "Another-Long-Password-9"


@override_settings(EMAIL_IN_BACKGROUND=False, FRONTEND_URL="https://erp.example.com/")
class PasswordResetTests(ErpTestCase):
    def setUp(self):
        cache.clear()  # the limits of the tests before
        self.client.force_authenticate(None)

    def ask(self, email="admin@example.com", status=204, **more):
        reply = self.client.post(FORGOT, {"email": email, **more}, format="json")
        self.assertEqual(reply.status_code, status)

    def link(self):
        self.ask()
        return re.search(r"https://erp\.example\.com/reset-password#([\w-]+)\.([\w-]+)", mail.outbox[-1].body).groups()

    def reset(self, uid, token, password=NEW):
        return self.client.post(RESET, {"uid": uid, "token": token, "new_password": password}, format="json")

    def sign_in(self, password, status=200):
        reply = self.client.post(LOGIN, {"email": "admin@example.com", "password": password}, format="json")
        self.assertEqual(reply.status_code, status)
        return reply.data

    def test_a_link_sets_a_new_password_once(self):
        uid, token = self.link()
        self.assertEqual(self.reset(uid, token).status_code, 204)
        self.sign_in(NEW)
        self.sign_in("password", 401)
        self.assertEqual(self.reset(uid, token, "Third-Long-Password-7").status_code, 400)
        row = AuditLog.objects.latest("pk")
        self.assertEqual((row.changes, row.user), ({"password": {"old": None, "new": None}}, self.admin))

    def test_nobody_learns_who_has_an_account(self):
        self.ask("nobody@example.com")
        self.admin.is_active = False
        self.admin.save()
        self.ask()
        self.assertEqual(mail.outbox, [])

    def test_the_language_of_the_message(self):
        self.ask()
        self.ask(lang="en")
        self.assertIn("مرحبًا Admin", mail.outbox[0].body)
        self.assertIn("Hello Admin", mail.outbox[1].body)
        self.assertEqual(mail.outbox[1].alternatives[0].mimetype, "text/html")

    def test_a_wrong_link_and_a_weak_password(self):
        uid, token = self.link()
        for pair in ((uid, "x-y"), ("AAAA", token), ("%%", token), (uid, token[:-1] + ("1" if token[-1] == "0" else "0"))):
            self.assertEqual(self.reset(*pair).status_code, 400)
        self.assertIn("new_password", self.reset(uid, token, "1234").data)
        self.assertEqual(self.reset(uid, token).status_code, 204)  # the link still works after a weak try

    def test_a_link_gets_old(self):
        uid, token = self.link()
        with override_settings(PASSWORD_RESET_TIMEOUT=-1):
            self.assertEqual(self.reset(uid, token).status_code, 400)

    def test_a_mailbox_is_not_filled(self):
        for _ in range(3):
            self.ask()
        self.ask(status=429)
        self.ask("Admin@Example.com", status=429)
        self.ask("other@example.com")

    @override_settings(EMAIL_BACKEND="django.core.mail.backends.smtp.EmailBackend", EMAIL_HOST="")
    def test_a_server_without_mail_says_so(self):
        self.ask(status=503)

    def test_a_new_password_signs_out_every_other_device(self):
        old = self.sign_in("password")
        uid, token = self.link()
        self.reset(uid, token)
        header = {"HTTP_AUTHORIZATION": f"Bearer {old['access']}"}
        self.assertEqual(self.client.get(ME, **header).status_code, 401)

    def test_the_device_that_changes_the_password_stays(self):
        here, there = self.sign_in("password"), self.sign_in("password")
        reply = self.client.post(
            "/api/auth/me/password/", {"current_password": "password", "new_password": NEW}, format="json",
            HTTP_AUTHORIZATION=f"Bearer {here['access']}",
        )  # fmt: skip
        self.assertEqual(reply.status_code, 200)
        self.assertEqual(self.client.get(ME, HTTP_AUTHORIZATION=f"Bearer {reply.data['access']}").status_code, 200)
        self.assertEqual(self.client.get(ME, HTTP_AUTHORIZATION=f"Bearer {there['access']}").status_code, 401)

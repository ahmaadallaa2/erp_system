from django.test import override_settings

from apps.core.models.company import Branch
from apps.core.tests.erp import ErpTestCase
from apps.inventory.models import Warehouse
from apps.notifications.models import Notification
from apps.payroll.models import Employee
from apps.users.roles import ROLE_ACCOUNTANT, ROLE_BRANCH_MANAGER, ROLE_COMPANY_ADMIN, ROLE_SALES_USER

ME = "/api/notifications/"


@override_settings(ANALYTICS_FIXED_TODAY="2026-11-20")
class NotificationTests(ErpTestCase):
    @classmethod
    def setUpTestData(cls):
        super().setUpTestData()
        cls.boss = cls.person("boss", ROLE_BRANCH_MANAGER)
        cls.accountant = cls.person("accountant", ROLE_ACCOUNTANT)
        cls.other = Branch.objects.create(company=cls.company, name="Jeddah")
        cls.far = cls.person("far", ROLE_ACCOUNTANT, branch=cls.other)
        cls.employee = Employee.objects.create(company=cls.company, branch=cls.branch, name="Ali", hired_on="2025-01-01")

    def mine(self, user):
        reply = self.as_user(user).get(ME)
        self.assertEqual(reply.status_code, 200)
        return [(row["kind"], row["is_read"]) for row in reply.data["rows"]]

    def ask(self):
        body = {"employee": self.employee.pk, "date": "2026-11-02", "amount": "900", "instalment": "300", "first_month": "2026-12-01"}
        return self.as_user(self.boss).post("/api/payroll/advances/", body, format="json").data["id"]

    def test_an_advance_from_the_question_to_the_payment(self):
        pk = self.ask()
        self.assertEqual(self.mine(self.admin), [("advance_asked", False)])
        self.assertEqual(self.mine(self.boss), [])  # nobody hears of what they did
        self.as_user(self.admin).post(f"/api/payroll/advances/{pk}/approve/", {}, format="json")
        self.assertEqual(self.mine(self.admin), [("advance_asked", True)])  # nothing waits any more
        self.assertEqual(self.mine(self.boss), [("advance_approved", False)])
        self.assertEqual(self.mine(self.accountant), [("advance_to_pay", False)])
        self.assertEqual(self.mine(self.far), [])  # another branch

    def test_a_rejection_brings_the_reason(self):
        pk = self.ask()
        self.as_user(self.admin).post(f"/api/payroll/advances/{pk}/reject/", {"reason": "Not now"}, format="json")
        row = self.as_user(self.boss).get(ME).data["rows"][0]
        self.assertEqual((row["kind"], row["detail"], row["actor_name"]), ("advance_rejected", "Not now", "Admin"))

    def test_a_deleted_request_takes_its_messages_along(self):
        pk = self.ask()
        self.assertEqual(self.as_user(self.boss).delete(f"/api/payroll/advances/{pk}/").status_code, 204)
        self.assertFalse(Notification.objects.exists())

    def test_reading_marks_only_what_was_seen_and_only_mine(self):
        second = self.person("second", ROLE_COMPANY_ADMIN)
        self.ask()
        seen = self.as_user(self.admin).get(ME).data["rows"][0]["id"]
        self.ask()
        self.assertEqual(self.as_user(self.admin).get(ME, {"count": "true"}).data, {"unread": 2, "rows": []})
        self.assertEqual(self.client.post(ME + "read/", {"up_to": seen}, format="json").status_code, 204)
        self.assertEqual(self.client.get(ME).data["unread"], 1)
        self.assertEqual(self.as_user(second).get(ME).data["unread"], 2)

    def test_a_transfer_request_reaches_the_keeper_and_comes_back(self):
        keeper = self.person("keeper", branch=self.other)
        source = Warehouse.objects.create(company=self.company, branch=self.other, name="Far", keeper=keeper)
        seller = self.person("seller", ROLE_SALES_USER)
        body = {
            "source_warehouse": source.pk, "destination_warehouse": self.warehouse.pk,
            "lines": [{"product": self.product.pk, "quantity": "1"}],
        }  # fmt: skip
        reply = self.as_user(seller).post("/api/inventory/transfer-requests/", body, format="json")
        self.assertEqual(reply.status_code, 201, reply.data)
        self.assertEqual(self.mine(keeper), [("transfer_asked", False)])
        self.assertEqual(self.mine(self.boss), [])
        path = f"/api/inventory/transfer-requests/{reply.data['id']}/reject/"
        self.assertEqual(self.as_user(keeper).post(path, {"reason": "Empty"}, format="json").status_code, 200)
        self.assertEqual(self.mine(seller), [("transfer_rejected", False)])
        self.assertEqual(self.mine(keeper), [("transfer_asked", True)])

from decimal import Decimal

from rest_framework.test import APITestCase

from apps.core.models.company import Branch, Company
from apps.inventory.models import Category, Product, StockBalance, StockTransaction, TransferRequest, Unit, Warehouse
from apps.users.models import User
from apps.users.roles import (
    ROLE_ACCOUNTANT,
    ROLE_INVENTORY_MANAGER,
    ROLE_INVENTORY_USER,
    ROLE_SALES_USER,
    assign_role,
)

URL = "/api/inventory/transfer-requests/"


class TransferRequestTests(APITestCase):
    def setUp(self):
        self.company = Company.objects.create(name="Company")
        self.riyadh = Branch.objects.create(company=self.company, name="Riyadh")
        self.jeddah = Branch.objects.create(company=self.company, name="Jeddah")
        self.rep = self.person("rep", self.riyadh, ROLE_SALES_USER)
        self.keeper = self.person("keeper", self.jeddah, ROLE_INVENTORY_USER)
        self.manager = self.person("manager", self.jeddah, ROLE_INVENTORY_MANAGER)
        self.source = Warehouse.objects.create(
            company=self.company, branch=self.jeddah, name="Jeddah Main", keeper=self.keeper
        )
        self.destination = Warehouse.objects.create(company=self.company, branch=self.riyadh, name="Riyadh Main")
        unit = Unit.objects.create(name="Piece", short_name="PCS")
        self.category = Category.objects.create(company=self.company, name="Main")
        self.product = Product.objects.create(
            company=self.company, category=self.category, unit=unit, name="Pump", product_type="storable"
        )
        StockBalance.objects.create(
            company=self.company, warehouse=self.source, product=self.product, quantity=Decimal("10")
        )

    def person(self, name, branch, role, company=None):
        user = User.objects.create_user(
            email=f"{name}@example.com", password="password", full_name=name.title(),
            company=company or self.company, branch=branch,
        )  # fmt: skip
        assign_role(user, role)
        return user

    def ask(self, user=None, quantity="4", **changes):
        self.client.force_authenticate(user or self.rep)
        body = {
            "source_warehouse": self.source.pk,
            "destination_warehouse": self.destination.pk,
            "lines": [{"product": self.product.pk, "quantity": quantity}],
        }
        return self.client.post(URL, body | changes, format="json")

    def act(self, user, pk, step, body=None):
        self.client.force_authenticate(user)
        return self.client.post(f"{URL}{pk}/{step}/", body or {}, format="json")

    def held(self, warehouse):
        balance = StockBalance.objects.filter(warehouse=warehouse, product=self.product).first()
        return balance.quantity if balance else Decimal("0")

    def test_a_request_waits_and_moves_nothing(self):
        reply = self.ask()
        self.assertEqual(reply.status_code, 201, reply.data)
        self.assertEqual((reply.data["number"], reply.data["status"]), ("TRQ-00001", "pending"))
        self.assertEqual(reply.data["keeper_name"], "Keeper")
        self.assertEqual((reply.data["can_decide"], reply.data["can_withdraw"]), (False, True))
        self.assertIsNone(reply.data["lines"][0]["available"])
        self.assertEqual(self.held(self.source), Decimal("10"))
        self.assertFalse(StockTransaction.objects.exists())

    def test_the_keeper_approves_and_the_stock_moves_with_a_posted_transfer(self):
        pk = self.ask().data["id"]
        self.client.force_authenticate(self.keeper)
        self.assertEqual(self.client.get(f"{URL}{pk}/").data["lines"][0]["available"], "10.00")
        reply = self.act(self.keeper, pk, "approve")
        self.assertEqual(reply.status_code, 200, reply.data)
        self.assertEqual((reply.data["status"], reply.data["decided_by_name"]), ("approved", "Keeper"))
        transfer = StockTransaction.objects.get()
        self.assertEqual((transfer.status, transfer.transaction_type, transfer.reference), ("posted", "TRANSFER", "TRQ-00001"))
        self.assertEqual((self.held(self.source), self.held(self.destination)), (Decimal("6"), Decimal("4")))

    def test_an_inventory_manager_decides_for_a_warehouse_without_a_keeper(self):
        Warehouse.objects.filter(pk=self.source.pk).update(keeper=None)
        self.assertEqual(self.act(self.manager, self.ask().data["id"], "approve").status_code, 200)

    def test_who_may_not_decide(self):
        pk = self.ask().data["id"]
        colleague = self.person("colleague", self.jeddah, ROLE_INVENTORY_USER)
        elsewhere = self.person("elsewhere", self.riyadh, ROLE_INVENTORY_MANAGER)
        for user in (self.rep, colleague, elsewhere):
            self.assertEqual(self.act(user, pk, "approve").status_code, 403, user.email)
            self.assertEqual(self.act(user, pk, "reject", {"reason": "no"}).status_code, 403, user.email)
        self.assertEqual(self.held(self.source), Decimal("10"))

    def test_a_rejection_needs_a_reason_and_is_final(self):
        pk = self.ask().data["id"]
        self.assertEqual(self.act(self.keeper, pk, "reject").status_code, 400)
        reply = self.act(self.keeper, pk, "reject", {"reason": "Kept for an order"})
        self.assertEqual((reply.data["status"], reply.data["reason"]), ("rejected", "Kept for an order"))
        self.assertEqual(self.act(self.keeper, pk, "approve").status_code, 409)
        self.assertEqual(self.held(self.source), Decimal("10"))

    def test_only_the_requester_withdraws_and_only_while_it_waits(self):
        pk = self.ask().data["id"]
        self.assertEqual(self.act(self.keeper, pk, "withdraw").status_code, 403)
        self.assertEqual(self.act(self.rep, pk, "withdraw").data["status"], "withdrawn")
        self.assertEqual(self.act(self.rep, pk, "withdraw").status_code, 409)
        self.assertEqual(self.act(self.keeper, pk, "approve").status_code, 409)

    def test_too_little_stock_leaves_the_request_waiting(self):
        pk = self.ask(quantity="11").data["id"]
        reply = self.act(self.keeper, pk, "approve")
        self.assertEqual(reply.status_code, 400)
        self.assertIn("Insufficient stock", str(reply.data))
        self.assertEqual(TransferRequest.objects.get().status, "pending")
        self.assertFalse(StockTransaction.objects.exists())

    def test_the_keeper_moves_stock_out_of_their_own_warehouse_at_once(self):
        reply = self.ask(self.keeper)
        self.assertEqual((reply.status_code, reply.data["status"]), (201, "approved"))
        self.assertEqual(self.held(self.destination), Decimal("4"))
        self.assertEqual(self.ask(self.keeper, quantity="50").status_code, 400)
        self.assertEqual(TransferRequest.objects.count(), 1)

    def test_what_a_request_refuses(self):
        other = Company.objects.create(name="Other")
        foreign = Warehouse.objects.create(
            company=other, branch=Branch.objects.create(company=other, name="There"), name="Foreign"
        )
        third = Warehouse.objects.create(company=self.company, branch=self.jeddah, name="Jeddah Second")
        service = Product.objects.create(
            company=self.company, category=self.category, unit=self.product.unit, name="Repair", product_type="service"
        )
        line = {"product": self.product.pk, "quantity": "1"}
        for changes in (
            {"source_warehouse": foreign.pk},
            {"destination_warehouse": self.source.pk},
            {"destination_warehouse": third.pk},  # neither side is in the branch of the user
            {"lines": []},
            {"lines": [line, line]},
            {"lines": [line | {"quantity": "0"}]},
            {"lines": [line | {"product": service.pk}]},
        ):
            self.assertEqual(self.ask(**changes).status_code, 400, changes)
        self.assertFalse(TransferRequest.objects.exists())

    def test_who_sees_a_request(self):
        pk = self.ask().data["id"]
        dammam = Branch.objects.create(company=self.company, name="Dammam")
        stranger = self.person("stranger", dammam, ROLE_SALES_USER)
        accountant = self.person("accountant", self.riyadh, ROLE_ACCOUNTANT)
        other = Company.objects.create(name="Other")
        foreigner = self.person("foreigner", Branch.objects.create(company=other, name="There"), ROLE_SALES_USER, other)
        for user, code in ((self.keeper, 200), (stranger, 404), (accountant, 403), (foreigner, 404)):
            self.client.force_authenticate(user)
            self.assertEqual(self.client.get(f"{URL}{pk}/").status_code, code, user.email)

    def test_the_list_of_what_waits_for_me_and_the_dashboard_agree(self):
        self.ask()
        self.act(self.keeper, self.ask().data["id"], "reject", {"reason": "no"})
        for user, count in ((self.keeper, 1), (self.manager, 1), (self.rep, 0)):
            self.client.force_authenticate(user)
            self.assertEqual(self.client.get(URL, {"waiting": "true"}).data["count"], count, user.email)
            section = self.client.get("/api/dashboard/").data["transfer_requests"]
            self.assertEqual(section, {"waiting_count": count}, user.email)
        self.assertEqual(self.client.get(URL, {"status": "rejected", "search": "jeddah"}).data["count"], 1)

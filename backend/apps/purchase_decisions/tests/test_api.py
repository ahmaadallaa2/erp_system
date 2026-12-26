from datetime import datetime, timedelta, timezone
from decimal import Decimal
from unittest import mock
from uuid import uuid4

from django.db import IntegrityError, connection, transaction
from django.test import override_settings
from django.test.utils import CaptureQueriesContext

from apps.inventory.models import Product, StockBalance
from apps.purchase_decisions import conf
from apps.purchase_decisions.engine.demand import seed_for
from apps.purchase_decisions.engine.proposal import propose
from apps.purchase_decisions.engine.scenarios import simulate
from apps.purchase_decisions.engine.types import Item, Request
from apps.purchase_decisions.history import read_history
from apps.purchase_decisions.models import PurchaseDecision
from apps.purchases.models import PurchaseInvoice

from .base import TODAY, URL, DecisionTestCase, ago


class InputTests(DecisionTestCase):
    def test_a_new_decision_waits_for_the_owners_quantities(self):
        got = self.create()
        self.assertEqual((got["number"], got["status"]), ("PD-00001", "awaiting_own_plan"))
        self.assertEqual([got[key] for key in ("own_plan", "proposal", "scenarios", "decision")], [None] * 4)
        self.assertEqual((got["budget"], got["start_date"], got["end_date"]), ("2000.00", "2026-11-15", "2026-12-12"))
        self.assertEqual(got["created_by"], {"id": str(self.buyer.pk), "name": "buyer"})
        self.assertEqual(got["warehouse"], {"id": str(self.store.pk), "name": "Riyadh store"})
        fan = {"id": str(self.fan.pk), "name": "Fan", "sku": self.fan.sku, "unit": "Piece"}
        numbers = {"lead_time_days": 7, "minimum_order": None, "stock_now": "8.00", "unit_cost": "50.00"}
        self.assertEqual(got["lines"][0], {"id": got["lines"][0]["id"], "product": fan} | numbers)
        self.assertEqual(self.get(got["id"] + "/"), got)

    def test_cost_and_stock_stay_as_they_were(self):
        got = self.create()
        Product.objects.filter(pk=self.fan.pk).update(average_cost="99.00")
        self.sell(TODAY, self.fan, 3)
        self.assertEqual(self.get(got["id"] + "/")["lines"], got["lines"])
        proposed = self.post(f"{got['id']}/own-plan/", {"lines": self.quantities(got, "10", "0")})
        self.assertEqual(proposed["own_plan"]["total"], "500.00")

    def refused(self, field, *products, **changes):
        body = self.post("", self.inputs(*products, **changes), 400)
        self.assertEqual(list(body), [field], body)
        self.assertEqual(PurchaseDecision.objects.count(), 0)
        return str(body[field])

    def test_wrong_inputs_are_refused_on_their_field(self):
        day = timedelta(days=1)
        self.refused("budget", budget="0.00")
        self.refused("budget", budget="1.001")
        self.assertIn("2026-11-15", self.refused("start_date", start_date=str(TODAY - day)))
        self.refused("end_date", start_date=str(TODAY + 9 * day), end_date=str(TODAY + 8 * day))
        self.refused("end_date", end_date=str(TODAY + 182 * day))
        self.create(end_date=str(TODAY + 181 * day))
        PurchaseDecision.objects.all().delete()
        self.refused("lines", lines=[])
        self.refused("lines", lines=self.inputs()["lines"] * 26)

    def test_wrong_products_are_refused(self):
        line = self.inputs(self.fan)["lines"][0]
        self.assertIn("twice", self.refused("lines", self.fan, self.fan))
        self.refused("lines", self.other_fan)
        self.refused("lines", lines=[line | {"product": str(uuid4())}])
        self.refused("lines", lines=[line | {"lead_time_days": -1}])
        self.refused("lines", lines=[line | {"minimum_order": "-1"}])
        self.assertIn("Repair", self.refused("lines", self.product("Repair", "5.00", product_type="service")))
        self.assertIn("New fan", self.refused("lines", self.product("New fan", "0.00")))
        self.refused("lines", self.product("Old fan", "5.00", is_active=False))

    def test_a_warehouse_outside_the_scope_is_refused(self):
        self.refused("warehouse", warehouse=str(self.jeddah_store.pk))
        self.refused("warehouse", warehouse=str(self.other_store.pk))
        self.client.force_authenticate(self.owner)
        self.assertEqual(self.create(warehouse=str(self.jeddah_store.pk))["warehouse"]["name"], "Jeddah store")
        self.post("", self.inputs(warehouse=str(self.other_store.pk)), 400)

    def test_numbers_go_up_in_each_company(self):
        self.assertEqual([self.create()["number"] for _ in range(2)], ["PD-00001", "PD-00002"])
        manager = self.make_user("other", self.other_branch, "PurchaseManager", company=self.other_store.company)
        self.client.force_authenticate(manager)
        self.assertEqual(self.create(self.other_fan, warehouse=str(self.other_store.pk))["number"], "PD-00001")

    def test_today_is_the_day_in_riyadh_unless_it_is_fixed(self):
        self.assertEqual(conf.today(), TODAY)
        late = datetime(2026, 12, 1, 22, 30, tzinfo=timezone.utc)
        with override_settings(ANALYTICS_FIXED_TODAY=""), mock.patch.object(conf.timezone, "now", return_value=late):
            self.assertEqual(str(conf.today()), "2026-12-02")


class OwnPlanTests(DecisionTestCase):
    def test_nothing_of_the_proposal_is_there_before_the_owners_quantities(self):
        decision = self.create()
        line = decision["lines"][0]["id"]
        self.post(f"{decision['id']}/recalculate/", {"revision": 1, "forecasts": [{"line": line, "value": "5"}]}, 409)
        self.post(f"{decision['id']}/decide/", {"revision": 1, "action": "accept"}, 409)
        self.get(f"{decision['id']}/outcome/", 409)
        self.assertFalse(PurchaseDecision.objects.get().proposals.exists())

    def test_the_owners_plan_brings_the_proposal(self):
        got = self.proposed()
        self.assertEqual(got["status"], "proposed")
        plan = got["own_plan"]
        self.assertEqual((plan["total"], plan["budget_left"]), ("600.00", "1400.00"))
        rows = [(row["quantity"], row["total"]) for row in plan["lines"]]
        self.assertEqual(rows, [("10.00", "500.00"), ("1.00", "100.00")])
        self.assertEqual((got["proposal"]["revision"], got["proposal"]["range_percent"]), (1, 80))
        self.assertEqual([x["key"] for x in got["scenarios"]], ["proposal", "own", "nothing"])
        self.assertIsNone(got["decision"])
        self.assertEqual(self.get(got["id"] + "/"), got)

    def test_the_figures_are_the_ones_of_the_engine(self):
        got = self.proposed()
        past = read_history(self.store, [self.fan.pk, self.heater.pk], TODAY)
        items = [
            Item(line["id"], past[pk].days, past[pk].stock_now, Decimal(line["unit_cost"]), 7)
            for line, pk in zip(got["lines"], (self.fan.pk, self.heater.pk))
        ]
        request = Request(items, Decimal(2000), TODAY, TODAY, TODAY + timedelta(days=27), seed_for(got["id"], 1))
        expected = propose(request)
        self.assertEqual(got["proposal"]["budget_used"], f"{expected.budget_used:.2f}")
        for line, want in zip(got["proposal"]["lines"], expected.lines):
            self.assertEqual(line["forecast"]["high"], f"{want.forecast.high:.2f}")
            self.assertEqual((line["quantity"], line["total"]), (f"{want.quantity:.2f}", f"{want.total:.2f}"))
            self.assertEqual(line["reasons"], list(want.reasons))
        plan = {items[0].key: Decimal(10), items[1].key: Decimal(1)}
        own = simulate(request, {"own": plan})["own"]
        self.assertEqual(got["scenarios"][1]["cash_tied_up"]["expected"], f"{own.cash_tied_up.expected:.2f}")
        self.assertEqual(got["scenarios"][1]["lines"][0]["quantity"], "10.00")
        self.assertGreater(expected.lines[0].quantity, 0)

    def test_the_owners_plan_is_saved_once(self):
        got = self.proposed()
        self.post(f"{got['id']}/own-plan/", {"lines": self.quantities(got, "1", "1")}, 409)
        self.assertEqual(self.get(got["id"] + "/"), got)

    def test_every_line_needs_one_quantity_within_the_budget(self):
        decision = self.create()
        lines = self.quantities(decision, "10", "1")
        path = f"{decision['id']}/own-plan/"
        for wrong in (
            lines[:1],
            lines + lines[:1],
            [lines[0], {"line": str(uuid4()), "quantity": "1"}],
            [lines[0], {"line": lines[1]["line"], "quantity": "-1"}],
            [lines[0], {"line": lines[1]["line"], "quantity": "15.01"}],  # 500 + 1,501
        ):
            self.assertEqual(list(self.post(path, {"lines": wrong}, 400)), ["lines"])
        self.assertEqual(self.get(decision["id"] + "/")["status"], "awaiting_own_plan")
        self.post(path, {"lines": self.quantities(decision, "10", "15")})

    def test_the_total_of_different_units_is_not_added_up(self):
        self.stock("IN", ago(60), self.cable, 50)
        got = self.proposed(self.fan, self.cable)
        self.assertEqual([x["stock_left"] for x in got["scenarios"]], [None] * 3)
        self.assertIsNotNone(got["scenarios"][0]["lines"][0]["stock_left"])
        self.assertIsNotNone(self.proposed()["scenarios"][0]["stock_left"])


class RecalculateTests(DecisionTestCase):
    def recalculate(self, decision, status=200, revision=None, **values):
        forecasts = [{"line": decision["lines"][int(n[1:])]["id"], "value": value} for n, value in values.items()]
        body = {"revision": revision or decision["proposal"]["revision"], "forecasts": forecasts}
        return self.post(f"{decision['id']}/recalculate/", body, status)

    def test_a_changed_forecast_makes_a_new_proposal(self):
        first = self.proposed()
        second = self.recalculate(first, x0="30")
        line, before = second["proposal"]["lines"][0], first["proposal"]["lines"][0]
        self.assertEqual(second["proposal"]["revision"], 2)
        self.assertEqual((line["forecast"]["expected"], line["forecast_source"]), ("30.00", "owner"))
        self.assertEqual(line["system_forecast"], before["system_forecast"])
        self.assertGreater(Decimal(line["quantity"]), Decimal(before["quantity"]))
        self.assertEqual(second["proposal"]["lines"][1]["forecast_source"], "system")
        self.assertEqual(second["own_plan"], first["own_plan"])
        self.assertNotEqual(second["scenarios"][2], first["scenarios"][2])

    def test_a_forecast_of_the_owner_stays_in_the_next_revision(self):
        third = self.recalculate(self.recalculate(self.proposed(), x0="30"), x1="9")
        self.assertEqual([x["forecast"]["expected"] for x in third["proposal"]["lines"]], ["30.00", "9.00"])
        self.assertEqual([x["forecast_source"] for x in third["proposal"]["lines"]], ["owner", "owner"])

    def test_the_number_of_the_system_brings_the_system_back(self):
        first = self.proposed()
        second = self.recalculate(first, x0="30")
        third = self.recalculate(second, x0=first["proposal"]["lines"][0]["system_forecast"])
        self.assertEqual(third["proposal"]["lines"][0]["forecast_source"], "system")

    def test_an_old_revision_is_a_conflict(self):
        first = self.proposed()
        self.recalculate(first, x0="30")
        self.recalculate(first, x0="40", status=409)
        self.post(f"{first['id']}/decide/", {"revision": 1, "action": "accept"}, 409)

    def test_wrong_forecasts_are_refused(self):
        first = self.proposed()
        unknown, negative = (str(uuid4()), "1"), (first["lines"][0]["id"], "-1")
        for forecasts in ([], *([{"line": line, "value": value}] for line, value in (unknown, negative))):
            body = {"revision": 1, "forecasts": forecasts}
            self.assertEqual(list(self.post(f"{first['id']}/recalculate/", body, 400)), ["forecasts"])

    def test_every_revision_is_kept(self):
        first = self.proposed()
        self.recalculate(first, x0="30")
        kept = PurchaseDecision.objects.get().proposals.get(revision=1)
        self.assertEqual(kept.lines, first["proposal"]["lines"])


class DecideTests(DecisionTestCase):
    def decide(self, decision, action, status=200, **more):
        body = {"revision": decision["proposal"]["revision"], "action": action} | more
        return self.post(f"{decision['id']}/decide/", body, status)

    def test_accept(self):
        first = self.proposed()
        self.client.force_authenticate(self.owner)
        got = self.decide(first, "accept")
        self.assertEqual(got["status"], "accepted")
        decision = got["decision"]
        self.assertEqual((decision["action"], decision["reason"]), ("accept", ""))
        self.assertEqual(decision["decided_by"], {"id": str(self.owner.pk), "name": "owner"})
        self.assertEqual(got["created_by"]["name"], "buyer")
        self.assertEqual(decision["total"], first["proposal"]["budget_used"])
        self.assertEqual(
            [(x["line"], x["quantity"], x["total"]) for x in decision["lines"]],
            [(x["line"], x["quantity"], x["total"]) for x in first["proposal"]["lines"]],
        )

    def test_edit(self):
        first = self.proposed()
        got = self.decide(first, "edit", reason=" Little space ", lines=self.quantities(first, "4", "2.50"))
        self.assertEqual((got["status"], got["decision"]["reason"]), ("edited", "Little space"))
        self.assertEqual((got["decision"]["total"], got["decision"]["budget_left"]), ("450.00", "1550.00"))
        self.assertEqual([x["quantity"] for x in got["decision"]["lines"]], ["4.00", "2.50"])

    def test_an_edit_that_changes_nothing_expects_the_same(self):
        """The edited quantities meet the same demand as the proposal, also after a forecast of the owner."""
        first = self.proposed()
        body = {"revision": 1, "forecasts": [{"line": first["lines"][0]["id"], "value": "30"}]}
        second = self.post(f"{first['id']}/recalculate/", body)
        same = [{"line": x["line"], "quantity": x["quantity"]} for x in second["proposal"]["lines"]]
        self.decide(second, "edit", reason="x", lines=same)
        self.assertEqual(PurchaseDecision.objects.get().expected | {"key": "proposal"}, second["scenarios"][0])

    def test_reject(self):
        got = self.decide(self.proposed(), "reject", reason="Waiting for an offer")
        self.assertEqual(got["status"], "rejected")
        self.assertEqual((got["decision"]["total"], got["decision"]["budget_left"]), ("0.00", "2000.00"))
        self.assertEqual(got["decision"]["lines"], [])

    def test_what_is_missing_is_said(self):
        first = self.proposed()
        lines = self.quantities(first, "4", "2")
        for body, field in (
            ({"action": "edit", "lines": lines}, "reason"),
            ({"action": "reject", "reason": "  "}, "reason"),
            ({"action": "edit", "reason": "x"}, "lines"),
            ({"action": "edit", "reason": "x", "lines": lines[:1]}, "lines"),
            ({"action": "edit", "reason": "x", "lines": self.quantities(first, "41", "0")}, "lines"),
            ({"action": "accept", "lines": lines}, "lines"),
            ({"action": "buy"}, "action"),
        ):
            with self.subTest(body):
                self.assertEqual(list(self.post(f"{first['id']}/decide/", {"revision": 1} | body, 400)), [field])
        self.assertEqual(self.get(first["id"] + "/"), first)

    def test_a_decision_is_final(self):
        first = self.proposed()
        done = self.decide(first, "accept")
        self.decide(first, "reject", status=409, reason="x")
        forecasts = [{"line": first["lines"][0]["id"], "value": "1"}]
        self.post(f"{first['id']}/recalculate/", {"revision": 1, "forecasts": forecasts}, 409)
        for method in ("put", "patch", "delete"):
            self.assertEqual(getattr(self.client, method)(f"{URL}{first['id']}/", {}, format="json").status_code, 405)
        self.assertEqual(self.get(first["id"] + "/"), done)

    def test_it_buys_nothing(self):
        before = StockBalance.objects.get(warehouse=self.store, product=self.fan).quantity
        self.decide(self.proposed(), "accept")
        self.assertFalse(PurchaseInvoice.objects.exists())
        self.assertEqual(StockBalance.objects.get(warehouse=self.store, product=self.fan).quantity, before)

    def test_the_database_refuses_a_half_taken_decision(self):
        self.proposed()
        with self.assertRaises(IntegrityError), transaction.atomic():
            PurchaseDecision.objects.update(status="accepted")


class OutcomeTests(DecisionTestCase):
    AFTER = override_settings(ANALYTICS_FIXED_TODAY="2026-12-13")

    def decided(self, action="accept", products=(), length=28, **more):
        first = self.proposed(*products, end_date=str(TODAY + timedelta(days=length - 1)))
        if action == "edit":
            more["lines"] = self.quantities(first, "4", "0")
        self.post(f"{first['id']}/decide/", {"revision": 1, "action": action, "reason": "x"} | more)
        return first

    def test_it_is_not_measured_before_the_period_is_over(self):
        first = self.decided()
        with override_settings(ANALYTICS_FIXED_TODAY="2026-12-12"):
            got = self.get(first["id"] + "/outcome/")
        self.assertEqual((got["state"], got["measure_on"], got["measured_at"]), ("not_due", "2026-12-13", None))
        self.assertEqual(got["basis"], "proposal")
        want = first["scenarios"][0]
        self.assertEqual(got["cash_tied_up"], {"expected": want["cash_tied_up"], "actual": None, "position": None})
        self.assertEqual(got["lines"][0]["stock_left"]["expected"], want["lines"][0]["stock_left"])

    def test_it_compares_with_what_happened(self):
        first = self.decided("edit")
        # 8 fans: all sold on day 5, 4 arrive on day 10, 1 is sold on day 20. The heater keeps its 2.
        self.sell(TODAY + timedelta(days=5), self.fan, 8)
        self.stock("IN", TODAY + timedelta(days=10), self.fan, 4)
        self.sell(TODAY + timedelta(days=20), self.fan, 1)
        self.sell(TODAY + timedelta(days=28), self.fan, 3)  # after the period
        with self.AFTER:
            got = self.get(first["id"] + "/outcome/")
        self.assertEqual((got["state"], got["basis"]), ("measured", "edited"))
        self.assertIsNotNone(got["measured_at"])
        self.assertEqual(got["days_out_of_stock"]["actual"], "5.00")
        self.assertEqual(got["stock_left"]["actual"], "5.00")
        self.assertEqual(got["cash_tied_up"]["actual"], "350.00")  # 3 x 50 + 2 x 100
        self.assertEqual([x["stock_left"]["actual"] for x in got["lines"]], ["3.00", "2.00"])
        for measure in (got["days_out_of_stock"], got["stock_left"], got["cash_tied_up"]):
            low, high = (Decimal(measure["expected"][end]) for end in ("low", "high"))
            actual = Decimal(measure["actual"])
            want = "below" if actual < low else "above" if actual > high else "within"
            self.assertEqual(measure["position"], want)

    def test_far_outside_the_range(self):
        first = self.decided("reject", length=84)  # 8 fans last about 4 weeks
        self.stock("IN", TODAY, self.fan, 500)
        with override_settings(ANALYTICS_FIXED_TODAY="2027-02-07"):
            got = self.get(first["id"] + "/outcome/")
        self.assertEqual(got["basis"], "nothing")
        self.assertEqual((got["stock_left"]["position"], got["days_out_of_stock"]["position"]), ("above", "below"))

    def test_different_units_have_no_total(self):
        self.stock("IN", ago(60), self.cable, 50)
        first = self.decided(products=(self.fan, self.cable))
        with self.AFTER:
            got = self.get(first["id"] + "/outcome/")
        self.assertEqual(got["stock_left"], {"expected": None, "actual": None, "position": None})
        self.assertEqual(got["lines"][1]["stock_left"]["actual"], "50.00")


class AccessTests(DecisionTestCase):
    def test_it_needs_the_right_to_create_a_purchase_invoice(self):
        decision = self.create()
        for name, roles in (("seller", ["SalesManager"]), ("keeper", ["InventoryManager"]), ("nobody", [])):
            self.client.force_authenticate(self.make_user(name, self.riyadh, *roles))
            self.get(status=403)
            self.get(decision["id"] + "/", 403)
            self.post("", self.inputs(), 403)
            self.post(f"{decision['id']}/own-plan/", {"lines": []}, 403)
        self.client.force_authenticate(None)
        self.get(status=401)

    def test_a_decision_of_another_branch_or_company_does_not_exist(self):
        decision = self.create()
        for user in (
            self.make_user("jeddah", self.jeddah, "PurchaseManager"),
            self.make_user("other", self.other_branch, "CompanyAdmin", company=self.other_store.company),
        ):
            self.client.force_authenticate(user)
            self.assertEqual(self.get()["count"], 0)
            self.assertIn("detail", self.get(decision["id"] + "/", 404))
            self.assertIn("detail", self.get(decision["id"] + "/outcome/", 404))
            for step in ("own-plan", "recalculate", "decide"):
                self.assertIn("detail", self.post(f"{decision['id']}/{step}/", {}, 404))
        self.client.force_authenticate(self.owner)
        self.assertEqual(self.get(decision["id"] + "/")["id"], decision["id"])

    def test_an_unknown_decision_has_a_message(self):
        """Without one, the page says that the service is not there."""
        for pk in (uuid4(), "not-an-id"):
            self.assertIn("detail", self.get(f"{pk}/", 404))


class ListTests(DecisionTestCase):
    def test_rows(self):
        waiting = self.create(budget="900.00")
        rejected = self.proposed()
        self.post(f"{rejected['id']}/decide/", {"revision": 1, "action": "reject", "reason": "x"})
        got = self.get()
        self.assertEqual(got["count"], 2)
        self.assertEqual([row["number"] for row in got["results"]], ["PD-00002", "PD-00001"])
        self.assertEqual(
            got["results"][1],
            {
                "id": waiting["id"], "number": "PD-00001", "status": "awaiting_own_plan", "budget": "900.00",
                "warehouse_name": "Riyadh store", "start_date": "2026-11-15", "end_date": "2026-12-12",
                "created_at": waiting["created_at"], "created_by_name": "buyer",
                "decided_at": None, "decided_by_name": None,
            },
        )  # fmt: skip
        self.assertEqual(got["results"][0]["decided_by_name"], "buyer")

        def numbers(query):
            return [row["number"] for row in self.get(query)["results"]]

        self.assertEqual(numbers("?status=open"), ["PD-00001"])
        self.assertEqual(numbers("?status=rejected"), ["PD-00002"])
        self.assertEqual(numbers("?status=accepted"), [])
        self.assertEqual(numbers("?search=00002"), ["PD-00002"])
        self.assertEqual(numbers("?ordering=budget"), ["PD-00001", "PD-00002"])
        self.assertEqual(numbers("?ordering=created_at&page=2&page_size=1"), ["PD-00002"])
        self.get("?ordering=secret", 400)

    def test_queries_do_not_grow_with_the_rows_or_the_lines(self):
        def queries(path):
            with CaptureQueriesContext(connection) as captured:
                self.get(path)
            return len(captured)

        one = self.proposed(self.fan, own=("1",))
        rows, single = queries(""), queries(one["id"] + "/")
        two = self.proposed()
        self.assertEqual(queries(""), rows)
        self.assertEqual(queries(two["id"] + "/"), single)

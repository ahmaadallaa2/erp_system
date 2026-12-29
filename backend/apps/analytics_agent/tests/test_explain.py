from datetime import date

from django.test import SimpleTestCase

from apps.analytics_agent.agent.explain import acceptable, compact, template, ungrounded
from apps.analytics_agent.agent.language import asks_about_future, asks_for_profit, detect_language, mentions_time, names_place
from apps.analytics_agent.contracts.facts import Facts
from apps.analytics_agent.texts import period
from apps.analytics_agent.viz.planner import build_viz, combine, derive

PERIOD = (date(2026, 10, 1), date(2026, 10, 31))
PARAMS = {"metric": "revenue", "group_by": "none"}
SCOPE = {"company": "Test", "branch": None}


def scalar(total="1240550.40", before="1000000.00"):
    previous = {"total": before, "label": "month"} if before else None
    return Facts(shape="scalar", values={"total": total}, period=PERIOD, row_count=1, document_count=12, previous=previous)


def ranked(names=("Split AC 18000 BTU", "Fan"), row_count=2):
    rows = [{"key": str(i), "label": n, "value": f"{(9 - i) * 100}.00"} for i, n in enumerate(names)]
    return Facts(shape="ranked", values={"total": "2000.00"}, rows=rows, period=PERIOD, row_count=row_count, document_count=5)


def given(facts, language="en", params=PARAMS):
    return [compact("sales_summary", params, facts, derive(facts), "SAR", SCOPE, language)]


class GroundingTests(SimpleTestCase):
    def test_numbers_of_the_facts_in_any_form(self):
        facts = given(scalar())
        for text in (
            "Sales were 1,240,550.40 SAR, up 24.1%.",
            "Sales were 1.24 million SAR.",
            "Sales were about 1,240.6 thousand.",
            "بلغت المبيعات ١٬٢٤٠٬٥٥٠٫٤٠ ريال بزيادة ٢٤٫١٪",
            "بلغت المبيعات 1.24 مليون ريال",
            "In October 2026 sales were 1240550.40.",
            "In 2026-10 sales were 1240550.40.",
        ):
            with self.subTest(text):
                self.assertEqual(ungrounded(text, facts), [])

    def test_numbers_that_are_in_no_fact(self):
        facts = given(scalar())
        for text, bad in {
            "Sales were 1,250,000 SAR.": ["1,250,000"],
            "Sales were 1.25 million SAR.": ["1.25"],
            "Sales rose 5%.": ["5"],
            "بلغت المبيعات ١٬٢٠٠٬٠٠٠ ريال": ["1,200,000"],
            "Sales in 2019 were 1240550.40": ["2019"],
        }.items():
            with self.subTest(text):
                self.assertEqual(ungrounded(text, facts), bad)

    def test_a_number_in_a_name_is_not_a_figure(self):
        facts = given(ranked(), params=PARAMS | {"group_by": "product"})
        self.assertEqual(ungrounded("The top 2 are Split AC 18000 BTU (900.00) and Fan (800.00).", facts), [])
        self.assertEqual(ungrounded("It sold 18000 units.", facts), ["18000"])

    def test_direction_and_language(self):
        fell = given(scalar("500.00", "1000.00"))
        self.assertTrue(acceptable("Sales were 500.00 SAR, down 50.0%.", fell, "en")[0])
        self.assertFalse(acceptable("Sales increased by 50.0% to 500.00 SAR.", fell, "en")[0])
        self.assertFalse(acceptable("زادت المبيعات 50.0% إلى 500.00", fell, "ar")[0])
        self.assertFalse(acceptable("Sales were 500.00 SAR.", fell, "ar")[0])
        self.assertFalse(acceptable("", fell, "en")[0])


class DerivedTests(SimpleTestCase):
    def test_change_and_share(self):
        self.assertEqual(derive(scalar())["change"]["pct"], "24.1")
        self.assertEqual(derive(scalar("0.00", "10.00"))["change"]["pct"], "-100.0")
        self.assertNotIn("change", derive(scalar(before="0.00")))
        self.assertNotIn("change", derive(scalar(before=None)))
        self.assertEqual(derive(ranked(row_count=9)), {"share_of_first_pct": "45.0", "share_of_shown_pct": "85.0"})

    def test_a_loss_that_shrinks_is_a_rise(self):
        self.assertEqual(derive(scalar("-50.00", "-100.00"))["change"]["pct"], "50.0")

    def test_templates_pass_their_own_check(self):
        for facts, params in ((scalar(), PARAMS), (scalar("500.00", "1000.00"), PARAMS), (ranked(), PARAMS | {"group_by": "product"})):
            for language in ("ar", "en"):
                text = template("sales_summary", params, facts, derive(facts), "SAR", language)
                with self.subTest(text):
                    self.assertTrue(acceptable(text, given(facts, language, params), language)[0])


class VizTests(SimpleTestCase):
    def series(self, months):
        rows = [{"key": f"2026-{m:02d}", "label": f"2026-{m:02d}", "value": f"{m}.00"} for m in range(1, months + 1)]
        return Facts(shape="series", values={"total": "78.00"}, rows=rows, period=PERIOD, row_count=len(rows), document_count=1)

    def mark(self, facts, group_by="none"):
        return build_viz("sales_summary", {"metric": "revenue", "group_by": group_by}, facts, "SAR", "ar")["mark"]

    def test_the_facts_choose_the_chart(self):
        self.assertEqual(self.mark(scalar()), "kpi")
        self.assertEqual(self.mark(self.series(4), "month"), "line")
        self.assertEqual(self.mark(self.series(3), "month"), "bar")
        self.assertEqual(self.mark(self.series(1), "month"), "table")
        self.assertEqual(self.mark(ranked(), "product"), "bar")
        self.assertEqual(self.mark(ranked(names=("Fan",), row_count=1), "product"), "table")

    def test_every_answer_has_a_table(self):
        for facts in (scalar(), self.series(4), ranked()):
            table = build_viz("sales_summary", PARAMS, facts, "SAR", "en")["table"]
            self.assertTrue(table["columns"] and table["rows"])
            self.assertEqual({c["field"] for c in table["columns"]}, set(table["rows"][0]))

    def test_figures_of_several_calls_stand_side_by_side(self):
        specs = [build_viz("sales_summary", PARAMS, scalar(), "SAR", "en", i) for i in (1, 2)]
        self.assertEqual((combine(specs, "en")["mark"], len(combine(specs, "en")["kpis"])), ("kpi", 2))
        mixed = combine([specs[0], build_viz("sales_summary", PARAMS | {"group_by": "product"}, ranked(), "SAR", "en", 2)], "en")
        self.assertEqual((mixed["mark"], mixed["source"]["tool_call_seq"], len(mixed["kpis"])), ("bar", 2, 2))


class PeriodTextTests(SimpleTestCase):
    def test_periods_as_people_say_them(self):
        for start, end, arabic, english in (
            ("2026-10-01", "2026-10-31", "في أكتوبر 2026", "in October 2026"),
            ("2028-02-01", "2028-02-29", "في فبراير 2028", "in February 2028"),
            ("2025-01-01", "2025-12-31", "في 2025", "in 2025"),
            ("2026-11-14", "2026-11-14", "يوم 14 نوفمبر 2026", "on 14 November 2026"),
            ("2026-01-01", "2026-11-15", "من 1 يناير إلى 15 نوفمبر 2026", "from 1 January to 15 November 2026"),
            ("2025-12-01", "2026-01-31", "من 1 ديسمبر 2025 إلى 31 يناير 2026", "from 1 December 2025 to 31 January 2026"),
            (None, "2026-11-15", "حتى 15 نوفمبر 2026", "up to 15 November 2026"),
        ):
            days = (start and date.fromisoformat(start), date.fromisoformat(end))
            self.assertEqual((period(*days, "ar"), period(*days, "en")), (arabic, english))


class LanguageTests(SimpleTestCase):
    def test_language(self):
        self.assertEqual(detect_language("مبيعات Split AC 18000 BTU كام؟"), "ar")
        self.assertEqual(detect_language("Sales of مؤسسة النور this month by branch"), "en")
        self.assertEqual(detect_language("2026?"), "en")

    def test_time_words(self):
        for text in ("بعنا بكام امبارح", "sales in March", "from 2026-01-01", "مبيعات السنة دي", "sales in the last 30 days"):
            self.assertTrue(mentions_time(text), text)
        for text in ("المبيعات كانت كام؟", "Which products sell the most?", "ما صافي الربح؟"):
            self.assertFalse(mentions_time(text), text)

    def test_guards(self):
        self.assertTrue(asks_for_profit("هامش ربح كل منتج"))
        self.assertTrue(asks_about_future("Will our sales grow?"))
        self.assertFalse(asks_about_future("مبيعات الشهر اللي فات"))

    def test_profit_in_its_other_forms(self):
        for text in ("أرباح كل منتج السنة دي", "إيه أكتر منتج بنكسب منه؟", "مكاسبنا من كل عميل", "بيكسبنا كام المنتج ده؟"):
            self.assertTrue(asks_for_profit(text), text)
        # A given name and a word that only looks like it.
        for text in ("مبيعات العميل رابح الشهر اللي فات", "مبيعات الربع الأول", "أربع منتجات الأكثر مبيعا"):
            self.assertFalse(asks_for_profit(text), text)

    def test_branch_names_in_both_scripts(self):
        self.assertTrue(names_place("مبيعات فرع جدة كام", "Jeddah"))
        self.assertTrue(names_place("مبيعات بجدة", "Jeddah"))
        self.assertTrue(names_place("sales in Jeddah?", "فرع جدة"))
        self.assertTrue(names_place("sales of Riyadh", "Riyadh HQ"))
        self.assertFalse(names_place("مبيعات جديدة", "Jeddah"))

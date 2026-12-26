from unittest import mock
from uuid import uuid4

from django.core.cache import cache

from apps.analytics_agent.models import AgentTurn
from apps.analytics_agent.tests.base import AgentTestCase, FakeModel, plan, sales

URL = "/api/analytics/ask/"
QUESTION = "مبيعات الشهر اللي فات"


class AskApiTests(AgentTestCase):
    def setUp(self):
        cache.clear()  # the counts of the throttle

    def post(self, *plans, user=None, **data):
        self.client.force_authenticate(user or self.owner)
        with mock.patch("apps.analytics_agent.agent.orchestrator.OllamaClient", return_value=FakeModel(*plans)):
            return self.client.post(URL, {"question": QUESTION} | data, format="json")

    def test_the_agreed_reply(self):
        data = self.post(plan(sales(group_by="customer", top_n=5), intent="comparison")).json()
        self.assertEqual(
            set(data),
            {
                "turn_id", "conversation_id", "question", "outcome", "language", "answer", "explanation_source", "viz", "clarification", "candidates",
                "reason_code", "document_count", "provenance", "timings_ms",
            },
        )  # fmt: skip
        self.assertEqual((data["outcome"], data["language"], data["document_count"], data["viz"]["mark"]), ("answered", "ar", 3, "bar"))
        self.assertEqual(data["provenance"]["period"], {"start_date": "2026-10-01", "end_date": "2026-10-31"})
        self.assertEqual(data["provenance"]["scope"], {"company": "Wethaq Test", "branch": None})
        self.assertEqual(data["provenance"]["tools"][0]["params"]["group_by"], "customer")
        self.assertEqual(data["provenance"]["data_as_of"], "2026-11-15T20:59:59Z")
        self.assertEqual(data["viz"]["table"]["rows"][0], {"label": "مؤسسة النور", "value": "1000.00"})

    def test_who_may_ask(self):
        self.assertEqual(self.client.post(URL, {"question": QUESTION}).status_code, 401)
        no_role = self.make_user("norole", self.riyadh, "SalesUser")
        self.assertEqual(self.post(user=no_role).status_code, 403)
        self.assertEqual(AgentTurn.objects.count(), 0)

    def test_the_question_has_a_size(self):
        for question in ("", "   ", "x" * 1001):
            self.assertEqual(self.post(question=question).status_code, 400)

    def test_scope_in_the_request_changes_nothing(self):
        response = self.post(plan(sales()), user=self.seller, company=str(self.other_company.pk), branch=str(self.jeddah.pk))
        self.assertEqual(response.json()["viz"]["kpis"][0]["value"], "1200.00")
        self.assertEqual(response.json()["provenance"]["scope"]["branch"], "Riyadh HQ")

    def test_a_conversation_belongs_to_one_user(self):
        mine = self.post(plan(sales())).json()["conversation_id"]
        self.assertEqual(self.post(plan(sales()), conversation_id=mine).json()["conversation_id"], mine)
        for conversation, user in ((mine, self.seller), (str(uuid4()), self.owner)):
            response = self.post(user=user, conversation_id=conversation)
            self.assertEqual((response.status_code, list(response.json())), (400, ["conversation_id"]))
        self.assertEqual(self.client.get(f"/api/analytics/conversations/{mine}/").status_code, 200)
        self.client.force_authenticate(self.seller)
        self.assertEqual(self.client.get(f"/api/analytics/conversations/{mine}/").status_code, 404)

    def test_only_an_offered_candidate_can_be_chosen(self):
        first = self.post(plan(sales(customer_id={"name": "النور"}))).json()
        self.assertEqual((first["outcome"], len(first["candidates"])), ("clarification", 2))
        for candidate in (self.gulf.pk, self.other_customer.pk):
            response = self.post(conversation_id=first["conversation_id"], candidate_id=str(candidate))
            self.assertEqual((response.status_code, list(response.json())), (400, ["candidate_id"]))
        self.assertEqual(self.post(candidate_id=str(self.noor.pk)).status_code, 400)
        done = self.post(conversation_id=first["conversation_id"], candidate_id=str(self.noor.pk)).json()
        self.assertEqual(done["viz"]["kpis"][0]["value"], "1000.00")

    def test_a_stored_conversation_shows_what_was_answered(self):
        reply = self.post(plan(sales())).json()
        stored = self.client.get(f"/api/analytics/conversations/{reply['conversation_id']}/").json()
        self.assertEqual(stored["turns"], [reply])
        listed = self.client.get("/api/analytics/conversations/").json()["results"]
        self.assertEqual([(c["title"], c["turn_count"]) for c in listed], [(QUESTION, 1)])

    def test_too_many_questions(self):
        with mock.patch("apps.analytics_agent.api.views.AskThrottle.get_rate", return_value="2/minute"):
            codes = [self.post(plan(sales())).status_code for _ in range(3)]
        self.assertEqual(codes, [200, 200, 429])


class TraceApiTests(AgentTestCase):
    def test_traces_are_for_the_ai_admin_of_the_company(self):
        turn = self.ask(QUESTION, plan(sales()))
        admin = self.make_user("aiadmin", self.riyadh, "AIAdmin")
        other = self.make_user("other", self.other_branch, "AIAdmin", company=self.other_company)
        for user, listed, detail in ((admin, 200, 200), (self.seller, 403, 403), (other, 200, 404)):
            self.client.force_authenticate(user)
            self.assertEqual(self.client.get("/api/analytics/traces/").status_code, listed)
            self.assertEqual(self.client.get(f"/api/analytics/traces/{turn.pk}/").status_code, detail)
        self.assertEqual(self.client.get("/api/analytics/traces/").json()["count"], 0)

    def test_filters(self):
        self.ask(QUESTION, plan(sales()))
        self.ask(QUESTION, plan(action="refuse", reason_code="write_request"))
        self.client.force_authenticate(self.make_user("aiadmin", self.riyadh, "AIAdmin"))
        self.assertEqual(self.client.get("/api/analytics/traces/?outcome=refused").json()["count"], 1)
        for bad in ("user=nobody", "start_date=yesterday"):
            self.assertEqual(self.client.get(f"/api/analytics/traces/?{bad}").status_code, 400, bad)

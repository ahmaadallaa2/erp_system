from datetime import date
from zoneinfo import ZoneInfo

from django.db.models import F
from django.test import TestCase

from apps.accounting.models.journal import Journal
from apps.core.models.audit import AuditLog
from apps.core.models.company import Branch, Company
from apps.core.models.fisical_year import FiscalYear
from apps.inventory.models import Product, Warehouse
from apps.partners.models import Partner
from apps.users.models import User
from apps.users.roles import has_company_wide_access, has_role, user_role_names
from evaluation.synthetic.clock import simulated_clock
from evaluation.synthetic.config import build_run_config
from evaluation.synthetic.masterdata.catalog import build_catalog
from evaluation.synthetic.masterdata.writer import write_master_data
from evaluation.synthetic.rng import RandomStreams

RIYADH = ZoneInfo("Asia/Riyadh")


class MasterDataWriterTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        config = build_run_config(seed=7, profile_name="ci", dataset_id="test-writer")
        cls.md = build_catalog(config, RandomStreams(7))
        with simulated_clock(config.profile.preopen_start):
            cls.record = write_master_data(cls.md, users_password="a-long-test-password")
        cls.a = cls.record.companies["A"]
        cls.b = cls.record.companies["B"]

    def test_row_counts(self):
        self.assertEqual(Company.objects.count(), 2)
        self.assertEqual(Branch.objects.count(), 5)
        self.assertEqual(Warehouse.objects.count(), 7)
        self.assertEqual(User.objects.count(), 26)
        self.assertEqual(Product.objects.count(), len(self.md.products))
        self.assertEqual(Partner.objects.count(), len(self.md.partners))

    def test_codes_follow_creation_order(self):
        self.assertEqual(list(Branch.objects.filter(company=self.a).order_by("code").values_list("code", "name")),
                         [("BR-001", "Riyadh HQ"), ("BR-002", "Jeddah"), ("BR-003", "Dammam")])
        first_a = self.md.of("products", "A")[0]
        self.assertEqual(self.record.products[first_a.key].sku, "PROD-000001")
        self.assertEqual(self.record.partners["A:cust:0001"].code, "CUST-00001")
        self.assertEqual(self.record.partners["A:sup:0001"].code, "SUP-00001")
        both = next(p for p in self.md.partners if p.partner_type == "both")
        self.assertEqual(self.record.partners[both.key].code, "PRT-00001")
        # Codes restart per company: the same SKU exists in both (SC-04).
        self.assertTrue(Product.objects.filter(company=self.b, sku="PROD-000001").exists())

    def test_user_roles_and_scope(self):
        def user(email):
            return User.objects.get(email=email)

        admin = user("admin@mizan.wethaq.test")
        self.assertEqual(user_role_names(admin), {"CompanyAdmin", "AIAdmin"})
        self.assertTrue(has_company_wide_access(user("owner@mizan.wethaq.test")))
        self.assertFalse(has_company_wide_access(user("acct.jed@mizan.wethaq.test")))
        self.assertFalse(has_role(user("noai.ruh@mizan.wethaq.test"), "AIUser"))
        self.assertIsNone(user("nobranch@mizan.wethaq.test").branch)
        self.assertFalse(user("inactive@mizan.wethaq.test").is_active)
        self.assertTrue(admin.check_password("a-long-test-password"))
        self.assertEqual(user("bm.bur@ofoq.wethaq.test").branch.company, self.b)

    def test_no_row_points_to_the_other_company(self):
        self.assertFalse(Warehouse.objects.exclude(branch__company=F("company")).exists())
        self.assertFalse(Product.objects.exclude(category__company=F("company")).exists())
        self.assertFalse(User.objects.exclude(branch__isnull=True).exclude(branch__company=F("company")).exists())

    def test_accounting_setup(self):
        for company in (self.a, self.b):
            self.assertTrue(Journal.objects.filter(company=company, code="GEN", type="general").exists())
            self.assertEqual(list(FiscalYear.objects.filter(company=company, is_active=True).values_list("name", flat=True)), ["FY2024"])
        self.assertEqual(len(self.record.accounts), 18)

    def test_everything_is_dated_on_the_preopening_day(self):
        self.assertEqual({c.created_at.astimezone(RIYADH).date() for c in Company.objects.all()}, {date(2023, 11, 26)})
        self.assertEqual({a.timestamp.astimezone(RIYADH).date() for a in AuditLog.objects.all()}, {date(2023, 11, 26)})

    def test_inactive_entities_start_active(self):
        # They have history; the executor deactivates them on their date (PR-4).
        inactive = [p for p in self.md.products if "inactive" in p.tags]
        self.assertTrue(all(self.record.products[p.key].is_active for p in inactive))

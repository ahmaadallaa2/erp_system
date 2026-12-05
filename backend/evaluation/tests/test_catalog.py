from collections import Counter
from datetime import date

from django.test import SimpleTestCase

from evaluation.synthetic.config import build_run_config
from evaluation.synthetic.masterdata.catalog import (
    DAMMAM_OPENS,
    TARGETS,
    CatalogError,
    build_catalog,
    validate,
)
from evaluation.synthetic.rng import RandomStreams
from evaluation.synthetic.text import normalize_name


def catalog(profile="full", seed=20261115):
    config = build_run_config(seed=seed, profile_name=profile, dataset_id="test-catalog")
    return build_catalog(config, RandomStreams(seed))


class CatalogTests(SimpleTestCase):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.full = catalog("full")
        cls.ci = catalog("ci")

    def test_counts_match_the_spec_in_every_profile(self):
        for md in (self.full, self.ci):
            for company, target in TARGETS.items():
                types = Counter(p.partner_type for p in md.of("partners", company))
                kinds = Counter(p.product_type for p in md.of("products", company))
                self.assertEqual(types["customer"], target["customers"])
                self.assertEqual(types["supplier"], target["suppliers"])
                self.assertEqual(types["both"], target["both"])
                self.assertEqual(kinds["storable"], target["storable"])
                self.assertEqual(kinds["consumable"], target["consumable"])
                self.assertEqual(kinds["service"], target["service"])
            self.assertEqual([len(md.of("branches", c)) for c in "AB"], [3, 2])
            self.assertEqual([len(md.of("warehouses", c)) for c in "AB"], [5, 2])
            self.assertEqual([len(md.of("users", c)) for c in "AB"], [17, 9])

    def test_same_seed_same_catalog_other_seed_other_names(self):
        again = catalog("full")
        self.assertEqual(again.products, self.full.products)
        self.assertEqual(again.partners, self.full.partners)
        self.assertEqual(again.users, self.full.users)
        other = catalog("full", seed=1)
        self.assertNotEqual([p.name for p in other.partners], [p.name for p in self.full.partners])

    def test_planted_clusters_hold(self):
        # build_catalog validates; this makes the guarantee explicit.
        validate(self.full)
        self.assertEqual(len(self.full.cluster_checks), 15)

    def test_validation_catches_an_accidental_collision(self):
        md = catalog("ci")
        intruder = next(p for p in md.partners if p.company == "A" and not p.tags)
        md.partners[md.partners.index(intruder)] = type(intruder)(**{**intruder.__dict__, "name": "Al Noor Contracting"})
        with self.assertRaises(CatalogError):
            validate(md)

    def test_names_are_unique_after_normalization(self):
        for company in "AB":
            for entity_type in ("customer", "supplier", "product", "warehouse"):
                names = [normalize_name(n) for n in self.full.names(company, entity_type)]
                self.assertEqual(len(names), len(set(names)), f"{company} {entity_type}")

    def test_only_planned_names_are_shared_between_companies(self):
        names = {c: {p.name for p in self.full.of("partners", c) if "cash_customer" not in p.tags} for c in "AB"}
        self.assertEqual(names["A"] & names["B"], {"Al Noor Trading"})

    def test_customers_start_inside_the_window_and_after_their_branch_opens(self):
        for md in (self.full, self.ci):
            for p in md.partners:
                if p.partner_type == "supplier":
                    continue
                self.assertGreaterEqual(p.starts_on, md.config.profile.sales_start, p.key)
                if p.home_branch == "A:br:dmm":
                    self.assertGreaterEqual(p.starts_on, DAMMAM_OPENS, p.key)
                if p.churns_on:
                    self.assertLessEqual(p.churns_on, md.config.fixed_today, p.key)

    def test_special_case_entities_exist(self):
        tags = Counter(t for p in self.full.partners + self.full.products for t in p.tags)
        for tag in ("sc-01", "sc-02", "sc-03", "sc-04", "sc-05", "sc-09", "sc-11", "sc-12", "sc-14", "sc-15", "dead_stock", "inactive"):
            self.assertIn(tag, tags, tag)
        lost = [p for p in self.full.partners if "sc-15" in p.tags]
        self.assertEqual([(p.company, p.popularity, p.churns_on) for p in lost], [("B", 1, date(2025, 7, 1))])

    def test_sc15_is_skipped_when_the_window_ends_before_it(self):
        self.assertFalse([p for p in self.ci.partners if "sc-15" in p.tags])

    def test_customer_mix_follows_the_language_share(self):
        def arabic(name):
            return any("؀" <= ch <= "ۿ" for ch in name)

        generic = [p for p in self.full.of("partners", "A") if p.partner_type == "customer" and not {"cash_customer", "sc-01", "sc-02", "sc-03"} & set(p.tags)]
        share = sum(arabic(p.name) for p in generic) / len(generic)
        self.assertAlmostEqual(share, 0.60, delta=0.01)

    def test_prices(self):
        for p in self.full.products:
            if p.product_type == "service":
                self.assertEqual(p.cost_price, 0)
                self.assertGreater(p.sale_price, 0)
            else:
                self.assertGreater(p.sale_price, p.cost_price, p.name)
            self.assertEqual((p.sale_price * 100) % 5, 0, p.name)  # multiples of 0.05

    def test_users_follow_the_role_matrix(self):
        emails = {u.email for u in self.full.users}
        for local in ("admin", "owner", "acct.jed", "noai.ruh", "nobranch", "inactive"):
            self.assertIn(f"{local}@mizan.wethaq.test", emails)
        noai = next(u for u in self.full.users if u.email == "noai.ruh@mizan.wethaq.test")
        self.assertNotIn("AIUser", noai.roles)
        self.assertEqual(noai.user_type, "employee")  # company_admin would imply every role (F-15)

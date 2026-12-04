from datetime import date

from django.test import SimpleTestCase

from evaluation.synthetic.config import (
    DATASETS_DIR,
    PROFILES,
    ConfigError,
    build_run_config,
)


class ProfileTests(SimpleTestCase):
    def test_full_profile_matches_the_spec_window(self):
        full = PROFILES["full"]
        self.assertEqual(full.preopen_start, date(2023, 11, 26))
        self.assertEqual(full.sales_start, date(2023, 12, 1))
        self.assertEqual(full.fixed_today, date(2026, 11, 15))

    def test_every_profile_has_an_ordered_window(self):
        for profile in PROFILES.values():
            self.assertLess(profile.preopen_start, profile.sales_start, profile.name)
            self.assertLessEqual(profile.sales_start, profile.fixed_today, profile.name)


class BuildRunConfigTests(SimpleTestCase):
    def build(self, **overrides):
        args = {"seed": 1, "profile_name": "ci", "dataset_id": "wethaq-syn-test"}
        args.update(overrides)
        return build_run_config(**args)

    def test_defaults_to_the_profile_end(self):
        config = self.build()
        self.assertEqual(config.fixed_today, PROFILES["ci"].fixed_today)
        self.assertEqual(config.output_dir, DATASETS_DIR / "wethaq-syn-test")

    def test_rejects_unknown_profile(self):
        with self.assertRaises(ConfigError):
            self.build(profile_name="huge")

    def test_rejects_bad_seeds(self):
        for seed in (-1, "1", 1.5, True):
            with self.subTest(seed=seed), self.assertRaises(ConfigError):
                self.build(seed=seed)

    def test_rejects_dataset_ids_that_could_escape_the_datasets_folder(self):
        for dataset_id in ("../x", "a/b", "Upper", "", "-start", "x"):
            with self.subTest(dataset_id=dataset_id), self.assertRaises(ConfigError):
                self.build(dataset_id=dataset_id)

    def test_fixed_today_must_be_inside_the_profile_window(self):
        with self.assertRaises(ConfigError):
            self.build(fixed_today=date(2023, 11, 30))
        with self.assertRaises(ConfigError):
            self.build(fixed_today=date(2024, 2, 1))
        self.assertEqual(self.build(fixed_today=date(2024, 1, 15)).fixed_today, date(2024, 1, 15))

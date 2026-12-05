from django.test import SimpleTestCase

from evaluation.synthetic.text import match_names, normalize_name


class NormalizeNameTests(SimpleTestCase):
    def test_arabic_letter_variants(self):
        self.assertEqual(normalize_name("شركة إتقان"), normalize_name("شركه اتقان"))
        self.assertEqual(normalize_name("مؤسسة الأمل"), normalize_name("مؤسسه الامل"))
        self.assertEqual(normalize_name("آفاق"), normalize_name("افاق"))
        self.assertEqual(normalize_name("مستشفى"), normalize_name("مستشفي"))

    def test_diacritics_tatweel_and_spaces(self):
        self.assertEqual(normalize_name("  مُؤسَّسة   الـأمل "), "مؤسسه الامل")

    def test_digits_and_case(self):
        self.assertEqual(normalize_name("Split AC ١٨٠٠٠ BTU"), "split ac 18000 btu")
        self.assertEqual(normalize_name("Ream ۸۰"), "ream 80")


class MatchNamesTests(SimpleTestCase):
    NAMES = ["Al Noor Trading", "Al Noor Trading & Contracting", "Gulf Cooling Systems"]

    def test_exact_name_wins_over_substrings(self):
        self.assertEqual(match_names(self.NAMES, "al noor trading"), (2, ["Al Noor Trading"]))

    def test_substring_tier(self):
        self.assertEqual(match_names(self.NAMES, "Noor"), (3, self.NAMES[:2]))

    def test_no_match(self):
        self.assertEqual(match_names(self.NAMES, "Jazeera"), (None, []))
        self.assertEqual(match_names(self.NAMES, "   "), (None, []))

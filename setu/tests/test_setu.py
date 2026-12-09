"""Unit tests for the parts of Setu that do not need the neural model.

Run:  python -m unittest discover -s tests -v
"""

import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from setu import segment
from setu.guards import Guard
from setu.langs import resolve, script_of
from setu.metrics import corpus_chrf, corpus_chrfpp, sentence_chrf
from setu.quality import check


class TestLangs(unittest.TestCase):
    def test_resolve_forms(self):
        self.assertEqual(resolve("hi"), "hin_Deva")
        self.assertEqual(resolve("Hindi"), "hin_Deva")
        self.assertEqual(resolve("hin_Deva"), "hin_Deva")
        self.assertEqual(resolve("ta"), "tam_Taml")
        self.assertEqual(resolve("Oriya"), "ory_Orya")

    def test_script_of(self):
        self.assertEqual(script_of("hin_Deva"), "Deva")
        self.assertEqual(script_of("urd_Arab"), "Arab")

    def test_unknown(self):
        with self.assertRaises(ValueError):
            resolve("klingon")


class TestSegment(unittest.TestCase):
    def test_danda(self):
        self.assertEqual(
            segment.split("योजना लागू होगी। निधि बढ़ेगी॥"),
            ["योजना लागू होगी।", "निधि बढ़ेगी॥"],
        )

    def test_abbreviation_is_not_a_break(self):
        parts = segment.split("Dr. Mehta said the report is ready.")
        self.assertEqual(len(parts), 1)

    def test_decimal_is_not_a_break(self):
        parts = segment.split("Prices rose 7.2 per cent this year.")
        self.assertEqual(len(parts), 1)

    def test_two_sentences(self):
        parts = segment.split("The first point stands. The second point is new.")
        self.assertEqual(len(parts), 2)

    def test_closing_quote_stays(self):
        parts = segment.split('He said, "Learning gives creativity." Then he left.')
        self.assertEqual(len(parts), 2)
        self.assertTrue(parts[0].endswith('"'))


class TestGuards(unittest.TestCase):
    def setUp(self):
        self.g = Guard(glossary={"Finance Ministry": "वित्त मंत्रालय"})

    def test_number_is_masked_once(self):
        m = self.g.mask("It covers 12 districts and 1.4 lakh homes.")
        self.assertNotIn("12 districts", m.text)
        self.assertEqual(len([k for k in m.tokens if m.tokens[k] == "12"]), 1)

    def test_token_digits_are_not_remasked(self):
        m = self.g.mask("The price is ₹1,20,000 crore for 2026-27.")
        # every token value must be an original span, never a fragment of a token
        for value in m.tokens.values():
            self.assertFalse(value.startswith("<ID"), value)

    def test_glossary_maps_to_target_term(self):
        m = self.g.mask("The Finance Ministry said so.")
        self.assertIn("वित्त मंत्रालय", m.tokens.values())

    def test_restore_exact(self):
        m = self.g.mask("Contact support@example.in before 31/12/2026.")
        translated = "संपर्क करें <ID901> <ID902> से पहले।"
        text, missing = m.restore(translated)
        self.assertEqual(missing, [])
        self.assertIn("support@example.in", text)
        self.assertIn("31/12/2026", text)

    def test_restore_transliterated_token(self):
        m = self.g.mask("Contact support@example.in now.")
        text, missing = m.restore("संपर्क करें <आईडी901> अब।")
        self.assertEqual(missing, [])
        self.assertIn("support@example.in", text)

    def test_value_reproduced_by_model_counts_as_kept(self):
        m = self.g.mask("It covers 12 districts.")
        text, missing = m.restore("इसमें 12 जिले हैं।")
        self.assertEqual(missing, [])


class TestQuality(unittest.TestCase):
    def test_number_lost(self):
        rep = check("The scheme covers 12 districts.", "योजना जिलों को कवर करती है।", "hin_Deva")
        self.assertIn("number_lost", rep.issues)

    def test_clean_segment(self):
        rep = check("The scheme covers 12 districts.", "योजना 12 जिलों को कवर करती है।", "hin_Deva")
        self.assertTrue(rep.ok, rep.issues)

    def test_wrong_script(self):
        rep = check("This is a test sentence.", "This is a test sentence.", "hin_Deva")
        self.assertIn("wrong_script", rep.issues)

    def test_placeholder_leak(self):
        rep = check("Pay 5000 rupees.", "5000 रुपये <ID901> दें।", "hin_Deva")
        self.assertIn("placeholder_leaked", rep.issues)

    def test_repetition(self):
        target = "यह रिपोर्ट ठीक है " * 4
        rep = check("The report is fine and complete.", target, "hin_Deva")
        self.assertIn("repetition", rep.issues)


class TestMetrics(unittest.TestCase):
    def test_identity_is_full_marks(self):
        text = "बैठक कल सुबह 11 बजे होगी।"
        self.assertAlmostEqual(sentence_chrf(text, text), 100.0, places=3)
        self.assertAlmostEqual(corpus_chrf([text], [text]), 100.0, places=3)

    def test_worse_is_lower(self):
        ref = "बैठक कल सुबह 11 बजे होगी।"
        good = sentence_chrf("बैठक कल सुबह 11 बजे होगी।", ref)
        bad = sentence_chrf("मौसम अच्छा है।", ref)
        self.assertGreater(good, bad)


if __name__ == "__main__":
    unittest.main()

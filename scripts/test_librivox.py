import unittest
from unittest.mock import patch
import librivox as lv


class CatalogTests(unittest.TestCase):
    def test_search_metadata(self):
        sections = [{"readers": [{"display_name": n}]} for n in ("Zoe", "Ana", "Zoe")]
        book = dict(id=42, title="Example", sections=sections, genres=[dict(name="Poetry")],
                    coverart_thumbnail="https://archive.org/example.jpg")
        self.assertEqual(lv.compact(book)[5:], ["Poetry", "Ana, Zoe", book["coverart_thumbnail"]])

    def test_merge_and_reconcile(self):
        old = dict(books=[[i, "old", "", "", 3] for i in range(1, 21)], last_full=1)
        batch = [dict(id=i, title="new", totaltimesecs=42) for i in range(2, 22)]
        batch.append(dict(id=22, title="in progress"))
        daily = lv.build(old, batch, 2, False, 1)
        self.assertEqual(len(daily["books"]), 21)
        self.assertEqual(daily["last_full"], 1)
        rebuilt = lv.build(old, batch, 2, True, 1)
        self.assertEqual(rebuilt["last_full"], 2)
        self.assertEqual([b[0] for b in rebuilt["books"]], list(range(21, 1, -1)))
        self.assertEqual(rebuilt["books"][-1][1], "new")
        with self.assertRaises(ValueError):
            lv.build(old, batch[:5], 2, True, 1)
        with self.assertRaises(ValueError):
            lv.build(old, batch + batch, 2, True, 1)

    def test_failed_fetch_preserves_snapshot(self):
        before = lv.OUTPUT.read_bytes()
        with patch.object(lv, "fetch", side_effect=TimeoutError), self.assertRaises(TimeoutError):
            lv.update(True)
        self.assertEqual(before, lv.OUTPUT.read_bytes())

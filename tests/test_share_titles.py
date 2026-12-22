# -*- coding: utf-8 -*-
"""공유 링크 열쇠와 제목 목록 — 지어낸 주제로, 어디서든 돈다."""
import unittest

from scripts import build_firestore_payload as bp


class ShareTitlesTest(unittest.TestCase):
    def test_only_key_id_and_title_leave(self):
        threads = [{"id": "t-1", "title": "가", "summary": "비밀", "report": "본문"}]
        self.assertEqual(bp.share_titles(threads, "s"),
                         [{"k": bp.share_key("s", "t-1"), "id": "t-1", "title": "가"}])
        self.assertEqual(threads[0]["share_key"], bp.share_key("s", "t-1"))

    def test_merged_ids_show_the_kept_title(self):
        got = bp.share_titles([{"id": "t-1", "title": "합침", "was": ["t-2"]}], "s")
        self.assertEqual([(x["id"], x["title"]) for x in got], [("t-1", "합침"), ("t-2", "합침")])
        self.assertNotEqual(got[0]["k"], got[1]["k"])

    def test_key_is_stable_and_depends_on_the_secret(self):
        self.assertEqual(bp.share_key("s", "t-1"), bp.share_key("s", "t-1"))
        self.assertNotEqual(bp.share_key("s", "t-1"), bp.share_key("x", "t-1"))
        self.assertRegex(bp.share_key("s", "t-1"), r"^[0-9a-f]{16}$")

    def test_without_a_secret_nothing_is_published(self):
        threads = [{"id": "t-1", "title": "가"}]
        self.assertEqual(bp.share_titles(threads, ""), [])
        self.assertNotIn("share_key", threads[0])


if __name__ == "__main__":
    unittest.main()

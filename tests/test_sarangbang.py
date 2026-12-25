"""사랑방 — 이름은 회원 자료에만 있고, 공개를 끈 사람은 함께 빠진다."""
from __future__ import annotations

import json
import re
import unittest
from pathlib import Path

from scripts import build_firestore_payload as bfp
from scripts import build_hosting, build_site

ROOT = Path(__file__).resolve().parent.parent

LOOK = {"hair": 0, "hc": 0, "skin": 0, "top": 0, "tc": 0, "acc": 0}


def person(seat: str, name: str, *nicknames: str) -> dict:
    return {"seat": seat, "name": name, "group": "table", "topics": ["첫 인사"],
            "look": LOOK, "nicknames": list(nicknames)}


RAW = {
    "people": [person("s01", "가나다", "가나다", "옛이름"), person("s02", "라마바", "라마바")],
    "talk": [{"key": "table", "label": "큰 탁자",
              "lines": [{"seat": "s01", "text": "안녕"}, {"seat": "s02", "text": "반가워"}]}],
}


class SarangbangPayloadTest(unittest.TestCase):
    def test_person_not_in_the_published_list_disappears_with_their_lines(self):
        got = bfp.sarangbang_payload(RAW, {"라마바"})
        self.assertEqual([p["name"] for p in got["people"]], ["라마바"])
        self.assertEqual(got["talk"][0]["lines"], [{"seat": "s02", "text": "반가워"}])

    def test_any_of_the_nicknames_keeps_the_person_and_the_list_is_not_published(self):
        got = bfp.sarangbang_payload(RAW, {"옛이름"})
        self.assertEqual([p["name"] for p in got["people"]], ["가나다"])
        self.assertNotIn("nicknames", got["people"][0])

    def test_workplace_is_published_only_where_it_is_known(self):
        known = {**RAW["people"][0], "org": "가상복지관"}
        got = bfp.sarangbang_payload({**RAW, "people": [known, RAW["people"][1]]}, {"가나다", "라마바"})
        self.assertEqual([p.get("org") for p in got["people"]], ["가상복지관", None])

    def test_search_words_are_published_only_for_topics_still_shown(self):
        raw = {**RAW, "search": {"첫 인사": "", "사라진 주제": "낱말"}}
        self.assertEqual(bfp.sarangbang_payload(raw, {"가나다"})["search"], {"첫 인사": ""})
        self.assertEqual(bfp.sarangbang_payload(RAW, {"가나다"})["search"], {})

    def test_nobody_left_means_no_document(self):
        self.assertIsNone(bfp.sarangbang_payload(RAW, set()))
        self.assertIsNone(bfp.sarangbang_payload({}, {"가나다"}))


class SarangbangPageTest(unittest.TestCase):
    def test_page_has_no_inline_script_because_csp_blocks_it(self):
        html = (ROOT / "web" / "sarangbang" / "index.html").read_text(encoding="utf-8")
        self.assertNotRegex(html, r"<script(?![^>]*\bsrc=)")
        sdk = r"/__/firebase/([\d.]+)/"
        shell = (ROOT / "web" / "index.hosting.html").read_text(encoding="utf-8")
        self.assertEqual(set(re.findall(sdk, html)), set(re.findall(sdk, shell)))

    def test_share_preview_points_to_a_picture_that_exists(self):
        # 미리보기는 누구나 본다 — 그림에도 이름과 말풍선 글을 넣지 않는다.
        html = (ROOT / "web" / "sarangbang" / "index.html").read_text(encoding="utf-8")
        shown = re.findall(r'(?:og|twitter):image" content="([^"]+)"', html)
        self.assertEqual(len(shown), 2)
        for url in shown:
            self.assertTrue((ROOT / "web" / url.split(".web.app/")[1]).is_file(), url)

    def test_page_is_checked_every_time_like_its_program(self):
        # HTML 만 저장해 두면 옛 화면에 새 app.js 가 붙어 카드가 멈춘다(2026-12-25).
        sites = json.loads((ROOT / "firebase.json").read_text(encoding="utf-8"))["hosting"]
        for site in sites:
            rules = {h["source"]: h["headers"] for h in site["headers"]}
            self.assertIn({"key": "Cache-Control", "value": "no-cache"}, rules["/sarangbang/"])

    def test_only_the_hosted_site_carries_it(self):
        self.assertIn("sarangbang", build_hosting.STATIC_DIRS)
        self.assertNotIn("sarangbang", build_site.STATIC_DIRS)

    def test_service_worker_does_not_store_it_as_the_shell(self):
        sw = (ROOT / "web" / "sw.js").read_text(encoding="utf-8")
        self.assertLess(sw.index("sarangbang|christmas"),
                        sw.index("event.respondWith(navigationResponse(request))"))


if __name__ == "__main__":
    unittest.main()

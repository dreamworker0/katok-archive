# -*- coding: utf-8 -*-
"""'나의 2026' 한 사람 글 — 대상 고르기, 모델 답 검사, 발행에 실을지.

이름은 모두 지어낸 것이다(저장소는 공개 — 실명을 적지 않는다).
"""
import unittest

from scripts import build_firestore_payload as bfp
from scripts import recap_notes as rn

ME = {"email": "a@x.com", "nicknames": ["나무늘보"], "nickname": "나무늘보", "name": "나무늘보"}


def thread(tid, who, cat="projects", date="2026-05-01"):
    return {"id": tid, "category": cat, "start_date": date, "title": "제목 " + tid,
            "summary": "요지 " + tid, "participants": who, "count": 5}


class PersonInputTests(unittest.TestCase):
    def test_too_few_topics_is_skipped(self):
        threads = [thread("t-1", ["나무늘보"]), thread("t-2", ["나무늘보"])]
        self.assertIsNone(rn.person_input(ME, threads, [], None))

    def test_small_talk_and_last_year_do_not_count(self):
        threads = [thread("t-1", ["나무늘보"]), thread("t-2", ["나무늘보"]),
                   thread("t-3", ["나무늘보"], cat="chat"),
                   thread("t-4", ["나무늘보"], date="2025-12-01")]
        self.assertIsNone(rn.person_input(ME, threads, [], None))

    def test_topics_with_my_messages_come_first(self):
        threads = [thread("t-%d" % i, ["나무늘보"]) for i in range(1, 5)]
        items = [{"id": "m%d" % i, "thread_id": "t-3", "date": "2026-05-01",
                  "text": "급식 앱을 이렇게 고쳐 봤어요 %d" % i} for i in range(3)]
        inp = rn.person_input(ME, threads, items, None)
        self.assertEqual("t-3", inp["topics"][0]["id"])
        self.assertEqual(3, inp["topics"][0]["my_messages"])
        self.assertEqual(3, len(inp["messages"]))


class CheckNoteTests(unittest.TestCase):
    NAMES = {"나무늘보", "바람개비"}
    IDS = {"t-1", "t-2"}

    def ok(self, **kw):
        obj = {"note": "급식 앱을 직접 고쳐 나누시고, 기관 보안 점검의 필요성을 꾸준히 이야기하셨어요. "
                       "새로 온 분들의 질문에도 차근차근 답해 주셨어요.",
               "themes": ["급식 앱", "보안 점검", "사진 공유"], "sources": ["t-1"]}
        obj.update(kw)
        return rn.check_note(obj, self.IDS, self.NAMES)

    def test_good_answer_passes_and_drops_generic_theme(self):
        got, why = self.ok()
        self.assertEqual("", why)
        self.assertEqual(["급식 앱", "보안 점검"], got["themes"])

    def test_any_name_rejects(self):
        got, why = self.ok(note="바람개비님의 사례를 보고 급식 앱을 고쳐 나누셨어요. 보안 이야기도 하셨어요.")
        self.assertIsNone(got)
        self.assertIn("이름", why)
        got, _ = self.ok(themes=["급식 앱", "나무늘보 도구"])
        self.assertIsNone(got)

    def test_unknown_source_rejects(self):
        got, why = self.ok(sources=["t-1", "t-99"])
        self.assertIsNone(got)
        self.assertIn("t-99", why)

    def test_too_short_or_markdown_rejects(self):
        self.assertIsNone(self.ok(note="짧아요")[0])
        self.assertIsNone(self.ok(note="**급식 앱**을 직접 고쳐 나누시고, 보안 점검의 필요성을 이야기하셨어요.")[0])


class RecapPayloadTests(unittest.TestCase):
    NOTE = {"note": "글", "themes": ["가", "나"], "sources": ["t-1"], "nicknames": ["나무늘보"],
            "fp": "x", "model": "opus", "made": "2026-12-07"}

    def build(self, note=None, members=None, mine=None, published=None):
        return bfp.recap_payload({"a@x.com": dict(self.NOTE, **(note or {}))},
                                 members if members is not None else [ME],
                                 mine if mine is not None else {"a@x.com": [{"id": "m1"}]},
                                 published if published is not None else {"t-1"})

    def test_publishes_only_what_the_screen_needs(self):
        got = self.build()
        self.assertEqual({"note": "글", "themes": ["가", "나"], "sources": ["t-1"]}, got["a@x.com"])

    def test_relinked_nicknames_drop_the_note(self):
        other = dict(ME, nicknames=["다람쥐"])
        self.assertEqual({}, self.build(members=[other]))

    def test_unpublished_source_drops_the_note(self):
        self.assertEqual({}, self.build(published={"t-2"}))

    def test_no_own_messages_doc_drops_the_note(self):
        self.assertEqual({}, self.build(mine={}))


if __name__ == "__main__":
    unittest.main()

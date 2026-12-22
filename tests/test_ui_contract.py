from html.parser import HTMLParser
import json
from pathlib import Path
import re
import unittest


ROOT = Path(__file__).resolve().parent.parent
VIEWS = {
    "summary",
    "chronicle",
    "recap",
    "graph",
    "timeline",
    "tags",
    "gallery",
    "files",
    "stats",
    "mine",
    "admin",
    "help",
}
REQUIRED_IDS = {
    "appRoot",
    "tabs",
    "mobileNav",
    "mobileMore",
    "searchInput",
    "participantFilter",
    "sessionBox",
    "signOutTop",
    "themeBtn",
    "fontBtn",
    "view",
    "lightbox",
    "confirmDialog",
    "confirmTitle",
    "confirmDesc",
    "confirmSubmit",
}


def front_end_js() -> str:
    """app.js 와 거기서 떼어낸 화면 조각 전부를 이어 읽는다.

    이 검사들이 묻는 것은 "프런트가 이렇게 하는가" 이고, 그 답은 두 파일에 걸쳐
    있다. 글자·마크다운 다루기는 `web/text.js` 로 떼어냈다(app.js 안에 있는 동안
    동작 검사가 하나도 없었다 — 닫힌 IIFE 라 node 에서 부를 방법이 없었다).

    한쪽만 읽으면 코드를 옮길 때마다 이 검사들이 함께 깨진다. 실제로 떼어낼 때
    네 건이 그렇게 깨졌는데, 프런트의 동작은 하나도 바뀌지 않았다 — 검사가 파일
    경계를 본 것이지 동작을 본 것이 아니라는 뜻이다.

    동작 자체는 `tests/text.test.js` 가 실제로 함수를 불러서 본다.
    """
    parts = [(ROOT / "web" / name).read_text(encoding="utf-8")
             for name in ("app.js", "text.js", "timeline.js", "summary.js", "graph-view.js", "tags.js",
                          "gallery.js", "stats.js", "mine.js", "usage.js", "admin.js", "ask.js")]
    return "".join(parts)


def fn_body(src: str, name: str) -> str:
    """`function name(` 의 본문 — 들여쓰기와 무관하게 중괄호를 맞춰 자른다.

    화면 조각을 stats.js·mine.js·admin.js 로 떼어낸 뒤(2026-09-02) 같은 이름이 두 번
    나온다 — app.js 의 한 줄 위임 스텁과 조각 파일의 진짜 본문. 줄 앞 공백 수로
    자르던 검사는 스텁을 잡거나 파일 끝까지 먹었다. 가장 긴 본문이 진짜다.
    """
    best = ""
    start = 0
    while True:
        i = src.find("function %s(" % name, start)
        if i < 0:
            break
        j = src.index("{", i)
        depth, k = 0, j
        while k < len(src):
            c = src[k]
            if c == "{":
                depth += 1
            elif c == "}":
                depth -= 1
                if depth == 0:
                    break
            k += 1
        body = src[i:k + 1]
        if len(body) > len(best):
            best = body
        start = i + 1
    if not best:
        raise ValueError("function %s 을 찾지 못했다" % name)
    return best


class Markup(HTMLParser):
    def __init__(self):
        super().__init__()
        self.ids = set()
        self.id_counts = {}
        self.views = set()
        self.buttons = []
        self.images = []
        self.tags_by_id = {}

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if attrs.get("id"):
            self.ids.add(attrs["id"])
            self.id_counts[attrs["id"]] = self.id_counts.get(attrs["id"], 0) + 1
            self.tags_by_id[attrs["id"]] = tag
        if attrs.get("data-view"):
            self.views.add(attrs["data-view"])
        if tag == "button":
            self.buttons.append(attrs)
        if tag == "img":
            self.images.append(attrs)


class ArchiveRebindContractTests(unittest.TestCase):
    """ARCHIVE 에서 뽑아 둔 값은 `init()` 에서 **다시** 읽어야 한다.

    보호모드(hosting)에서는 app.js 가 boot.js 보다 먼저 실행되므로 파일 위쪽의
    `window.ARCHIVE` 는 늘 비어 있다. boot.js 가 Firestore 로드를 끝낸 뒤 init() 을
    부르는데, 거기서 다시 읽지 않은 변수는 영원히 빈 값으로 남는다.

    실측 2026-07-28: TAGIDX·THREAD_BY_ID·TAG_THREADS 를 빠뜨려 태그 화면이 "아직
    모인 태그가 없어요", 분류 카드의 '곁 주제' 가 안 보였다. 데이터는 Firestore 에
    정상으로 올라가 있었다.
    """

    @classmethod
    def setUpClass(cls):
        cls.app = front_end_js()
        cls.init = cls.app[cls.app.index("function init(session)"):]

    def test_every_archive_derived_global_is_rebound_in_init(self):
        head = self.app[:self.app.index("function init(session)")]
        # 파일 위쪽에서 window.ARCHIVE(=A) 로 만든 전역들
        names = set(re.findall(r"var ([A-Z][A-Z_0-9]*) = A\.", head))
        names |= {"THREAD_BY_ID", "TAG_THREADS"}  # A 로 만든 파생 색인
        for name in sorted(names):
            with self.subTest(name=name):
                self.assertRegex(self.init, r"\b%s = " % name,
                                 "%s 를 init() 에서 다시 읽지 않는다" % name)


class FileOriginContractTests(unittest.TestCase):
    """원본을 못 구한 첨부를 '만료' 와 '수집 대기' 로 가르는 뼈대.

    하나로 뭉뚱그리면 읽는 사람이 '아직 안 올린 것' 으로 읽는다. 사진 쪽에서 유실과
    수집 대기를 이미 갈라 둔 것과 같은 이유다. 첨부가 보이는 자리는 세 곳이라
    (주제 보고서 안 · 첨부파일 화면 · 내 글) 한 곳만 고치면 화면끼리 말이 달라진다.
    """

    @classmethod
    def setUpClass(cls):
        cls.app = front_end_js()
        cls.css = (ROOT / "web" / "styles.css").read_text(encoding="utf-8")
        cls.py = (ROOT / "scripts" / "build_site.py").read_text(encoding="utf-8")

    def test_all_three_places_tell_the_two_apart(self):
        # 첨부가 보이는 세 자리가 모두 file_expired 를 본다
        self.assertGreaterEqual(self.app.count("m.file_expired"), 3, self.app.count("m.file_expired"))

    def test_no_place_still_says_only_original_missing(self):
        """'원본 없음' 한 마디로 끝내는 자리가 남아 있으면 안 된다."""
        self.assertNotIn('">원본 없음</span>', self.app)
        self.assertNotIn('"원본을 구하지 못한 파일"', self.app)

    def test_the_two_states_look_different(self):
        # 60여 개를 훑을 때 글자만 다르면 구분이 안 된다
        self.assertIn(".fc-gone", self.css)
        self.assertIn(".fc-none", self.css)

    def test_the_count_line_says_how_many_are_gone(self):
        self.assertIn('" · 만료 " + gone.length', self.app)

    def test_the_note_does_not_explain_a_label_that_is_not_shown(self):
        block = fn_body(self.app, "renderFiles")
        self.assertIn("if (waiting.length)", block[:5000])
        self.assertIn("if (expired.length)", block[:5000])

    def test_downloadable_files_come_first_and_expired_ones_fold(self):
        """받을 수 있는 것이 위, 만료된 것은 접힌 상자(2026-10-25).

        78개 중 41개가 만료였는데 최근순으로 섞여 받기 단추와 '만료됨' 이 번갈아
        나왔다. 걸러 보는 중에는 상자를 펴 둔다 — 찾은 것이 숨으면 못 찾은 줄 안다.
        """
        block = fn_body(self.app, "renderFiles")
        self.assertIn("ready.concat(waiting)", block)
        self.assertIn('<details class="more-fold files-gone"', block)
        self.assertIn("filtering = !!(q || state.nick)", block)

    def test_the_screen_and_the_publisher_agree_on_the_field(self):
        """화면이 보는 이름과 발행이 적는 이름이 같아야 한다."""
        self.assertIn('"file_expired"', self.py)

    def test_retention_days_are_not_written_twice_differently(self):
        """보관 기간은 발행 쪽이 원본이다 — 화면 안내문의 숫자가 어긋나면 거짓말이 된다."""
        m = re.search(r"FILE_RETENTION_DAYS = (\d+)", self.py)
        self.assertIsNotNone(m, "발행 쪽에 보관 기간 상수가 없습니다")
        days = m.group(1)
        for text in ("카톡 보관 기간(%s일)" % days, "파일을 %s일만 보관" % days):
            self.assertIn(text, self.app, text)


class TagPickContractTests(unittest.TestCase):
    """태그를 여러 개 골라 겹치는 주제를 보는 기능의 뼈대."""

    @classmethod
    def setUpClass(cls):
        cls.app = front_end_js()
        cls.css = (ROOT / "web" / "styles.css").read_text(encoding="utf-8")

    def test_pick_limit_is_stated_once_and_shown_to_the_user(self):
        self.assertIn("var TAG_PICK_MAX = 3", self.app)
        # 화면 안내문도 같은 값을 쓴다 — 숫자를 두 곳에 적으면 어긋난다
        # (tags.js 로 떼어낸 뒤에는 ctx 로 건네받는다 — 값은 여전히 한 곳이다)
        self.assertIn('"개 · 최대 " + ctx.TAG_PICK_MAX', self.app)

    def test_intersection_not_union(self):
        # 고른 태그가 **모두** 붙은 주제만 남아야 한다
        block = self.app[self.app.index("function tagPickIds()"):]
        self.assertIn("sets.every(", block[:600])

    def test_dead_combinations_are_disabled_before_the_user_taps(self):
        self.assertIn("disabled", fn_body(self.app, "renderTags")[:3000])
        self.assertIn(".tag-chip[disabled]", self.css)

    def test_selected_state_has_its_own_look(self):
        self.assertIn(".tag-chip.on", self.css)

    def test_translit_table_matches_the_publisher(self):
        """화면의 음역 대응표가 발행 쪽과 같아야 한다.

        발행 때 'Claude Code' 를 '클로드 코드' 로 합쳐 놓는다. 화면이 그 대응을
        모르면 카드에 적힌 원래 표기('Claude Code')를 눌렀을 때 태그가 열리지
        않고 글자 검색으로 떨어진다 — 눌러도 아무 일 없는 것처럼 보인다.
        """
        from scripts.tags import TRANSLIT

        block = self.app[self.app.index("var TAG_TRANSLIT = {"):]
        block = block[:block.index("};") + 1]
        pairs = dict(re.findall(r'([A-Za-z][\w]*)\s*:\s*"([^"]+)"', block))
        self.assertEqual(pairs, TRANSLIT,
                         "web/app.js 의 TAG_TRANSLIT 과 scripts/tags.py 의 "
                         "TRANSLIT 이 어긋났습니다")

    def test_cards_show_the_published_tags_not_the_raw_keywords(self):
        """카드 칩은 발행 때 통일·승격한 `tags` 여야 한다.

        '온톨로지 모델링' 주제를 '온톨로지' 로 찾아 들어왔는데 카드에 '온톨로지' 가
        없으면 "이게 왜 여기 있지" 가 된다. 표기도 카드마다 갈리지 않는다.
        """
        block = self.app[self.app.index('<div class="tc-kw">') - 400:]
        block = block[:800]
        self.assertIn("t.tags || t.keywords", block,
                      "카드 칩이 원본 keywords 로 되돌아갔습니다")

    def test_cloud_leaves_out_people_and_places(self):
        """태그 구름은 '무엇을 이야기했나' 의 자리다.

        사람 이름과 지명·기관 이름은 구름에서 빼고 아래에 따로 모은다 — 이름으로
        주제를 찾는 사람은 없고(참여자 필터가 그 몫이다), 1회짜리 지명이 구름을
        채우면 정작 화제가 눈에 안 들어온다. 빼는 것이지 지우는 것이 아니므로
        검색으로는 그대로 찾힌다.
        """
        block = fn_body(self.app, "renderTags")[:900]
        self.assertIn("!r.person && !r.place", block)
        self.assertIn("r.place", block)
        # 따로 모은 것도 화면에 있어야 한다 — 빼고 안 보여주면 사라진 것과 같다
        later = fn_body(self.app, "renderTags")[:6000]
        self.assertIn("지명·기관 이름으로 붙은 태그", later)
        self.assertIn("사람 이름으로 붙은 태그", later)

    def test_tag_fold_transliterates_whole_words_only(self):
        block = self.app[self.app.index("function tagFold(s)"):][:400]
        # 조각으로 끊어 낱말 단위로만 바꿔야 '프로젝트'가 망가지지 않는다
        self.assertIn(".split(", block)
        self.assertIn("TAG_TRANSLIT[p]", block)


class RoutingContractTests(unittest.TestCase):
    """보고 있는 화면이 주소에 남아야 한다.

    없으면 F5·뒤로 가기에서 첫 화면으로 튕기고, 남에게 링크를 줄 수도 없다.
    """

    @classmethod
    def setUpClass(cls):
        cls.app = front_end_js()

    def test_view_change_writes_the_address(self):
        block = self.app[self.app.index("function setView(v)"):]
        self.assertIn("writeHash()", block[:500])

    def test_startup_reads_the_address_before_falling_back(self):
        # 주소에 화면이 적혀 있으면 그리로 가야 한다
        block = self.app[self.app.index("setNavigationState(state.view);\n    // 주소에"):]
        self.assertIn("if (!applyHash())", block[:400])

    def test_back_and_forward_are_both_handled(self):
        for ev in ("hashchange", "popstate"):
            with self.subTest(event=ev):
                self.assertIn('addEventListener("%s", onRouteChange)' % ev, self.app)

    def test_typing_does_not_pile_up_history(self):
        """검색은 주소를 바꿔치기한다 — 한 글자마다 히스토리가 쌓이면 뒤로 가기가
        글자 지우기가 된다."""
        block = self.app[self.app.index('el.search.addEventListener("input"'):]
        self.assertIn("writeHash(true)", block[:900])

    def test_path_routing_with_a_server_rewrite(self):
        """경로 주소(`/tags`)를 쓴다 — `#` 없이. 그러려면 없는 경로를 index.html 로
        되돌리는 규칙이 **양쪽 서버**에 있어야 한다. 하나만 있으면 배포본이나
        로컬 미리보기 한쪽에서 새로고침이 404 가 된다."""
        self.assertIn('return "/" + state.view', self.app)
        fb = json.loads((ROOT / "firebase.json").read_text(encoding="utf-8"))
        for site in fb["hosting"]:
            with self.subTest(site=site["site"]):
                rules = site.get("rewrites", [])
                # 공유 미리보기(/s/…)는 함수로 간다. 그 밖에는 화면 경로뿐이어야 한다.
                self.assertEqual(rules[1:], [{"source": "/s/**", "function": {
                    "functionId": "sharePage", "region": "asia-northeast3"}}])
                src = rules[0]["source"]
                self.assertEqual(rules[0]["destination"], "/index.html")
                # 모든 경로를 되돌리면 없는 그림까지 200+HTML 이 되어, 무엇이
                # 빠졌는지 알 수 없다(실측 `/nope.png` 200).
                self.assertNotEqual(src, "**")
                for view in VIEWS:
                    with self.subTest(view=view):
                        self.assertIn(view, src, "새 화면을 rewrites 에 안 넣었다")
        serve = (ROOT / "scripts" / "serve_hosting.py").read_text(encoding="utf-8")
        self.assertIn("path.strip(\"/\") in view_names()", serve)

    def test_old_hash_links_still_open(self):
        # 이미 나눠준 `#/mine` 같은 링크가 깨지면 안 된다
        self.assertIn("out.legacy = true", self.app)
        self.assertIn("if (r.legacy) writeHash(true)", self.app)

    def test_thread_ids_are_not_put_in_the_address(self):
        block = self.app[self.app.index("function stateToPath()"):]
        block = block[:block.index("\n  }")]
        self.assertNotIn("pick", block, "추림(주제 ID 목록)은 주소에 담지 않는다")


class ShareLinkContractTests(unittest.TestCase):
    """주제·사진·첨부파일 하나하나에 건넬 수 있는 링크가 있다. (2026-12-22)"""

    @classmethod
    def setUpClass(cls):
        web = ROOT / "web"
        cls.app, cls.gallery, cls.timeline, cls.html, cls.hosting = (
            (web / n).read_text(encoding="utf-8") for n in
            ("app.js", "gallery.js", "timeline.js", "index.html", "index.hosting.html"))

    def test_each_kind_has_a_share_button(self):
        self.assertIn('data-share="timeline:', self.timeline)
        self.assertIn('data-share="gallery:', self.gallery)
        self.assertIn('data-share="files:', self.gallery)

    def test_both_shells_have_the_lightbox_button_and_the_notice(self):
        for html in (self.html, self.hosting):
            self.assertIn('id="lightboxShare"', html)
            self.assertIn('id="toast" role="status"', html)

    def test_address_id_is_read_and_written(self):
        self.assertIn('k === "id"', self.app)
        block = self.app[self.app.index("function stateToPath()"):][:400]
        self.assertIn('"?id=" + encodeURIComponent(state.focus)', block)

    def test_photo_id_is_the_file_name_not_the_position(self):
        """순서로 적으면 앞 사진이 가려질 때 링크가 다른 사진을 연다."""
        self.assertIn("photoId(it.full)", self.gallery)

    def test_deployed_links_use_the_preview_address(self):
        self.assertIn('"/s/" + view + "/" + id', self.app)
        self.assertIn('data-share-key="', self.timeline)
        sw = (ROOT / "web" / "sw.js").read_text(encoding="utf-8")
        self.assertLess(sw.index('url.pathname.indexOf("/s/") === 0'),
                        sw.index('request.mode === "navigate"'),
                        "공유 페이지가 오프라인 껍데기 자리에 담기면 안 된다")

    def test_links_to_merged_threads_follow_the_old_id(self):
        self.assertIn("(x.was || []).indexOf(id)", self.app)
        build = (ROOT / "scripts" / "build_site.py").read_text(encoding="utf-8")
        self.assertIn('tmeta["was"] = t["was"]', build)

    def test_back_button_closes_the_photo_before_reading_the_address(self):
        block = self.app[self.app.index("function applyHash()"):][:1200]
        self.assertLess(block.index('state.focus = "";'), block.index("closeLightbox();"))
        self.assertLess(block.index("closeLightbox();"), block.index("state.view = r.view"))


class InlineDisplayContractTests(unittest.TestCase):
    """CSS 기본이 `display: none` 인 요소는 **구체적인 값**으로 보여야 한다.

    실측 2026-07-28: 동영상을 열 때 `v.style.display = ""` 로 되돌렸더니 인라인
    스타일이 사라져 `#lightboxVideo { display: none }` 이 다시 이겼다. 숨은
    `<video>` 도 재생은 되므로 **소리는 나고 화면은 안 보였다** — 원인을 찾기
    어려운 종류의 증상이다.
    """

    @classmethod
    def setUpClass(cls):
        cls.app = front_end_js()
        cls.css = (ROOT / "web" / "styles.css").read_text(encoding="utf-8")

    def test_ids_hidden_by_css_are_shown_with_an_explicit_value(self):
        hidden_ids = set(re.findall(r"#([A-Za-z][\w-]*)\s*\{[^}]*display:\s*none",
                                    self.css))
        self.assertIn("lightboxVideo", hidden_ids, "검사가 낡았다 — CSS 가 바뀌었다")
        for name in sorted(hidden_ids):
            if name not in self.app:
                continue
            with self.subTest(id=name):
                # 그 요소를 다루는 코드가 빈 문자열로 되돌리지 않는지
                self.assertNotRegex(
                    self.app, r'%s[^;]{0,200}style\.display = ""' % re.escape(name),
                    "#%s 는 CSS 가 숨기고 있어 빈 값으로는 다시 보이지 않는다" % name)


class HiddenAttributeContractTests(unittest.TestCase):
    """`el.hidden = true` 로 숨기는 요소는 CSS 가 그것을 이기지 않아야 한다.

    실측 2026-07-28: `.tag-chip { display: inline-flex }` 가 브라우저 기본
    `[hidden] { display: none }` 보다 세서, 태그 좁히기 검색이 아무 일도 하지
    않았다(hidden 은 걸렸는데 칩이 그대로 보였다).
    """

    @classmethod
    def setUpClass(cls):
        cls.app = front_end_js()
        cls.css = (ROOT / "web" / "styles.css").read_text(encoding="utf-8")

    def test_js_hidden_targets_have_a_matching_css_rule(self):
        # JS 가 `.hidden =` 로 숨기는 클래스들
        classes = set()
        for m in re.finditer(r"\.hidden = ", self.app):
            head = self.app[max(0, m.start() - 400):m.start()]
            classes.update(re.findall(r'querySelectorAll\("\.([a-z-]+)"\)', head))
        self.assertTrue(classes, "숨기는 대상을 못 찾았다 — 검사 자체가 낡았다")
        for name in sorted(classes):
            with self.subTest(cls=name):
                declares_display = re.search(
                    r"\.%s\s*\{[^}]*display:" % re.escape(name), self.css)
                if not declares_display:
                    continue
                self.assertRegex(
                    self.css, r"\.%s\[hidden\]\s*\{[^}]*display:\s*none" % re.escape(name),
                    ".%s 에 display 가 있으니 [hidden] 규칙도 있어야 한다" % name)


class UiShellContractTests(unittest.TestCase):
    def parse(self, name):
        parser = Markup()
        parser.feed((ROOT / "web" / name).read_text(encoding="utf-8"))
        return parser

    def test_local_and_hosting_shells_expose_same_views_and_ids(self):
        for name in ("index.html", "index.hosting.html"):
            with self.subTest(name=name):
                page = self.parse(name)
                self.assertTrue(REQUIRED_IDS <= page.ids)
                self.assertEqual(VIEWS, page.views)

    def test_shell_markup_has_accessible_controls_and_unique_ids(self):
        for name in ("index.html", "index.hosting.html"):
            with self.subTest(name=name):
                page = self.parse(name)
                self.assertFalse(
                    [item for item, count in page.id_counts.items() if count > 1]
                )
                self.assertTrue(all("alt" in image for image in page.images))
                self.assertTrue(all(button.get("type") for button in page.buttons))
                self.assertEqual("button", page.tags_by_id.get("lightboxClose"))
                source = (ROOT / "web" / name).read_text(encoding="utf-8")
                self.assertIn('<span class="sr-only">아카이브 검색</span>', source)
                self.assertIn('id="mobileMoreButton" aria-label=', source)
                self.assertIn('id="lightboxClose" type="button" aria-label=', source)

    def test_sidebar_footer_contains_stable_account_actions(self):
        for name in ("index.html", "index.hosting.html"):
            with self.subTest(name=name):
                source = (ROOT / "web" / name).read_text(encoding="utf-8")
                footer = source.index('class="sidebar-footer"')
                session = source.index('id="sessionBox"', footer)
                actions = source.index('class="sidebar-actions"', session)
                signout = source.index('id="signOutTop"', actions)
                font = source.index('id="fontBtn"', signout)
                theme = source.index('id="themeBtn"', font)
                aside_end = source.index("</aside>", theme)
                self.assertLess(footer, session)
                self.assertLess(session, actions)
                self.assertLess(actions, signout)
                self.assertLess(signout, font)
                self.assertLess(font, theme)
                self.assertLess(theme, aside_end)


class UiStyleContractTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.css = (ROOT / "web" / "styles.css").read_text(encoding="utf-8")

    def test_warm_palette_tokens_exist(self):
        for value in (
            "#FBF6EE",
            "#FFFDF8",
            "#3C332C",
            "#CA7154",
            "#879D78",
            "#B85F4B",
        ):
            self.assertIn(value.lower(), self.css.lower())

    def test_dark_theme_and_reduced_motion_are_explicit(self):
        self.assertIn(':root[data-theme="dark"]', self.css)
        self.assertIn("@media (prefers-reduced-motion: reduce)", self.css)

    def test_desktop_and_mobile_navigation_rules_exist(self):
        self.assertIn(".sidebar", self.css)
        self.assertIn(".mobile-nav", self.css)
        self.assertIn("@media (max-width: 760px)", self.css)

    def test_sidebar_and_toolbar_controls_have_clear_size_hierarchy(self):
        self.assertIn(".room-sub__dates", self.css)
        self.assertIn("font-size: 11.5px", self.css)
        self.assertIn("font-size: 14px", self.css)
        self.assertIn("height: 50px", self.css)
        self.assertIn(".sidebar-avatar", self.css)
        self.assertIn(".sidebar-signout", self.css)
        self.assertIn(".theme-toggle svg", self.css)
        self.assertIn("width: 40px", self.css)

    def test_sidebar_account_footer_has_equal_height_actions(self):
        # 로그아웃 | 글자 크기 | 테마 — 아이콘 두 개는 자리를 못 박아 둔다.
        # 로그아웃이 hidden 일 때(로그인 전) 왼쪽으로 밀려가지 않게 하려는 것이다.
        self.assertIn(
            ".sidebar-actions { display: grid; "
            "grid-template-columns: minmax(0, 1fr) 40px 40px",
            self.css,
        )
        self.assertIn(
            ".sidebar-signout, .theme-toggle, .font-toggle { height: 40px", self.css
        )
        self.assertIn(".font-toggle { display: grid; place-items: center; grid-column: 2", self.css)
        self.assertIn(".theme-toggle { display: grid; place-items: center; grid-column: 3", self.css)
        self.assertIn(".sidebar-name", self.css)
        self.assertIn("text-overflow: ellipsis", self.css)

    def test_reading_area_scales_as_a_whole_not_class_by_class(self):
        """배율은 읽는 영역(.view)에 한 번만 건다.

        본문 클래스를 하나씩 골라 곱하던 때 첫 화면의 .doc-overview 를 빠뜨려,
        버튼 속 '가' 만 커지고 읽는 글은 그대로였다. 화면마다 흩어진 px 규칙이
        170개가 넘어 하나씩 세는 방식으로는 또 빠지고, 새 화면이 생기면 막을
        방법도 없다. 그래서 .view(본문) 대 그 밖(chrome)이라는 경계를 쓴다.
        """
        self.assertIn("--reading-scale: 1;", self.css)
        self.assertIn(':root[data-font="large"] { --reading-scale: 1.12; }', self.css)
        self.assertIn(':root[data-font="xlarge"] { --reading-scale: 1.26; }', self.css)
        self.assertIn(".view { zoom: var(--reading-scale); }", self.css)

    def test_no_class_also_multiplies_the_scale(self):
        """개별 규칙에 배율이 남아 있으면 두 번 곱해진다(1.26 x 1.26)."""
        self.assertNotIn("* var(--reading-scale)", self.css)

    def test_graph_opts_out_because_it_maps_pointer_moves_to_coordinates(self):
        # graph.js 는 포인터 이동량을 SVG 좌표에 그대로 더한다. 배율이 걸리면
        # 끌기가 그만큼 빨라진다. 그림이라 글자 크기와도 상관이 없다.
        self.assertIn(".graph-wrap { zoom: calc(1 / var(--reading-scale)); }", self.css)

    def test_chrome_sits_outside_the_scaled_reading_area(self):
        """사이드바·검색바·모바일 내비가 #view 밖에 있어야 배율을 타지 않는다."""
        for name in ("index.html", "index.hosting.html"):
            with self.subTest(name=name):
                source = (ROOT / "web" / name).read_text(encoding="utf-8")
                view = source.index('id="view"')
                self.assertLess(source.index('class="sidebar"'), view)
                self.assertLess(source.index('class="utility-bar"'), view)
                self.assertLess(view, source.index('id="mobileNav"'))
                # #view 는 홑 태그로 닫힌다 — 그 뒤에 오는 것은 배율 밖이다.
                self.assertLess(source.index("</main>", view),
                                source.index('id="mobileNav"'))

    def test_mobile_more_items_all_look_like_the_same_kind_of_thing(self):
        """모바일 '더보기'의 글자 크기·테마도 다른 항목과 같은 전체폭 행이다.

        라벨이 붙은 전체폭 행들의 목록에 아이콘만 있는 44px 버튼을 끼우니 다른
        물건처럼 보였다. 모바일에서는 '가' 와 달 모양만 보고 무엇인지 추측해야
        한다는 문제도 있었다. 이름과 지금 값을 적어 목록에 맞춘다.
        """
        app = front_end_js()
        self.assertIn('.mobile-more button[data-mobile-action="font"]', self.css)
        self.assertIn('.mobile-more button[data-mobile-action="theme"]', self.css)
        self.assertIn("function mobileRow(", app)
        self.assertIn('mobileRow("글자 크기", now.label)', app)
        self.assertIn('mobileRow("다크 모드",', app)
        # 오른쪽에 지금 값 — 열지 않고도 상태를 읽을 수 있어야 한다.
        self.assertIn('class="mm-value"', app)
        self.assertIn(".mobile-more .mm-value { margin-left: auto;", self.css)
        # 아이콘만 있던 옛 묶음은 남기지 않는다.
        self.assertNotIn("mobile-more__icons", self.css)
        self.assertNotIn("mobile-more__icons", app)

    def test_mobile_more_rows_keep_a_reachable_tap_target(self):
        block = self.css[self.css.index('.mobile-more button[data-mobile-action="font"]'):]
        self.assertIn("min-height: 44px", block[:260])

    def test_sidebar_keeps_the_compact_icon_toggles(self):
        # 사이드바 푸터는 40px 아이콘 자리다. 목록이 아니므로 라벨 행이 아니라
        # 아이콘이 맞다 — 같은 동작이라도 자리에 따라 모양이 다를 수 있다.
        app = front_end_js()
        self.assertIn('class="font-toggle__mark" aria-hidden="true">가<', app)
        self.assertIn(".font-toggle__mark", self.css)

    def test_font_toggle_previews_the_size_it_will_switch_to(self):
        self.assertIn(".font-toggle__mark", self.css)
        for step in ("normal", "large", "xlarge"):
            with self.subTest(step=step):
                self.assertIn('[data-font-next="%s"] .font-toggle__mark' % step, self.css)

    def test_every_interface_uses_noto_sans_korean_without_serif_overrides(self):
        self.assertIn('font-family: "Noto Sans KR", sans-serif;', self.css)
        for legacy_family in (
            "Pretendard",
            "Apple SD Gothic Neo",
            "Malgun Gothic",
            "Nanum Myeongjo",
            "Batang",
            "ui-monospace",
        ):
            self.assertNotIn(legacy_family, self.css)

    def test_timeline_report_toggle_is_visually_prominent(self):
        self.assertIn(".tc-toggle { display: inline-flex", self.css)
        self.assertIn("min-height: 40px", self.css)
        self.assertIn("font-size: 14px", self.css)
        self.assertIn(".tc-toggle-icon", self.css)

    def test_contextual_link_cards_are_readable_and_wrap_long_urls(self):
        self.assertIn(".md-link-anchor", self.css)
        self.assertIn(".context-link-card", self.css)
        self.assertIn(".context-link-url", self.css)
        self.assertIn("overflow-wrap: anywhere", self.css)


class UiJavascriptContractTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.app = front_end_js()

    def test_navigation_updates_every_data_view_control(self):
        self.assertIn('querySelectorAll("[data-view]")', self.app)
        self.assertIn('setAttribute("aria-current", "page")', self.app)
        self.assertIn("setNavigationState", self.app)

    def test_mobile_more_has_explicit_open_state(self):
        self.assertIn("setMobileMore", self.app)
        self.assertIn("mobileMoreButton", self.app)

    def test_font_size_cycles_through_named_steps_with_correct_particles(self):
        self.assertIn("var FONT_STEPS", self.app)
        self.assertIn("function cycleFont(", self.app)
        self.assertIn("function updateFontControls(", self.app)
        self.assertIn('localStorage.setItem("kakao-archive-font"', self.app)
        self.assertIn('data-mobile-action="font"', self.app)
        self.assertIn('setAttribute("data-font-next"', self.app)
        # 조사가 어긋나지 않게 갈 곳의 표기를 그대로 적어 둔다.
        for particle in ("보통으로", "크게로", "아주 크게로"):
            with self.subTest(particle=particle):
                self.assertIn(particle, self.app)
        # 라벨은 반드시 to 에서 만든다 — label 을 쓰면 받침에 따라 조사가 틀어진다.
        self.assertIn('next.to + " 전환', self.app)

    def test_theme_controls_render_accessible_destination_icons(self):
        self.assertIn("function updateThemeControls(", self.app)
        self.assertIn("function themeIcon(", self.app)
        self.assertIn('data-theme-icon="moon"', self.app)
        self.assertIn('data-theme-icon="sun"', self.app)
        self.assertIn('aria-hidden="true"', self.app)
        self.assertIn('setAttribute("aria-label", label)', self.app)
        self.assertIn('setAttribute("title", label)', self.app)
        self.assertIn("innerHTML = themeIcon(", self.app)
        self.assertIn('data-mobile-action="theme"', self.app)

    def test_room_summary_breaks_dates_onto_their_own_line(self):
        self.assertIn('class="room-sub__counts"', self.app)
        self.assertIn('class="room-sub__dates"', self.app)

    def test_timeline_report_toggle_is_a_prominent_accessible_action(self):
        self.assertIn('class="tc-toggle-icon"', self.app)
        self.assertIn('class="tc-toggle-label"', self.app)
        self.assertIn('aria-hidden="true"', self.app)
        self.assertIn('aria-expanded="', self.app)
        self.assertIn('"보고서 접기"', self.app)
        self.assertIn('setAttribute("aria-expanded"', self.app)

    def test_report_markdown_supports_contextual_link_anchors(self):
        self.assertIn('class="md-link-anchor"', self.app)
        self.assertIn("function contextualLinkHtml(", self.app)
        self.assertIn("link:([A-Za-z0-9_-]+)", self.app)
        self.assertIn('rel="noopener noreferrer"', self.app)

    def test_contextual_links_are_removed_from_the_footer(self):
        self.assertIn("context: context", self.app)
        self.assertIn("lk.context", self.app)
        self.assertIn("data-link-anchor", self.app)
        self.assertIn("이 주제에서 함께 공유된 자료", self.app)

    def test_session_renders_identity_into_the_stable_footer(self):
        self.assertIn("signOut: document.getElementById(\"signOutTop\")", self.app)
        self.assertIn('class="sidebar-name"', self.app)
        self.assertIn('class="sidebar-role"', self.app)
        self.assertIn("el.signOut.hidden = false", self.app)
        self.assertNotIn("'<button class=\"icon-btn\" id=\"signOutTop\"", self.app)


class InlineVideoContractTests(unittest.TestCase):
    """본문 사이의 자리표는 동영상도 그려야 한다.

    실측 2026-08-31 t-426: `mediaHtml` 이 `image` 와 `file` 만 그려서, 동영상
    한 편짜리 주제는 "이 주제에서 함께 공유된 자료" 라는 제목만 뜨고 아래가
    비었다. 갤러리는 같은 동영상을 잘 그리고 있었다 — 두 곳이 같은 자료를
    다르게 알고 있던 것이다.
    """

    @classmethod
    def setUpClass(cls):
        cls.app = front_end_js()
        cls.css = (ROOT / "web" / "styles.css").read_text(encoding="utf-8")
        start = cls.app.index("function mediaHtml(")
        cls.fn = cls.app[start:cls.app.index("\n  }", start)]

    def test_media_html_draws_videos(self):
        self.assertIn('m.kind === "video"', self.fn,
                      "본문 사이 자료 그리기가 동영상을 모릅니다")
        self.assertIn("m.videos", self.fn)

    def test_video_cell_opens_the_player_not_the_image_viewer(self):
        # 라이트박스는 data-video 를 보고 <video> 로 연다. 이 표시가 없으면
        # 16MB 짜리 mp4 를 <img> 에 넣으려다 빈 칸이 된다.
        self.assertIn('data-video="1"', self.fn)

    def test_video_poster_is_not_the_original(self):
        # 목록을 훑기만 해도 원본이 내려오면 안 된다 — 칸에는 포스터,
        # 원본은 눌렀을 때(data-full).
        self.assertIn("m.thumbs", self.fn)

    def test_play_badge_has_a_style_of_its_own(self):
        self.assertIn(".im-video {", self.css,
                      "재생 표시에 자리가 없으면 포스터 위에 얹히지 않습니다")
        self.assertIn("pointer-events: none", self.css)


class MyVideoContractTests(unittest.TestCase):
    """내 동영상도 골라서 내릴 수 있어야 한다.

    `mineKind` 가 동영상을 몰라 '글' 로 떨어졌고, 내 동영상은 "동영상" 이라는
    글 한 줄로 보였다. 무엇을 지울지 고르려면 봐야 하는데 볼 것이 없었다.
    통계 쪽은 더 나빴다 — 동영상을 **첨부로** 세어 '올린 파일' 칸이 있지도
    않은 파일을 셌다.
    """

    @classmethod
    def setUpClass(cls):
        cls.app = front_end_js()
        cls.css = (ROOT / "web" / "styles.css").read_text(encoding="utf-8")

    def test_mine_kind_knows_video(self):
        block = fn_body(self.app, "mineKind")
        self.assertIn('m.kind === "video"', block)
        self.assertIn('return "video"', block)

    def test_my_video_row_shows_a_poster_that_plays(self):
        block = fn_body(self.app, "mineRow")
        self.assertIn('kind === "video"', block)
        self.assertIn("m.videos", block)
        # .mine-thumb 에 걸린 클릭이 라이트박스를 연다 — data-video 가 있어야
        # <img> 가 아니라 <video> 로 열린다.
        self.assertIn("mine-thumb", block)
        self.assertIn('data-video="1"', block)

    def test_the_kind_tally_has_a_slot_for_video(self):
        # 없으면 counts[mineKind(m)]++ 가 NaN 이 되어 머리글의 숫자가 사라진다.
        self.assertIn("{ text: 0, image: 0, video: 0, file: 0 }", self.app)

    def test_footprint_does_not_count_videos_as_files(self):
        block = fn_body(self.app, "myFootprint")
        self.assertIn('m.kind === "video"', block,
                      "'올린 파일' 칸이 동영상을 파일로 셉니다")

    def test_play_badge_is_shared_by_both_views(self):
        # 한쪽에만 표시가 있으면 다른 쪽에서는 포스터를 사진으로 읽는다.
        self.assertIn(".im-video .play", self.css)
        self.assertNotIn(".imgs .im-video", self.css)


class MobileDensityContractTests(unittest.TestCase):
    """모바일에서 첫 화면이 읽을 만한 길이로 유지되는지.

    12개 주제 카드가 전부 펼쳐졌을 때 첫 화면이 20,375px(25화면 분량)였다. 접기를
    넣어 4,647px(5.7화면)로 줄였다. 개수를 줄여 정보를 버리는 대신 접었다 —
    발행에서 빼면 "그 앱 어디 갔지" 를 되찾을 방법이 없다.
    """

    @classmethod
    def setUpClass(cls):
        cls.css = (ROOT / "web" / "styles.css").read_text(encoding="utf-8")
        cls.app = front_end_js()
        cls.mobile = cls.css[cls.css.index("@media (max-width: 760px)"):]

    def test_every_width_collapses_the_card_body(self):
        """데스크톱도 접는다(2026-10-25).

        예전에는 '넓어서 견딜 만하다' 고 데스크톱은 늘 펼쳐 두었는데, 요지 산문의
        절까지 다 펼치면 첫 화면이 33,000px(약 43화면)이었다. 접기 규칙이 모바일
        구간 안에만 있으면 데스크톱이 다시 그 길이로 돌아간다.
        """
        before_mobile = self.css[:self.css.index("@media (max-width: 760px)")]
        self.assertIn(".doc-toggle { display: flex;", before_mobile)
        self.assertIn(".doc:not(.open) .doc-body { display: none; }", before_mobile)

    def test_prose_sections_fold_with_the_body(self):
        # 첫 화면을 길게 만든 것이 요지 산문의 절이다. 접히는 상자 밖에 두면
        # 접어도 길이가 그대로다.
        start = self.app.index("var body =")
        body = self.app[start:self.app.index("return '<article class=\"doc\"", start)]
        self.assertIn('class="doc-sec"', body)
        self.assertIn('counts.push("소제목 "', self.app)

    def test_mobile_clamps_the_overview(self):
        # 개요만 12개여도 8화면이라 세 줄로 줄인다.
        self.assertIn("-webkit-line-clamp: 3", self.mobile)

    def test_toggle_says_what_is_inside_before_you_open_it(self):
        # 열어봐야 아는 상자는 안 열어보게 된다.
        self.assertIn('class="doc-toggle-hint"', self.app)
        for label in ("결과물 ", "링크 "):
            with self.subTest(label=label):
                self.assertIn('counts.push("%s"' % label, self.app)

    def test_toggle_hint_does_not_repeat_the_card_header(self):
        """주제 개수는 세지 않는다 — doc-meta 가 위에서 이미 "N개 주제" 를 적는다.

        검사 범위를 '자세히 보기' 힌트를 만드는 대목으로 좁힌다. 파일 전체를 보면
        결과물 버튼의 '주제 3 · 언급 3' 같은 다른 자리의 표기까지 걸린다.
        """
        self.assertIn('개 메시지 · " +\n        (d.threads || []).length + "개 주제', self.app)
        start = self.app.index("var counts = [];")
        hint = self.app[start:self.app.index("var body =", start)]
        self.assertNotIn('counts.push("주제 ', hint)

    def test_toggle_is_an_accessible_disclosure(self):
        self.assertIn('aria-expanded="false"', self.app)
        self.assertIn('aria-controls="docbody-', self.app)
        self.assertIn('class="doc-body" id="docbody-', self.app)
        self.assertIn("function setDocOpen(", self.app)
        self.assertIn('btn.setAttribute("aria-expanded", open ? "true" : "false")', self.app)
        self.assertIn('open ? "접기" : "자세히 보기"', self.app)

    def test_category_shortcut_opens_the_card_it_jumps_to(self):
        # 골라서 찾아간 주제가 닫힌 채면 "눌렀는데 아무것도 없네" 가 된다.
        goto = self.app.index('data-goto"))')
        self.assertIn("setDocOpen(t, true)", self.app[goto:goto + 400])

    def test_tap_target_stays_reachable(self):
        block = self.css[self.css.index(".doc-toggle {"):]
        self.assertIn("min-height: 44px", block[:400])

    def test_category_bar_lies_down_instead_of_disappearing(self):
        """카테고리 바는 눕히되 없애지 않는다.

        12개가 여러 줄로 접혀 426px 를 먹었다. 다만 카드를 접어 둔 이상 이 바가
        주제로 가는 유일한 길이라, 숨기면 접힌 카드를 열 방법이 사라진다.
        """
        self.assertIn(".cat-nav { flex-wrap: nowrap; overflow-x: auto;", self.mobile)
        # 칩은 button 이었다가 a(.cat-nav-item)가 됐다 — 주제별로 건넬 주소가
        # 있어야 해서다(2026-08-27). 이름이 무엇이든 **줄지 않아야** 한다.
        self.assertIn(".cat-nav button, .cat-nav-item { flex: 0 0 auto;", self.mobile)
        # 숨기지 않았는지.
        self.assertNotIn(".cat-nav { display: none", self.mobile)

    def test_category_chips_are_real_links(self):
        """골라가기 칩과 주제 제목은 주소를 가진 링크다.

        예전에는 페이지 안에서 자리를 옮기기만 해서 "저 주제 봐"라고 건넬 주소가
        없었다. 눌러서 가는 것과 링크로 건네는 것은 다른 일이다.
        """
        self.assertIn('href="/summary?cat=', self.app)
        self.assertIn("cat-nav-item", self.css)
        self.assertIn(".doc-title .doc-link", self.css)
        # 제목이 링크 색으로 물들면 문서가 아니라 목록처럼 읽힌다.
        self.assertIn(".doc-title .doc-link { color: inherit;", self.css)

    def test_hero_art_steps_aside_on_mobile_only(self):
        # 장식이라 alt 가 비어 있다 — 빼도 읽는 데 잃는 것이 없다. 데스크톱은 그대로.
        self.assertIn(".archive-welcome__art { display: none; }", self.mobile)
        before_mobile = self.css[:self.css.index("@media (max-width: 760px)")]
        self.assertIn(".archive-welcome__art", before_mobile)


class UiGateContractTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.boot = (ROOT / "web" / "boot.js").read_text(encoding="utf-8")

    def test_gate_states_share_semantic_classes(self):
        for class_name in ("gate-state", "gate-copy", "gate-actions", "gate-progress"):
            self.assertIn(class_name, self.boot)

    def test_gate_copy_explains_privacy_and_next_step(self):
        self.assertIn("회원 전용으로 보호", self.boot)
        self.assertIn("신청을 잘 받았어요", self.boot)
        self.assertIn("관리자가 확인", self.boot)


class UiViewContractTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.app = front_end_js()

    def test_summary_opens_with_archive_welcome(self):
        self.assertIn("archive-welcome", self.app)
        self.assertIn("함께 나눈 이야기를", self.app)

    def test_core_views_share_a_kind_empty_state(self):
        self.assertIn("function emptyState(", self.app)
        self.assertGreaterEqual(self.app.count("emptyState("), 5)


class UiSafetyContractTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.app = front_end_js()

    def test_risky_actions_use_the_shared_dialog(self):
        self.assertNotIn("window.confirm", self.app)
        self.assertIn("function confirmAction(", self.app)

    def test_mine_explains_the_per_message_exclusion_keyword(self):
        """'내 글 관리'가 [제외] 를 알려주고, 소급되지 않는다는 단서를 같이 준다.

        단서가 빠지면 이미 보낸 글도 빠지는 줄 알게 된다 — 안 빠진 걸 나중에 알게
        되는 쪽이 아예 모르는 것보다 나쁘다. 규칙은 scripts/collection_policy.py.
        """
        self.assertIn("[제외]", self.app)
        self.assertIn("［제외］", self.app)  # 전각. 모바일 자판에서 섞여 들어온다
        self.assertIn("앞으로 보내는 글에만", self.app)
        self.assertIn("mine-keyword", self.app)

    def test_exclusion_keyword_shown_matches_the_collector(self):
        """화면에 적은 단어가 실제 수집 규칙과 같아야 한다."""
        policy = (ROOT / "scripts" / "collection_policy.py").read_text(encoding="utf-8")
        keywords = re.findall(r'"(\[?［?제외\]?］?)"', policy)
        self.assertTrue(keywords)
        for keyword in set(keywords):
            with self.subTest(keyword=keyword):
                self.assertIn(keyword, self.app)

    def test_collection_choices_use_plain_honest_labels(self):
        for label in ("함께 공개", "발행하지 않기", "수집 중단"):
            self.assertIn(label, self.app)
        self.assertIn("관리자에게는 운영 원본이 남습니다", self.app)


class UiArtworkContractTests(unittest.TestCase):
    def test_production_art_exists_within_size_budgets(self):
        art = ROOT / "web" / "art"
        budgets = {
            "archive-hero.webp": 250 * 1024,
            "state-pending.webp": 80 * 1024,
            "state-empty.webp": 80 * 1024,
            "state-search.webp": 80 * 1024,
        }
        for name, budget in budgets.items():
            with self.subTest(name=name):
                path = art / name
                self.assertTrue(path.is_file())
                self.assertLessEqual(path.stat().st_size, budget)


class SummaryNavAndFacetContractTests(unittest.TestCase):
    """첫 화면이 무엇으로 나뉘어 보이는가.

    세 가지가 여기서 갈라질 수 있다.

    · 묶음 라벨을 화면에 하드코딩하면 온톨로지 원본이 둘이 된다
    · 묶음에 없는 분류(`PROVISIONAL_CATEGORIES`)를 빠뜨리면 그 입구가 사라진다
    · 갈래 접힘 안에 '10개 + 더보기'를 또 겹치면 몇 번 눌러야 다 보이는지 알 수 없다
    """

    @classmethod
    def setUpClass(cls):
        cls.app = front_end_js()
        cls.css = (ROOT / "web" / "styles.css").read_text(encoding="utf-8")

    def test_group_labels_come_from_the_published_data(self):
        self.assertIn("(ctx.data().A || {}).groups", self.app)
        from scripts import ontology
        for g in ontology.CATEGORY_GROUPS:
            self.assertNotIn(g["label"], self.app,
                             "묶음 라벨 '%s' 가 화면에 박혀 있다" % g["label"])

    def test_a_category_in_no_group_still_gets_an_entrance(self):
        self.assertIn("return !placed[c.id];", self.app)

    def test_a_missing_group_table_falls_back_to_one_flat_row(self):
        # 옛 발행본에는 groups 가 없다. 화면이 비는 것보다 평평한 줄이 낫다.
        self.assertIn('html.push(\'<div class="cat-nav">\' + cats.map(navItem)', self.app)

    def test_the_facet_fold_is_the_only_fold(self):
        start = self.app.index("if (facets.length) {")
        block = self.app[start:self.app.index("} else {", start)]
        self.assertIn("facet-fold", block)
        self.assertNotIn("개 더</summary>", block,
                         "갈래 안에 '더보기' 를 또 겹쳤다 — 접힘이 두 층이 된다")

    def test_the_facet_fold_is_drawn_open_and_closed_only_on_narrow_screens(self):
        """반대로 두면 폭을 아직 모르는 첫 그림에서 목록이 통째로 사라진다.

        실측: 그린 직후에 `matchMedia` 로 재면 창이 아직 자리를 안 잡아 폭이 0 이고,
        데스크톱에서도 갈래가 전부 접힌 채로 나왔다.
        """
        self.assertIn('class="more-fold facet-fold" open>', self.app)
        self.assertIn("function syncFacetFolds(", self.app)
        self.assertIn('window.matchMedia("(min-width: 761px)")', self.app)
        self.assertIn("if (!window.innerWidth) return;", self.app)
        self.assertIn("window.requestAnimationFrame(apply)", self.app)

    def test_a_fold_the_reader_opened_is_left_alone(self):
        self.assertIn('d.getAttribute("data-touched")', self.app)
        self.assertIn('if (!syncingFolds) d.setAttribute("data-touched", "1")', self.app)

    def test_the_facet_summary_says_what_and_how_many(self):
        self.assertIn('esc(f.label) + " · " + rows.length', self.app)

    def test_the_card_says_when_the_prose_was_tidied(self):
        self.assertIn("function tidiedAt(", self.app)
        self.assertIn('" · 정리 "', self.app)
        self.assertIn('" · 그 뒤 +"', self.app,
                      "정리 뒤 늘어난 주제를 안 적으면 낡음이 화면에서 안 보인다")

    def test_digest_sections_are_drawn_under_the_overview(self):
        self.assertIn('class="doc-sec"', self.app)
        self.assertIn("(d.sections || []).map", self.app)
        self.assertIn(".doc-sec {", self.css)
        self.assertIn(".doc-sec-body {", self.css)

    def test_the_group_nav_has_a_style_of_its_own(self):
        self.assertIn(".cat-nav-groups {", self.css)
        self.assertIn(".cat-nav-group h3 {", self.css)


class GraphEvidenceContractTests(unittest.TestCase):
    """관계망에서 근거로 되짚는 길.

    관계망은 이 아카이브에서 유일하게 되짚을 수 없는 층이었다. 길을 냈으니
    두 가지가 갈라지지 않게 묶어 둔다.

    · 근거가 없는 관계에 단추를 내면 눌러서 빈 목록이 나온다 — 고장으로 보인다
    · 그렇다고 관계 자체를 감추면 '관계가 없다' 와 '근거를 못 찾았다' 가 같아진다
    """

    @classmethod
    def setUpClass(cls):
        cls.app = front_end_js()
        cls.css = (ROOT / "web" / "styles.css").read_text(encoding="utf-8")

    def test_the_panel_reads_the_published_thread_ids(self):
        self.assertIn("e.evidence_threads", self.app)
        self.assertNotIn("e.evidence ", self.app,
                         "발행본에는 message id 가 없다")

    def test_no_button_without_evidence_but_the_relation_still_shows(self):
        start = self.app.index("function relationRows(")
        block = self.app[start:self.app.index("\n    function fillNodePanel(", start)]
        self.assertIn("if (!r.ids.length)", block)
        self.assertIn("근거 없음", block)
        self.assertIn("np-rel-go", block)
        # 근거 없는 줄에는 단추가 없다 — 그 분기 안에 단추 클래스가 없어야 한다
        none_branch = block[block.index("if (!r.ids.length)"):]
        none_branch = none_branch[:none_branch.index("return '<div class=\"np-rel-row\">")]
        self.assertNotIn("np-rel-go", none_branch)

    def test_the_button_goes_to_the_threads(self):
        self.assertIn("pickThreads = ctx.pickThreads", self.app)
        self.assertIn('pickThreads(ids, b.getAttribute("data-label"), "subject")',
                      self.app)
        self.assertIn("pickThreads: pickThreads", self.app,
                      "app.js 가 관계망 화면에 pickThreads 를 넘겨야 한다")

    def test_relations_with_evidence_come_first(self):
        self.assertIn("b.ids.length - a.ids.length", self.app)

    def test_the_rule_name_is_shown_so_a_reader_can_judge(self):
        self.assertIn("r.by", self.app)

    def test_the_section_has_a_style_of_its_own(self):
        for sel in (".node-panel .np-rel {", ".node-panel .np-rel-row {",
                    ".node-panel .np-rel-go {", ".node-panel .np-rel-no {"):
            with self.subTest(sel=sel):
                self.assertIn(sel, self.css)

    def test_a_long_relation_list_can_be_reached(self):
        """관계 15개인 주제에서 여덟째 아래가 잘려 아예 닿을 수 없었다
        (실측 2026-09-05). .graph-wrap 이 overflow:hidden 이라 패널이 그 칸보다
        길어진 만큼은 화면 밖도 아니고 그냥 없는 것이 된다.

        패널을 칸 안에 가두고, 넘치는 것은 관계 목록만 굴린다. 패널째 굴리면
        닫기(✕)가 위로 사라진다 — 그래서 굴리는 것은 목록이어야 한다.
        """
        panel = self.css[self.css.index(".node-panel { position:"):]
        panel = panel[:panel.index(".node-panel h4")]
        self.assertIn("max-height: calc(100% - 66px)", panel)
        self.assertIn("flex-direction: column", panel)
        self.assertIn(".node-panel.on { display: flex; }", panel)
        self.assertIn("#npBody {", panel)
        # 사이 칸이 줄어들 수 있어야 안쪽이 굴러간다
        self.assertIn("min-height: 0", panel)
        rel = self.css[self.css.index(".node-panel .np-rel {"):]
        rel = rel[:rel.index(".node-panel .np-rel-row")]
        self.assertIn("overflow-y: auto", rel)
        self.assertIn("min-height: 0", rel)
        # 머리글은 굴러도 붙어 있고, 위 여백을 제 것으로 가져 그 틈으로 줄이 비치지 않는다
        self.assertIn("position: sticky", rel)
        self.assertNotIn(".node-panel .np-rel { margin-top: 14px; border-top: 1px solid var(--line); padding-top: 10px;", self.css)


class GraphLabelContractTests(unittest.TestCase):
    """분류 이름 열둘은 늘 떠 있다 — 읽히지 않으면 관계망의 지도가 없는 셈이다."""

    @classmethod
    def setUpClass(cls):
        cls.graph = (ROOT / "web" / "graph.js").read_text(encoding="utf-8")
        cls.css = (ROOT / "web" / "styles.css").read_text(encoding="utf-8")

    def test_labels_are_drawn_above_every_node(self):
        """노드 안에 넣으면 뒤에 그려진 노드가 글자를 덮는다 — 테두리를 둘러도
        소용없다(실측 2026-09-05: '인프라·클라우드·하드웨어' 의 한 글자가 가려졌다).
        """
        self.assertIn("var gLabels = svg(\"g\");", self.graph)
        self.assertIn("vp.appendChild(gEdges); vp.appendChild(gNodes); "
                      "vp.appendChild(gLabels);", self.graph)
        self.assertIn("gLabels.appendChild(tx);", self.graph)

    def test_labels_carry_a_halo(self):
        """관계선과 노드 위에 그대로 얹히면 글자가 무늬에 묻힌다."""
        # 선택자가 이름의 실제 자리와 맞아야 한다 — `.gnode` 자손으로 두면
        # 규칙이 통째로 안 먹고 검정 기본값으로 떨어진다(실측 2026-09-05).
        self.assertNotIn(".gnode text.topic-label", self.css)
        rule = self.css[self.css.index("#graphSvg text.topic-label {"):]
        rule = rule[:rule.index("}")]
        self.assertIn("paint-order: stroke", rule)
        self.assertIn("stroke: var(--surface)", rule)

    def test_labels_step_aside_instead_of_overlapping(self):
        self.assertIn("function placeTopicLabels()", self.graph)
        self.assertIn("placeTopicLabels();", self.graph)

    def test_the_label_box_is_measured_not_guessed(self):
        """어림으로 잡았더니 높이를 15px 로 봤는데 실측은 23px 이었다 — 그만큼
        상자가 작아 '안 겹친다' 고 판정하고는 화면에서 겹쳤다.
        """
        self.assertIn("getBBox()", self.graph)
        self.assertIn("n._lbox", self.graph)

    def test_a_hidden_category_hides_its_name(self):
        """이름이 딴 층에 있으니 노드를 숨기는 것만으로는 안 사라진다."""
        block = self.graph[self.graph.index("function placeTopicLabels()"):]
        block = block[:block.index("function draw()")]
        self.assertIn("shown(n)", block)
        self.assertIn('style.display = on ? "" : "none"', block)


class FirebaseHostingContractTests(unittest.TestCase):
    def test_hosting_enables_oauth_popup_opener_compatibility(self):
        config = json.loads((ROOT / "firebase.json").read_text(encoding="utf-8"))
        for hosting in config["hosting"]:
            with self.subTest(site=hosting["site"]):
                headers = [
                    header
                    for rule in hosting.get("headers", [])
                    for header in rule.get("headers", [])
                ]
                self.assertIn(
                    {
                        "key": "Cross-Origin-Opener-Policy",
                        "value": "same-origin-allow-popups",
                    },
                    headers,
                )

    def test_shells_load_noto_sans_korean_and_use_icon_only_theme_action(self):
        for name in ("index.html", "index.hosting.html"):
            with self.subTest(name=name):
                source = (ROOT / "web" / name).read_text(encoding="utf-8")
                self.assertIn("fonts.googleapis.com/css2?family=Noto+Sans+KR", source)
                self.assertIn('aria-label="다크 모드로 전환"></button>', source)
                self.assertNotIn(">다크 모드</button>", source)


class ClaimSimilarNameContractTests(unittest.TestCase):
    """열람 신청 이름이 대화명과 조금 다를 때 관리 화면이 알아보는가(2026-10-27).

    신청서에는 '홍길동' 이라 적고 대화명은 '홍길동🌳(gildong)' 인 사람이 방에서
    인사까지 했는데 '× 명단에 없음' 으로 나왔다. 로컬 도구(approve_claims.js)는
    이미 '비슷한 이름' 을 알려 주고 있었고 웹만 몰랐다.
    """

    @classmethod
    def setUpClass(cls):
        cls.admin = (ROOT / "web" / "admin.js").read_text(encoding="utf-8")

    def test_similar_participant_is_found_and_preselected(self):
        row = fn_body(self.admin, "adminClaimRow")
        self.assertIn("similarParticipants(c.nickname, parts)", row)
        self.assertIn("participantSelect(preset,", row)

    def test_same_rule_as_the_local_tool(self):
        # 부분 문자열 양방향 — 한쪽만 바꾸면 웹과 로컬 도구가 다른 답을 한다
        body = fn_body(self.admin, "similarParticipants")
        self.assertIn("(known.indexOf(n) !== -1 || n.indexOf(known) !== -1)", body)
        tool = (ROOT / "scripts" / "approve_claims.js").read_text(encoding="utf-8")
        self.assertIn("known.includes(n) || n.includes(known)", tool)

    def test_similar_name_behaves(self):
        """진짜로 불러 본다 — 가짜 이름으로(이 저장소는 공개다)."""
        import shutil
        import subprocess
        node = shutil.which("node")
        if not node:
            self.skipTest("node 가 없습니다")
        body = fn_body(self.admin, "similarParticipants")
        script = (
            "const f = new Function('return ' + process.argv[1])();"
            "const parts = {'홍길동🌳(gildong)': {}, '김철수': {}, '홍': {}};"
            "console.log(JSON.stringify([f('홍길동', parts), f('홍', parts), f('', parts),"
            " f('김철수', parts)]));"
        )
        out = subprocess.run([node, "-e", script, body], capture_output=True,
                             text=True, encoding="utf-8", check=True).stdout
        self.assertEqual(json.loads(out),
                         [["홍길동🌳(gildong)"], [], [], []])


class GraphDragContractTests(unittest.TestCase):
    """관계망에서 끌어다 놓은 노드가 출렁이지 않게 하는 뼈대(2026-10-25).

    놓는 순간 고정을 풀었더니 노드가 놓은 자리에서 395px 까지 되튀며 4초 동안
    방향을 일곱 번 바꿨다. 그리고 식는 속도가 프레임 수에 묶여 있어 화면 전체가
    7초 넘게 흘렀다.
    """

    @classmethod
    def setUpClass(cls):
        cls.graph = (ROOT / "web" / "graph.js").read_text(encoding="utf-8")

    def test_dropped_node_stays_where_it_was_put(self):
        self.assertIn("drag.node.pinned = true", self.graph)
        # 두 번 누르면 풀 수 있어야 한다 — 놓아 둔 것을 되돌릴 길이 없으면 안 된다
        self.assertIn('addEventListener("dblclick"', self.graph)

    def test_handling_uses_calmer_physics_than_first_layout(self):
        self.assertIn("DRAG_FRICTION", self.graph)
        self.assertIn("MAX_STEP", self.graph)
        self.assertIn("(interactive && !drag) ? 0.94 : 0.99", self.graph)


class PhotoAltContractTests(unittest.TestCase):
    """대화 사진에는 대체 텍스트가 있어야 한다(2026-10-25).

    갤러리 419장이 alt="" 였다. 누르면 크게 열리는 사진이라 화면 낭독기는 이름
    없는 단추를 줄줄이 읽었다. 무엇이 찍혔는지는 모르니 누가 언제 올렸는지를
    적는다. 꾸밈 그림(첫 화면 일러스트·빈 화면 그림)은 비워 두는 것이 맞다.
    """

    @classmethod
    def setUpClass(cls):
        cls.web = ROOT / "web"

    def read(self, name):
        return (self.web / name).read_text(encoding="utf-8")

    def test_photo_views_never_leave_alt_empty(self):
        for name in ("gallery.js", "timeline.js", "mine.js"):
            with self.subTest(file=name):
                self.assertNotIn('alt=""', self.read(name),
                                 "%s 에 빈 대체 텍스트가 남았습니다" % name)

    def test_lightbox_takes_the_alt_of_the_photo_it_opens(self):
        self.assertIn("el.lightboxImg.alt = img.alt", self.read("gallery.js"))


class KeyboardAccessContractTests(unittest.TestCase):
    """관계망·갤러리·라이트박스는 마우스 없이도 쓸 수 있어야 한다. (2026-11-11)

    외부 평가에서 셋 다 키보드로는 닿을 수 없다고 지적받았다 — 관계망 노드는
    포인터 이벤트뿐, 갤러리 사진·날짜 줄은 <img>·<figcaption> 에 클릭만, 라이트박스는
    대화상자 역할도 포커스 이동도 없었다. 리팩터링으로 조용히 빠지지 않게 본다.
    """

    @staticmethod
    def read(name):
        return (ROOT / "web" / name).read_text(encoding="utf-8")

    def test_graph_nodes_are_focusable_buttons_with_names(self):
        src = self.read("graph.js")
        node = src[src.index('var g = svg("g", { class: "gnode"'):][:300]
        self.assertIn('tabindex: "0"', node)
        self.assertIn('role: "button"', node)
        self.assertIn('"aria-label"', node)

    def test_graph_nodes_open_with_enter_and_space(self):
        src = self.read("graph.js")
        bind = src[src.index("function bindNode(n)"):]
        bind = bind[:bind.index("function highlight(")]
        self.assertIn('"keydown"', bind)
        self.assertIn('ev.key === "Enter" || ev.key === " "', bind)
        self.assertIn("toggleSelect(n, { keyboard: true })", bind)
        self.assertIn('"focus"', bind)

    def test_keyboard_selection_moves_focus_into_the_panel_and_back(self):
        src = self.read("graph-view.js")
        self.assertIn('aria-label="노드 자세히 닫기"', src)
        self.assertIn("how.keyboard", src)
        self.assertIn("panel.focus()", src)
        self.assertIn("openedFrom.focus()", src)

    def test_gallery_items_are_reachable_by_keyboard(self):
        src = self.read("gallery.js")
        helper = src[src.index("function activatable("):][:600]
        self.assertIn('setAttribute("tabindex", "0")', helper)
        self.assertIn('setAttribute("role", "button")', helper)
        self.assertIn('e.key === "Enter" || e.key === " "', helper)
        self.assertIn("activatable(img,", src)
        self.assertIn("activatable(cap,", src)

    def test_summary_thread_lines_are_keyboard_links(self):
        src = self.read("summary.js")
        self.assertEqual(src.count('class="thread-line'), 2)
        self.assertEqual(src.count('role="link" tabindex="0" data-start='), 2)
        bind = src[src.index('querySelectorAll(".thread-line")'):][:400]
        self.assertIn("b.onkeydown", bind)
        self.assertIn('e.key === "Enter"', bind)

    def test_lightbox_is_a_modal_dialog(self):
        for name in ("index.hosting.html", "index.html"):
            html = self.read(name)
            tag = html[html.index('id="lightbox"') - 30:][:200]
            self.assertIn('role="dialog"', tag, name)
            self.assertIn('aria-modal="true"', tag, name)
        gal = self.read("gallery.js")
        self.assertIn("focusLightbox(img)", gal)
        self.assertIn("lightboxReturn.focus()", gal)
        app = self.read("app.js")
        self.assertIn('e.key === "Tab" && el.lightbox.classList.contains("on")', app)


class GraphSettleSpeedContractTests(unittest.TestCase):
    """관계망의 밀어내기 계산은 숫자 배열에서 한다. (2026-11-11)

    노드 객체에서 직접 계산하던 동안 관계망을 열 때마다 화면이 3~4초 멈췄다
    (노드 301개 · 실측 4,734ms → 363ms). 배치가 바뀌지 않게 더하는 차례도 예전과
    같아야 한다 — 따로 모아 한꺼번에 더하면 노드가 수백 px 옮겨 앉는다.
    """

    def test_repulsion_runs_on_typed_arrays_in_the_original_order(self):
        src = (ROOT / "web" / "graph.js").read_text(encoding="utf-8")
        body = src[src.index("function tick()"):]
        body = body[:body.index("edges.forEach")]
        self.assertIn("new Float64Array(nodes.length)", src)
        self.assertIn("VX[i] += fx; VY[i] += fy; VX[j] -= fx; VY[j] -= fy;", body)
        self.assertNotIn("a.vx += fx", body)


class GraphLegendEscapeContractTests(unittest.TestCase):
    """관계망 범례의 분류 이름은 글자(textContent)로 넣는다. (2026-11-11)"""

    def test_legend_label_is_not_concatenated_into_inner_html(self):
        src = (ROOT / "web" / "graph.js").read_text(encoding="utf-8")
        legend = src[src.index("cats.forEach(function (c) {"):]
        legend = legend[:legend.index("toolbar.appendChild(legend)")]
        code = " ".join(ln for ln in legend.splitlines() if not ln.strip().startswith("//"))
        self.assertNotIn("innerHTML", code)
        self.assertIn("createTextNode(opts.catLabel[c] || c)", legend)


class RefactorLeftoverTests(unittest.TestCase):
    """화면 파일을 떼어낼 때의 일괄 바꾸기가 남긴 자국.

    `A` → `ctx.data().A` 를 통째로 바꾸다 정규식 안 `[A-Za-z0-9_-]` 까지
    `[ctx.data().A-Za-z0-9_-]` 로 바뀌어 있었다(timeline.js 보고서 내려받기,
    2026-11-11 외부 평가에서 발견). 같은 꼴이 다시 생기지 않게 본다.
    """

    def test_no_ctx_data_inside_regex_character_class(self):
        for path in sorted((ROOT / "web").glob("*.js")):
            src = path.read_text(encoding="utf-8")
            self.assertNotIn("[ctx.data()", src, path.name)

    def test_report_download_names_videos_as_videos(self):
        src = (ROOT / "web" / "timeline.js").read_text(encoding="utf-8")
        body = src[src.index("function downloadReport"):][:2500]
        self.assertIn('m.kind === "video"', body)
        self.assertIn("🎬 동영상", body)

    def test_every_css_variable_used_is_defined(self):
        """정의 안 된 변수를 쓰면 조용히 비어 버린다 — `var(--card)` 가 그랬다.
        태그 상단 고정 막대의 배경이 투명해져 아래 글자와 겹쳤다."""
        css = (ROOT / "web" / "styles.css").read_text(encoding="utf-8")
        defined = set(re.findall(r"(--[A-Za-z0-9-]+)\s*:", css))
        for name in ("index.hosting.html", "index.html"):
            p = ROOT / "web" / name
            if p.exists():
                defined |= set(re.findall(r"(--[A-Za-z0-9-]+)\s*:", p.read_text(encoding="utf-8")))
        # JS 가 넣는 것(style.setProperty, 인라인 style="--c:...")도 정의로 친다
        js = front_end_js()
        defined |= set(re.findall(r"setProperty\(\s*[\"'](--[A-Za-z0-9-]+)", js))
        defined |= set(re.findall(r"[\"';](--[A-Za-z0-9-]+):", js))
        used = set(re.findall(r"var\(\s*(--[A-Za-z0-9-]+)\s*\)", css))
        self.assertEqual(sorted(used - defined), [])


if __name__ == "__main__":
    unittest.main()

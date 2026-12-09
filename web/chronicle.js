/* ============ 2026 우리의 이야기 · 연말 3D 크리스마스전 (web/chronicle.js) ============
 *
 * 기존 「우리의 기록」 웹앱 안에 통합되는 방 멤버 전용 풀스크린 3D 인터랙티브 연대기.
 * - 대화 내용·참여자 이름은 코드에 한 글자도 하드코딩하지 않는다.
 *   로그인 후 로드되는 window.ARCHIVE (ctx.data()) 에서 모든 수치·분기점·앱·인용구를 계산한다.
 * - 6막 구조:
 *     1막: 첫 불씨 (2025.08)
 *     2막: 성장의 파도 (월별 25 -> 1,300 인터랙티브 그래프 + 대표 사건)
 *     3막: 현장의 손으로 만든 도구들 (앱 뒤집기 카드)
 *     4막: 우리를 잇는 별자리 + 로그인한 '나의 2026 발자취' 개인 카드
 *     5막: 함께 웃고 설렜던 말들 (보고서 인용구 카드)
 *     6막: 2027 희망의 3D 공유 크리스마스 트리 (Firestore yearEndWishes 실시간 연동)
 */
(function () {
  "use strict";

  var LOCAL_WISH_KEY = "archive-chronicle-local-wishes-v1";

  var ACT_META = [
    { id: "spark",         num: "01", short: "첫 불씨" },
    { id: "wave",          num: "02", short: "성장의 파도" },
    { id: "tools",         num: "03", short: "직접 만든 도구" },
    { id: "constellation", num: "04", short: "별자리와 나" },
    { id: "voices",        num: "05", short: "함께한 말들" },
    { id: "tree",          num: "06", short: "2027 트리" },
  ];

  var ORNAMENTS = [
    { key: "gold",       label: "황금 방울",    symbol: "●", color: "#f4c76b" },
    { key: "terracotta", label: "테라코타 구슬", symbol: "●", color: "#df8b6d" },
    { key: "sage",       label: "솔잎 장식",    symbol: "◆", color: "#9cae8c" },
    { key: "star",       label: "빛나는 별",    symbol: "★", color: "#fff0b8" },
    { key: "snow",       label: "겨울 눈꽃",    symbol: "❄", color: "#dbeafe" },
  ];

  var WISH_PRESETS = [
    "당사자와 눈 맞추는 시간이 더 넉넉해지길",
    "반복 행정은 도구에게, 온기는 현장으로",
    "안전하고 윤리적인 사회복지 AI를 함께",
    "서로의 실험과 실패를 응원하는 2027년",
  ];

  function daysBetween(startStr, endStr) {
    if (!startStr || !endStr) return 0;
    var a = new Date(startStr + "T00:00:00");
    var b = new Date(endStr + "T00:00:00");
    if (isNaN(a.getTime()) || isNaN(b.getTime())) return 0;
    return Math.max(1, Math.round((b - a) / 86400000) + 1);
  }

  function fmtMonthKo(ym) {
    if (!ym || ym.length < 7) return ym || "";
    return ym.slice(0, 4) + "년 " + parseInt(ym.slice(5, 7), 10) + "월";
  }

  function fmtDateKo(d) {
    if (!d || d.length < 10) return d || "";
    return d.slice(0, 4) + ". " + parseInt(d.slice(5, 7), 10) + ". " + parseInt(d.slice(8, 10), 10);
  }

  /** 한 달을 다 채우지 못한 달의 범위: '8월 20일~31일', '12월 1일까지' */
  function partialRangeKo(pt) {
    if (!pt) return "";
    if (pt.from === pt.to) return pt.month + "월 " + pt.from + "일 하루";
    if (pt.from > 1) return pt.month + "월 " + pt.from + "일~" + pt.to + "일";
    return pt.month + "월 " + pt.to + "일까지";
  }

  function fmtNum(n) {
    return Number(n || 0).toLocaleString("ko-KR");
  }

  function ornamentOf(key) {
    for (var i = 0; i < ORNAMENTS.length; i++) {
      if (ORNAMENTS[i].key === key) return ORNAMENTS[i];
    }
    return ORNAMENTS[0];
  }

  /** 새 탭으로 타임라인 열기 (호스팅: /timeline?..., 로컬 file://: #/timeline?...) */
  function openTimelineTab(queryStr) {
    var url = location.protocol === "file:"
      ? location.href.split("#")[0].split("?")[0] + "#/timeline" + queryStr
      : "/timeline" + queryStr;
    window.open(url, "_blank", "noopener");
  }

  /** 기념 카드 바탕 그림(1080x1350, 글자 없음). agy 그림 도구로 그린 수채화풍 트리(2026-12-09).
   *  눌렀을 때 바로 저장되도록 6막을 열 때 미리 받아 둔다 — 아직 못 받았으면 예전처럼 코드로 그린다. */
  var WISH_CARD_ART_SRC = "art/wishcard-bg.webp";
  var wishCardArt = null;
  function preloadWishCardArt() {
    if (wishCardArt || typeof Image === "undefined") return;
    wishCardArt = new Image();
    wishCardArt.decoding = "async";
    wishCardArt.src = WISH_CARD_ART_SRC;
  }
  function wishCardArtReady() {
    return !!(wishCardArt && wishCardArt.complete && wishCardArt.naturalWidth);
  }

  /** 2027 희망 오너먼트 기념 카드 PNG 다운로드 (1080x1350 카톡 공유용) */
  function downloadWishCardPng(wish, chatRoom) {
    var c = document.createElement("canvas");
    c.width = 1080; c.height = 1350;
    var ctx = c.getContext("2d");
    if (!ctx) return;

    // 바탕 그림이 있으면 그 트리를 쓰고, 글은 트리 아래로 조금 내린다
    var art = wishCardArtReady();
    var dy = art ? 80 : 0;
    var maxLines = art ? 4 : 5;
    if (art) {
      ctx.drawImage(wishCardArt, 0, 0, 1080, 1350);
    } else {
    // 1) 따뜻한 겨울밤 그라데이션
    var bg = ctx.createLinearGradient(0, 0, 0, 1350);
    bg.addColorStop(0, "#14100d");
    bg.addColorStop(0.55, "#1f1713");
    bg.addColorStop(1, "#121d17");
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, 1080, 1350);

    // 은은한 후광
    var glow = ctx.createRadialGradient(540, 440, 20, 540, 440, 420);
    glow.addColorStop(0, "rgba(244, 199, 107, 0.24)");
    glow.addColorStop(0.6, "rgba(223, 139, 109, 0.08)");
    glow.addColorStop(1, "rgba(0, 0, 0, 0)");
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, 1080, 1350);

    // 2) 눈송이·별빛 배경
    for (var s = 0; s < 110; s++) {
      var sx = ((s * 173 + 47) % 1040) + 20;
      var sy = ((s * 269 + 83) % 1300) + 25;
      var sr = (s % 4 === 0) ? 3.2 : 1.7;
      ctx.fillStyle = s % 5 === 0 ? "rgba(244,199,107,0.65)" : "rgba(255,248,236,0.42)";
      ctx.beginPath(); ctx.arc(sx, sy, sr, 0, Math.PI * 2); ctx.fill();
    }
    }

    // 3) 카드 테두리
    ctx.strokeStyle = "rgba(244, 199, 107, 0.34)";
    ctx.lineWidth = 2;
    ctx.strokeRect(52, 52, 976, 1246);

    // 4) 상단 문구
    ctx.textAlign = "center";
    ctx.fillStyle = "#f4c76b";
    ctx.font = '800 24px "Noto Sans KR", sans-serif';
    ctx.fillText("2026 우리의 기록 · 2027 희망의 크리스마스 트리", 540, 132);

    // 5) 미니멀 빛나는 크리스마스 트리 일러스트(바탕 그림이 없을 때만)
    for (var k = 0; !art && k < 210; k++) {
      var u = k / 210;
      var ang = u * Math.PI * 16;
      var rad = (1 - u) * 195;
      var px = 540 + Math.cos(ang) * rad;
      var py = 650 - u * 410;
      ctx.fillStyle = k % 9 === 0 ? "#f4c76b" : (k % 13 === 0 ? "#df8b6d" : "#86aa7d");
      ctx.beginPath();
      ctx.arc(px, py, k % 9 === 0 ? 4.8 : 3.2, 0, Math.PI * 2);
      ctx.fill();
    }
    // 꼭대기 별
    if (!art) {
      ctx.fillStyle = "#fff3c4";
      ctx.font = '900 54px "Noto Sans KR", sans-serif';
      ctx.fillText("★", 540, 232);
    }

    // 6) 오너먼트 배지 + 소원 문장 (줄바꿈)
    var o = ornamentOf(wish.ornament);
    ctx.fillStyle = o.color;
    ctx.beginPath(); ctx.arc(540, 745 + dy, 28, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#1a120e";
    ctx.font = '900 26px "Noto Sans KR", sans-serif';
    ctx.fillText(o.symbol, 540, 754 + dy);

    ctx.fillStyle = "#fff9f0";
    ctx.font = '700 40px "Noto Sans KR", sans-serif';
    var text = "“" + (wish.message || "") + "”";
    var lines = [];
    var cur = "";
    for (var ci = 0; ci < text.length; ci++) {
      var ch = text[ci];
      if (ch === "\n") { lines.push(cur); cur = ""; continue; }
      if (ctx.measureText(cur + ch).width > 820) {
        lines.push(cur); cur = ch;
      } else {
        cur += ch;
      }
    }
    if (cur) lines.push(cur);
    if (lines.length > maxLines) {
      lines = lines.slice(0, maxLines);
      lines[maxLines - 1] = lines[maxLines - 1].slice(0, -1) + "…";
    }
    lines.forEach(function (ln, li) {
      ctx.fillText(ln, 540, 845 + dy + li * 62);
    });

    // 7) 작성자 & 하단 서명
    var nameY = 865 + dy + lines.length * 62 + 34;
    ctx.fillStyle = "#f4c76b";
    ctx.font = '800 32px "Noto Sans KR", sans-serif';
    ctx.fillText("— " + (wish.nickname || "멤버"), 540, Math.min(nameY, art ? 1200 : 1175));

    ctx.fillStyle = "rgba(212, 196, 178, 0.72)";
    ctx.font = '500 22px "Noto Sans KR", sans-serif';
    ctx.fillText(chatRoom || "사회복지 바이브코딩 아카이브", 540, 1246);

    var a = document.createElement("a");
    var safeNick = String(wish.nickname || "wish").replace(/[\\/:*?"<>|]/g, "_");
    a.download = "2027-희망카드-" + safeNick + ".png";
    a.href = c.toDataURL("image/png");
    a.click();
  }

  /**
   * 5막에 고정해 둔 인용구(2026-12-02 사용자가 확정한 36개, 화면 순서대로).
   * 저장소가 공개라 문장 원문 대신 지문(FNV-1a 32비트, UTF-16 단위)만 적는다.
   * 밤 갱신으로 자동 선별 결과가 바뀌어도 이 문장들이 그대로 나온다.
   * 고친 목록은 output/chronicle-quotes.html 검토표에서 다시 뽑는다.
   */
  var PINNED_QUOTES = [
    "a642cb1a", "bade8fda", "21980c06", "8d8179f2", "a31f2af3", "f89b1baa", "a4742cba", "4852f7bc",
    "4d1ffd76", "a774363b", "61c7a415", "7cd8638c", "90e26de5", "3c0f3776", "eb8f1eec", "f7c1854e",
    "2ef8710c", "b4a6f9b0", "7218b38c", "b31e7659", "c32c0189", "6b7effdf", "81e47338", "e4c98035",
    "0bd472af", "d1b128b2", "d5b785d4", "0a975126", "a01e65ab", "47876f2d", "c24395c0", "da3f0047",
    "09545959", "8191a7b4", "c87a6ba7", "dc677bce",
  ];
  // 고정 목록에서 이만큼도 못 찾으면(보고서가 대거 다시 쓰였을 때) 자동 선별로 돌아간다
  var PINNED_MIN_FOUND = 12;

  function quoteFingerprint(s) {
    var h = 0x811c9dc5;
    for (var i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 0x01000193) >>> 0;
    }
    return ("0000000" + h.toString(16)).slice(-8);
  }

  function cleanQuoteLine(ln) {
    return ln.slice(2).replace(/\*\*/g, "").replace(/`/g, "").trim();
  }

  /** 고정 목록의 인용구를 보고서에서 찾아 그 순서대로 돌려준다 */
  function pinnedQuotes(threads) {
    var want = {};
    PINNED_QUOTES.forEach(function (h, i) { want[h] = i; });
    var found = [];
    threads.forEach(function (t) {
      if (!t.report || t.category === "members") return;
      t.report.split("\n").forEach(function (raw) {
        var ln = raw.trim();
        if (ln.indexOf("> ") !== 0) return;
        var q = cleanQuoteLine(ln);
        var idx = want[quoteFingerprint(q)];
        if (idx == null || found[idx]) return;
        found[idx] = {
          score: 0,
          text: q,
          threadId: t.id,
          title: t.title || "",
          date: t.start_date || "",
          category: t.category || "",
          participants: t.participants || [],
        };
      });
    });
    return found.filter(Boolean);
  }

  /** 5막 인용구: 고정 목록이 있으면 그것을, 없거나 거의 못 찾으면 자동 선별 */
  function extractQuotes(threads) {
    var pinned = pinnedQuotes(threads);
    if (pinned.length >= PINNED_MIN_FOUND) return pinned;
    return autoQuotes(threads);
  }

  /** 보고서 마크다운에서 따뜻하고 설레는 인용구(> ...) 를 최대 40개까지 자동 선별 */
  function autoQuotes(threads) {
    var candidates = [];
    var seenText = {};
    // 마음이 실린 말(감정어)과 주제어를 나눈다. 주제어('사회복지', '현장'…)만 들어간 문장은
    // 토론 속 주장일 때가 많아서, 감정어나 웃음이 함께 있어야 '설렘의 문장'으로 고른다.
    // '좋다'는 도구 사용기('○○ 좋더라고요')에 주로 쓰여서 감정어에 넣지 않는다.
    var heartRe = /설레|희망|꿈|칭찬|응원|감사|고맙|감동|뿌듯|행복|기쁘|재밌|재미|멋지|대단|선구자|함께|여유|축하|환영|성장|도전|열심히|노하우|상상|따뜻|사랑/;
    var topicRe = /클라이언트|당사자|현장|사회복지|변화|세상/;
    // 감탄사는 그 자체로 들뜬 말. 웃음(ㅎㅎ·^^)은 감정어와 함께일 때만 가산한다.
    var funRe = /우와|헐|대박|충격|늪|일시켜|한 마리|고수|넘사벽|꿀팁/;
    var laughRe = /\^\^|ㅎㅎ|ㅋㅋ/;
    var dryRe = /전화번호|에러|오류|토큰|포트|버그|설치|복붙|결제|로그인|계정|인증키|크레딧|부가세|요금제|구독|달러|\$|만원|백원|용량|로딩|403|404|500|http|www\.|@|010-|\[object|API|SDK|JSON|CLI|HTML|CSS/i;
    // 맥락 없이 띄우면 서운하게 읽힐 수 있는 말: 한숨·아쉬움·부정·불만
    var sourRe = /ㅠ|ㅜ|🤦|😢|😭|의심|당황|없네요|없지 않|없을|없어요|안 해|안해|않|못 |못해|모르|모름|어렵|어려|한계|아니라|아닌|걱정|우려|불편|아쉽|힘들|힘드|문제|탑다운|바텀업|싫|화나|짜증|답답|인정 안|글쎄|과연|그런데|근데/;
    // 말이 덜 끝난 조각('…하다보니', '…인데')
    var fragmentRe = /(보니|는데|지만|해서|하고|면서|라서|니까|인데)[.,~…\s]*$/;

    threads.forEach(function (t) {
      if (!t.report || t.category === "members") return;
      var lines = t.report.split("\n");
      var pickedFromThread = 0;
      for (var j = 0; j < lines.length && pickedFromThread < 2; j++) {
        var ln = lines[j].trim();
        if (ln.indexOf("> ") !== 0) continue;
        var q = cleanQuoteLine(ln);
        if (q.length < 12 || q.length > 92) continue;
        if (dryRe.test(q)) continue;
        if (sourRe.test(q)) continue;
        if (fragmentRe.test(q)) continue;
        if (/^[ㅋㅎㅠㅜ.!?\s~]+$/.test(q)) continue;
        if (seenText[q]) continue;
        seenText[q] = true;
        var hasHeart = heartRe.test(q);
        var hasFun = funRe.test(q);
        if (!hasHeart && !hasFun) continue; // 주제어만 있는 주장·정보 문장은 뺀다
        var score = Math.min(14, (t.count || 0) * 0.25);
        if (hasHeart) score += 42;
        if (hasFun) score += 18;
        if (hasHeart && laughRe.test(q)) score += 6;
        if (topicRe.test(q)) score += 10;
        if (q.length >= 16 && q.length <= 64) score += 8;
        if (score < 30) continue;
        pickedFromThread++;
        candidates.push({
          score: score,
          text: q,
          threadId: t.id,
          title: t.title || "",
          date: t.start_date || "",
          category: t.category || "",
          participants: t.participants || [],
        });
      }
    });

    candidates.sort(function (a, b) { return b.score - a.score; });
    var picks = [];
    var seenMonth = {};
    // 많이 보여 주기보다 고른 말만: 최대 40개, 한 달에 몰리지 않게
    for (var i = 0; i < candidates.length && picks.length < 40; i++) {
      var c = candidates[i];
      var ym = (c.date || "").slice(0, 7);
      if ((seenMonth[ym] || 0) >= 6) continue;
      seenMonth[ym] = (seenMonth[ym] || 0) + 1;
      picks.push(c);
    }
    return picks;
  }

  /** 앱 노드들을 4가지 현장 갈래로 분류 */
  function appBucket(node) {
    var c = node.category || "";
    var lbl = (node.label || "").toLowerCase();
    if (c === "welfare-practice" || c === "governance" ||
        /장애|사례|복지|급식|상담|법령|안전|이주민|예산|약물|aac|소셜/.test(lbl)) {
      return "practice";
    }
    if (c === "hwp" || c === "infra" ||
        /한글|hwp|결재|포털|문서|운행|근태|시트|자동|백업|엑셀|일지|교대|기안|재물/.test(lbl)) {
      return "work";
    }
    return "community";
  }

  /** window.ARCHIVE 에서 6막 전시 데이터를 모두 동적으로 계산 */
  function curateStory(d) {
    var threads = d.THREADS || [];
    var stats = d.STATS || {};
    var totals = stats.totals || {};
    var monthly = stats.monthly || [];
    var know = d.KNOW || { nodes: [], edges: [] };
    var nodes = know.nodes || [];
    var edges = know.edges || [];

    var sortedThreads = threads.slice().sort(function (a, b) {
      return ((a.start_date || "") + " " + (a.start_time || "")).localeCompare(
        (b.start_date || "") + " " + (b.start_time || "")
      );
    });
    var firstThread = sortedThreads[0] || null;
    var latestThreads = sortedThreads.slice(-5).reverse();

    // 월별 대표 주제 매핑
    var byMonth = {};
    threads.forEach(function (t) {
      var ym = (t.start_date || "").slice(0, 7);
      if (!ym) return;
      if (!byMonth[ym]) byMonth[ym] = [];
      byMonth[ym].push(t);
    });
    // 첫 달·마지막 달은 한 달을 다 채우지 못했을 수 있다(예: 8월 20일 시작, 12월 1일까지).
    // 그대로 막대로 그리면 '처음엔 적었다', '마지막 달에 뚝 떨어졌다' 로 잘못 읽힌다.
    var rangeStart = totals.date_start || (sortedThreads[0] ? sortedThreads[0].start_date : "");
    var rangeEnd = totals.date_end || "";
    function partialOf(ym) {
      if (!ym || ym.length < 7) return null;
      var y = parseInt(ym.slice(0, 4), 10), mo = parseInt(ym.slice(5, 7), 10);
      var last = new Date(y, mo, 0).getDate();
      var from = 1, to = last;
      if (rangeStart && rangeStart.slice(0, 7) === ym) from = parseInt(rangeStart.slice(8, 10), 10) || 1;
      if (rangeEnd && rangeEnd.slice(0, 7) === ym) to = parseInt(rangeEnd.slice(8, 10), 10) || last;
      if (from === 1 && to === last) return null;
      return { from: from, to: to, days: to - from + 1, ongoing: to !== last, month: mo };
    }

    var peakMonth = { month: "", count: 0 };
    var monthCards = monthly.map(function (m) {
      if ((m.count || 0) > peakMonth.count) peakMonth = m;
      var list = (byMonth[m.month] || []).slice().sort(function (a, b) {
        return (b.count || 0) - (a.count || 0);
      });
      return {
        month: m.month,
        count: m.count || 0,
        threadsCount: list.length,
        highlights: list.slice(0, 3),
        partial: partialOf(m.month),
      };
    });

    // 앱·도구 집계
    var appNodes = nodes.filter(function (n) { return n.type === "app"; });
    var toolNodes = nodes.filter(function (n) { return n.type === "tool"; })
      .sort(function (a, b) { return (b.mentions || 0) - (a.mentions || 0); });
    var personNodes = nodes.filter(function (n) { return n.type === "person"; });

    // 각 앱의 '만든 사람'과 '탄생 이야기'는 지식 그래프의 연결(made·belongs·uses…)과
    // 그 연결의 근거 대화(evidence_threads)에서만 고른다.
    // 예전처럼 전체 대화에서 낱말 하나로 찾으면 「AI 토론 앱」이 '정책토론회' 대화에
    // 붙는 식으로 엉뚱한 이야기가 나왔다.
    var threadById = {};
    threads.forEach(function (t) { threadById[t.id] = t; });
    var edgesByApp = {};
    edges.forEach(function (e) {
      [e.source, e.target].forEach(function (end) {
        if (String(end).indexOf("app:") !== 0) return;
        (edgesByApp[end] = edgesByApp[end] || []).push(e);
      });
    });
    var EDGE_RANK = { made: 0, belongs: 1, uses: 2, interested: 3 };

    function normText(s) { return String(s || "").toLowerCase().replace(/\s+/g, ""); }

    function pickAppStory(n) {
      var es = (edgesByApp[n.id] || []).slice().sort(function (a, b) {
        return (EDGE_RANK[a.type] == null ? 9 : EDGE_RANK[a.type]) -
          (EDGE_RANK[b.type] == null ? 9 : EDGE_RANK[b.type]);
      });
      // 만든 사람: 노드에 적힌 값이 먼저, 없으면 made 연결의 사람
      var makers = [];
      if (n.maker) makers.push(n.maker);
      es.forEach(function (e) {
        if (e.type !== "made") return;
        var who = String(e.source === n.id ? e.target : e.source);
        if (who.indexOf("person:") !== 0) return;
        who = who.slice(7);
        if (makers.indexOf(who) === -1) makers.push(who);
      });
      // 같은 사람의 다른 표시명('홍길동', '홍길동(소속)')은 하나로
      makers = makers.filter(function (m, i) {
        for (var j = 0; j < i; j++) {
          var o = makers[j];
          if (o.indexOf(m) === 0 || m.indexOf(o) === 0) return false;
        }
        return true;
      });

      var label = normText(n.label);
      var query = normText(n.query);
      var words = String(n.label || "").split(/[\s·()\/,]+/).filter(function (w) { return w.length >= 2; });
      var best = null;
      var seen = {};
      es.forEach(function (e, rank) {
        (e.evidence_threads || []).forEach(function (tid) {
          if (seen[tid]) return;
          seen[tid] = true;
          var t = threadById[tid];
          if (!t) return;
          var title = normText(t.title);
          var summary = normText(t.summary);
          var score = 0;
          if (label && title.indexOf(label) !== -1) score += 100;
          else if (query.length >= 2 && title.indexOf(query) !== -1) score += 60;
          else if (label && summary.indexOf(label) !== -1) score += 40;
          else if (query.length >= 2 && summary.indexOf(query) !== -1) score += 30;
          words.forEach(function (w) { if (title.indexOf(normText(w)) !== -1) score += 12; });
          if (!score) return; // 근거 대화라도 이 도구 이야기가 아니면 쓰지 않는다
          if (e.type === "made") score += 6;
          var cand = { t: t, score: score };
          if (!best || cand.score > best.score ||
              (cand.score === best.score && (t.start_date || "") < (best.t.start_date || ""))) {
            best = cand;
          }
        });
      });
      return { makers: makers.slice(0, 2), thread: best ? best.t : null };
    }

    var apps = appNodes.slice().sort(function (a, b) {
      return (b.mentions || 0) - (a.mentions || 0) ||
        (b.last_seen || "").localeCompare(a.last_seen || "");
    }).map(function (n) {
      var picked = pickAppStory(n);
      var match = picked.thread;
      return {
        id: n.id,
        label: n.label || "",
        maker: picked.makers.join(" · "),
        category: n.category || "projects",
        bucket: appBucket(n),
        mentions: n.mentions || 0,
        first_seen: n.first_seen || (match ? match.start_date : ""),
        summary: match ? (match.summary || match.title || "") : "",
        threadTitle: match ? (match.title || "") : "",
        threadId: match ? match.id : "",
      };
    });

    return {
      // 표시할 때만 쉼표 뒤를 띄운다('바이브코딩,업무자동화' → '바이브코딩, 업무자동화')
      chatRoom: String((d.A && d.A.chat_room) || "우리의 기록").replace(/,(?=\S)/g, ", "),
      dateStart: totals.date_start || (firstThread ? firstThread.start_date : ""),
      dateEnd: totals.date_end || "",
      daysSpan: daysBetween(totals.date_start, totals.date_end),
      messages: totals.messages || 0,
      participants: totals.participants || (stats.participants || []).length || 0,
      participantList: stats.participants || [],
      threadCount: threads.length,
      urlCount: totals.urls || 0,
      imageCount: totals.downloaded_images || totals.images || 0,
      fileCount: totals.files || 0,
      appCount: appNodes.length,
      toolCount: toolNodes.length,
      personCount: personNodes.length,
      edgeCount: edges.length,
      firstThread: firstThread,
      latestThreads: latestThreads,
      monthly: monthCards,
      peakMonth: peakMonth,
      apps: apps,
      topTools: toolNodes.slice(0, 12),
      quotes: extractQuotes(threads),
    };
  }

  /** 로그인한 '나'의 2026 발자취 계산 (순위 없음, 신규 멤버 따뜻하게 배려) */
  function computePersonalFootprint(nicknames, d, story) {
    var names = (nicknames || []).filter(Boolean);
    if (!names.length) return null;
    var nameSet = {};
    names.forEach(function (n) { nameSet[n] = true; });
    var primary = names[0];

    var partMeta = null;
    (story.participantList || []).forEach(function (p) {
      if (nameSet[p.nickname]) {
        if (!partMeta) {
          partMeta = {
            first: p.first_timestamp || "",
            last: p.last_timestamp || "",
            count: p.message_count || 0,
          };
        } else {
          partMeta.count += (p.message_count || 0);
          if (p.first_timestamp && (!partMeta.first || p.first_timestamp < partMeta.first)) {
            partMeta.first = p.first_timestamp;
          }
        }
      }
    });

    var myThreads = [];
    var coMap = {};
    var catMap = {};
    (d.THREADS || []).forEach(function (t) {
      var ps = t.participants || [];
      var joined = ps.some(function (p) { return !!nameSet[p]; });
      if (!joined) return;
      myThreads.push(t);
      if (t.category) catMap[t.category] = (catMap[t.category] || 0) + 1;
      ps.forEach(function (p) {
        // 괄호로 감싼 이름(카톡이 나간 사람에게 붙이는 표시)은 사람이 아니다.
        // 그 표시 글자를 코드에 적지 않는다 — 저장소 실명 검사가 참여자 명단과 대조한다.
        if (!nameSet[p] && !/^\(.*\)$/.test(p)) {
          coMap[p] = (coMap[p] || 0) + 1;
        }
      });
    });

    var myApps = (story.apps || []).filter(function (a) { return !!nameSet[a.maker]; });
    var coWorkers = Object.keys(coMap)
      .sort(function (a, b) { return coMap[b] - coMap[a]; })
      .slice(0, 4);
    var catLabel = d.CAT_LABEL || {};
    var topCats = Object.keys(catMap)
      .sort(function (a, b) { return catMap[b] - catMap[a]; })
      .slice(0, 2)
      .map(function (cid) { return catLabel[cid] || cid; });

    myThreads.sort(function (a, b) { return (b.count || 0) - (a.count || 0); });
    var firstDate = partMeta && partMeta.first ? partMeta.first.slice(0, 10)
      : (myThreads.length ? myThreads[myThreads.length - 1].start_date : "");

    return {
      name: primary,
      firstDate: firstDate,
      threadCount: myThreads.length,
      messageCount: partMeta ? partMeta.count : 0,
      isNewcomer: myThreads.length < 3,
      myApps: myApps.slice(0, 4),
      coWorkers: coWorkers,
      topCats: topCats,
      memorableThread: myThreads[0] || null,
    };
  }

  /** 로컬 미리보기(site/)용 공유 트리 시뮬레이션 저장소 */
  function createLocalWishApi(defaultNick) {
    var listeners = [];
    var myId = "local-preview-me";
    var nick = defaultNick || "미리보기 참여자";

    function load() {
      try {
        var raw = localStorage.getItem(LOCAL_WISH_KEY);
        if (raw) {
          var parsed = JSON.parse(raw);
          if (Array.isArray(parsed) && parsed.length) return parsed;
        }
      } catch (e) {}
      // 로컬 미리보기에서 트리 모양을 바로 확인할 수 있는 익명 예시 장식
      return [
        {
          id: "sample-1",
          mine: false,
          nickname: "함께하는 사회복지사",
          message: "2027년에는 반복 문서 업무가 줄어들어 당사자와 더 많이 웃고 싶어요.",
          ornament: "gold",
          updatedAtMs: 1,
        },
        {
          id: "sample-2",
          mine: false,
          nickname: "현장의 실험가",
          message: "작은 도구 하나가 기관과 현장을 바꾸는 설렘을 내년에도 이어가요!",
          ornament: "terracotta",
          updatedAtMs: 2,
        },
        {
          id: "sample-3",
          mine: false,
          nickname: "따뜻한 동료",
          message: "기술보다 사람이 먼저인 윤리적 AI 실천을 우리 방에서 함께 만들어가요.",
          ornament: "sage",
          updatedAtMs: 3,
        },
      ];
    }

    function saveList(list) {
      try { localStorage.setItem(LOCAL_WISH_KEY, JSON.stringify(list)); } catch (e) {}
      listeners.forEach(function (fn) { try { fn(list.slice()); } catch (e) {} });
    }

    return {
      mode: "local",
      uid: myId,
      nickname: nick,
      setNickname: function (n) { if (n) nick = n; },
      watch: function (cb) {
        listeners.push(cb);
        setTimeout(function () { cb(load()); }, 0);
        return function () {
          listeners = listeners.filter(function (fn) { return fn !== cb; });
        };
      },
      save: function (message, ornament) {
        var list = load().filter(function (w) { return w.id !== myId; });
        list.push({
          id: myId,
          mine: true,
          nickname: nick,
          message: String(message || "").trim().slice(0, 140),
          ornament: ornament || "gold",
          updatedAtMs: Date.now(),
        });
        saveList(list);
        return Promise.resolve();
      },
      remove: function () {
        var list = load().filter(function (w) { return w.id !== myId; });
        saveList(list);
        return Promise.resolve();
      },
    };
  }

  window.ArchiveChronicle = function (ctx) {
    var esc = ctx.esc;
    var active = null; // 현재 열려 있는 풀스크린 인스턴스

    function destroy() {
      if (!active) return;
      var inst = active;
      active = null;
      if (inst.unsubWishes) { try { inst.unsubWishes(); } catch (e) {} }
      if (inst.stopTimers) { try { inst.stopTimers(); } catch (e) {} }
      if (inst.scene) { try { inst.scene.destroy(); } catch (e) {} }
      if (inst.audio) { try { inst.audio.destroy(); } catch (e) {} }
      if (inst.onKeyDown) document.removeEventListener("keydown", inst.onKeyDown);
      if (inst.root && inst.root.parentNode) inst.root.parentNode.removeChild(inst.root);
      document.body.classList.remove("chronicle-open");
    }

    function renderChronicle() {
      destroy();

      var d = ctx.data();
      var story = curateStory(d);
      var session = ctx.state.session;
      var myNicks = (session && session.user)
        ? ((session.user.nicknames && session.user.nicknames.length)
            ? session.user.nicknames
            : [session.user.nickname || session.user.name].filter(Boolean))
        : [];
      var previewNick = !myNicks.length && story.participantList.length
        ? story.participantList[0].nickname : "";
      var wishApi = (session && session.wishes)
        ? session.wishes
        : createLocalWishApi(previewNick || "미리보기 참여자");

      // 기존 본문 영역에는 돌아가기 안내 카드(혹시 오버레이 밖을 볼 때 대비)
      ctx.el.view.innerHTML =
        '<section class="chronicle-stub">' +
        '<p class="eyebrow">2026 연말 크리스마스전</p>' +
        '<h2>우리가 만든 ' + fmtNum(story.daysSpan) + '일의 이야기</h2>' +
        '<p>전체화면 3D 전시가 열려 있습니다.</p>' +
        '<button type="button" class="btn" id="reopenChronicleBtn">연말전 다시 열기</button>' +
        '</section>';
      var reopenBtn = document.getElementById("reopenChronicleBtn");
      if (reopenBtn) reopenBtn.onclick = function () { renderChronicle(); };

      var root = document.createElement("section");
      root.className = "chronicle-overlay";
      root.id = "chronicleOverlay";
      root.setAttribute("role", "region");
      root.setAttribute("aria-label", "2026 우리의 이야기 연말 크리스마스전");

      var firstDateKo = fmtDateKo(story.dateStart);
      var peakKo = fmtMonthKo(story.peakMonth.month);
      var firstMonth = story.monthly[0] || null;
      var firstCount = (firstMonth && firstMonth.count) || 0;
      var firstSpanKo = firstMonth && firstMonth.partial
        ? "첫 " + firstMonth.partial.days + "일"
        : "첫 달";
      // 손가락으로 쓰는 기기에는 '마우스 휠·드래그·키보드' 안내 대신 손에 맞는 말을 쓴다
      var isTouch = !!(window.matchMedia && window.matchMedia("(hover: none) and (pointer: coarse)").matches);
      var isNarrow = !!(window.matchMedia && window.matchMedia("(max-width: 640px)").matches);
      function actEyebrow(idx) {
        var m = ACT_META[idx];
        return "ACT " + m.num + " · " + m.short;
      }

      // ---------- 6막 HTML 조립 ----------
      root.innerHTML =
        '<canvas class="chronicle-canvas" id="chronicleCanvas" aria-hidden="true"></canvas>' +
        '<div class="chronicle-vignette" aria-hidden="true"></div>' +

        // 상단 플로팅 바
        '<header class="chronicle-top">' +
          '<button type="button" class="chronicle-pill chronicle-exit" id="chronicleExit">' +
            '<span aria-hidden="true">←</span> <span class="chronicle-hide-sm">아카이브로 </span>돌아가기' +
          '</button>' +
          '<div class="chronicle-progress" aria-hidden="true"><span class="chronicle-progress__bar" id="chronicleBar"></span></div>' +
          '<div class="chronicle-top__right">' +
            '<button type="button" class="chronicle-pill chronicle-sound" id="chronicleSound" aria-pressed="false">' +
              '<span class="chronicle-sound__dot" aria-hidden="true"></span>' +
              '<span id="chronicleSoundLabel"><span class="chronicle-hide-sm">겨울 </span>오르골 켜기</span>' +
            '</button>' +
          '</div>' +
        '</header>' +

        // 우측 6막 내비게이션 점
        '<nav class="chronicle-rail" id="chronicleRail" aria-label="전시 장 이동">' +
          ACT_META.map(function (m, idx) {
            return '<button type="button" class="chronicle-dot' + (idx === 0 ? " is-active" : "") +
              '" data-act-jump="' + idx + '" aria-label="' + esc(m.num + "막 " + m.short) + '">' +
              '<span class="chronicle-dot__label">' + esc(m.short) + '</span>' +
              '<span class="chronicle-dot__pip" aria-hidden="true"></span>' +
            '</button>';
          }).join("") +
        '</nav>' +

        // 스크롤 컨테이너 (마우스 휠·터치·키보드 탐색)
        '<div class="chronicle-scroller" id="chronicleScroller" tabindex="0">' +

          // ===== 1막: 첫 불씨 =====
          '<article class="chronicle-act chronicle-act--hero" data-act="0">' +
            '<div class="chronicle-card chronicle-card--hero">' +
              '<p class="chronicle-eyebrow">2026 연말 크리스마스 특별전 · ' + esc(story.chatRoom) + '</p>' +
              '<h1 class="chronicle-title">작은 질문 하나로 시작해<br><em>' + fmtNum(story.daysSpan) + '일의 별자리</em>가 되기까지</h1>' +
              '<p class="chronicle-lead">' +
                esc(firstDateKo) + '에 문을 연 뒤 ' + firstSpanKo + ' 동안 단 ' + fmtNum(firstCount) +
                '개의 메시지로 불을 지핀 방에서, ' + fmtNum(story.participants) + '명의 동료가 ' +
                fmtNum(story.appCount) + '개의 현장 도구를 함께 빚어냈습니다.' +
              '</p>' +
              '<div class="chronicle-hero-stats">' +
                '<div class="chronicle-stat"><strong>' + fmtNum(story.messages) + '</strong><span>나눈 대화</span></div>' +
                '<div class="chronicle-stat"><strong>' + fmtNum(story.participants) + '</strong><span>함께한 동료</span></div>' +
                '<div class="chronicle-stat"><strong>' + fmtNum(story.appCount) + '</strong><span>직접 만든 도구</span></div>' +
                '<div class="chronicle-stat"><strong>' + fmtNum(story.threadCount) + '</strong><span>기록된 주제</span></div>' +
              '</div>' +
              (story.firstThread
                ? '<div class="chronicle-origin">' +
                    '<span class="chronicle-origin__tag">우리의 첫 기록 · ' + esc(fmtDateKo(story.firstThread.start_date)) + '</span>' +
                    '<p class="chronicle-origin__title">「' + esc(story.firstThread.title) + '」</p>' +
                  '</div>'
                : '') +
              '<div class="chronicle-scroll-cue">' +
                '<button type="button" class="chronicle-cta" data-act-jump="1">' +
                  (isTouch ? "여정 시작하기 ↓" : "마우스 휠로 여정 시작하기 ↓") + '</button>' +
                '<p class="chronicle-sky-tip">' +
                  (isTouch
                    ? "✨ 빈 밤하늘을 누르면 별빛이 피어나고, 화면을 넘기면 동료들의 이름이 별처럼 스쳐 지나갑니다"
                    : "✨ 빈 밤하늘을 클릭하면 별빛이 피어나고, 휠을 굴리면 동료들의 이름이 별처럼 스쳐 지나갑니다") +
                '</p>' +
              '</div>' +
            '</div>' +
          '</article>' +

          // ===== 2막: 성장의 파도 =====
          '<article class="chronicle-act" data-act="1">' +
            '<div class="chronicle-card chronicle-card--wide">' +
              '<div class="chronicle-head-row">' +
                '<div>' +
                  '<p class="chronicle-eyebrow">' + actEyebrow(1) + '</p>' +
                  '<h2 class="chronicle-h2">' + fmtNum(firstCount) +
                    '개에서 <em>' + fmtNum(story.peakMonth.count) + '개</em>로, 우리가 만든 파도</h2>' +
                '</div>' +
                '<button type="button" class="chronicle-pill chronicle-pill--accent" id="chroniclePlayWave">▶ ' +
                  story.monthly.length + '개월 타임머신</button>' +
              '</div>' +
              '<p class="chronicle-desc">' +
                firstSpanKo + ' 동안 ' + fmtNum(firstCount) + '개였던 이야기가 ' +
                esc(peakKo) + ' 한 달에는 <strong>' + fmtNum(story.peakMonth.count) + '개</strong>로 불어났습니다. ' +
                (isTouch
                  ? '타임머신을 재생하거나 달을 누르면 3D 산맥 카메라와 오르골 음정이 함께 움직입니다.'
                  : '타임머신을 재생하거나 달을 클릭하면 3D 산맥 카메라와 오르골 음정이 함께 움직입니다.') +
              '</p>' +
              '<div class="chronicle-wave" id="chronicleWave" role="list" aria-label="월별 활동 그래프"></div>' +
              '<div class="chronicle-month-detail" id="chronicleMonthDetail"></div>' +
            '</div>' +
          '</article>' +

          // ===== 3막: 현장의 손으로 만든 도구들 =====
          '<article class="chronicle-act" data-act="2">' +
            '<div class="chronicle-card chronicle-card--wide">' +
              '<div class="chronicle-head-row">' +
                '<div>' +
                  '<p class="chronicle-eyebrow">' + actEyebrow(2) + '</p>' +
                  '<h2 class="chronicle-h2">기다리지 않고 직접 만든 <em>' + fmtNum(story.appCount) + '개의 도구</em></h2>' +
                '</div>' +
                '<button type="button" class="chronicle-pill chronicle-pill--accent" id="chronicleTreasureBtn">🎲 숨은 도구 보물 뽑기</button>' +
              '</div>' +
              '<p class="chronicle-desc">' +
                '당사자 지원 앱부터 한글 문서 자동화, 기관 전자결재까지 — ' +
                '분야를 바꾸면 뒤쪽 3D 은하 색이 함께 물들고, 카드를 ' + (isTouch ? '눌러' : '클릭해') + ' 뒤집으면 탄생 이야기를 볼 수 있습니다.' +
              '</p>' +
              '<div class="chronicle-treasure" id="chronicleTreasureBox" hidden></div>' +
              '<div class="chronicle-filters" id="chronicleAppFilters">' +
                '<button type="button" class="chronicle-chip is-active" data-bucket="all">전체 대표작</button>' +
                '<button type="button" class="chronicle-chip" data-bucket="practice">당사자·현장 실천</button>' +
                '<button type="button" class="chronicle-chip" data-bucket="work">문서·업무 자동화</button>' +
                '<button type="button" class="chronicle-chip" data-bucket="community">커뮤니티·도구</button>' +
              '</div>' +
              '<div class="chronicle-app-grid" id="chronicleAppGrid"></div>' +
              '<div class="chronicle-tool-strip">' +
                '<span class="chronicle-tool-strip__label">함께 탐구한 도구들</span>' +
                '<div class="chronicle-tool-pills">' +
                  story.topTools.map(function (tl) {
                    return '<span class="chronicle-tool-pill">' + esc(tl.label) + '</span>';
                  }).join("") +
                '</div>' +
              '</div>' +
            '</div>' +
          '</article>' +

          // ===== 4막: 우리를 잇는 별자리 + 나의 발자취 (열린 3D 천문대 레이아웃) =====
          '<article class="chronicle-act chronicle-act--constellation" data-act="3">' +
            '<div class="chronicle-stage-layout">' +
              '<div class="chronicle-stage-header">' +
                '<p class="chronicle-eyebrow">' + actEyebrow(3) + '</p>' +
                '<h2 class="chronicle-h2">혼자가 아니어서 가능했던<br><em>' + fmtNum(story.edgeCount) + '개의 연결선</em></h2>' +
                '<p class="chronicle-tree-tip">' + (isTouch ? '아래 발자취 상자를 접으면 3D 별자리가 보입니다. 손가락으로 끌어 돌려보세요.' : '활짝 열린 밤하늘의 3D 별자리를 마우스로 드래그해 돌려보세요.') + '</p>' +
                '<div class="chronicle-stage-actions">' +
                  '<button type="button" class="chronicle-pill chronicle-pill--accent" id="chronicleFocusMeBtn" aria-pressed="false">✨ 내 별자리만 밝히기</button>' +
                '</div>' +
              '</div>' +

              '<aside class="chronicle-constellation-panel" id="chronicleConstellationPanel">' +
                '<div class="chronicle-panel-head">' +
                  '<div>' +
                    '<strong>나의 2026 발자취</strong>' +
                    '<span class="chronicle-panel-count">동료 이름을 누르면 기록이 새 탭으로 열려요</span>' +
                  '</div>' +
                  '<button type="button" class="chronicle-pill chronicle-pill--sm" id="toggleConstellationPanelBtn">접기</button>' +
                '</div>' +
                '<div class="chronicle-panel-body" id="chronicleConstellationBody">' +
                  '<div class="chronicle-footprint" id="chronicleFootprint"></div>' +
                  '<details class="chronicle-latest-fold">' +
                    '<summary>최근까지 이어진 희망의 발걸음 (' + story.latestThreads.length + ')</summary>' +
                    '<ul class="chronicle-latest-list">' +
                      story.latestThreads.map(function (t) {
                        return '<li>' +
                          '<button type="button" class="chronicle-link-row" data-jump-thread="' + esc(t.id) + '">' +
                            '<span class="chronicle-link-row__date">' + esc(t.start_date) + '</span>' +
                            '<strong>' + esc(t.title) + '</strong>' +
                            '<span class="chronicle-link-row__arrow" aria-hidden="true">↗</span>' +
                          '</button>' +
                        '</li>';
                      }).join("") +
                    '</ul>' +
                  '</details>' +
                '</div>' +
              '</aside>' +
            '</div>' +
          '</article>' +

          // ===== 5막: 함께 웃고 설렜던 말들 =====
          '<article class="chronicle-act" data-act="4">' +
            '<div class="chronicle-card chronicle-card--voices">' +
              '<p class="chronicle-eyebrow">' + actEyebrow(4) + '</p>' +
              '<h2 class="chronicle-h2">우리가 서로에게 남긴 <em>설렘의 문장들</em></h2>' +
              '<p class="chronicle-desc">' + (isTouch ? '이전·다음으로 넘겨보고' : '카드 클릭이나 키보드 ←/→ 로 넘겨보고') + ', 마음에 와닿는 문장에 공감 불꽃을 띄워 보세요.</p>' +
              '<div class="chronicle-quote-stage" id="chronicleQuoteStage"></div>' +
              '<div class="chronicle-quote-controls">' +
                '<button type="button" class="chronicle-pill" id="quotePrev">← 이전</button>' +
                '<button type="button" class="chronicle-pill chronicle-pill--accent" id="quoteEmpathyBtn">✨ 따뜻해요 <span id="quoteEmpathyCount"></span></button>' +
                '<button type="button" class="chronicle-pill" id="quoteRandomBtn">🎲 랜덤</button>' +
                '<span class="chronicle-quote-counter" id="quoteCounter"></span>' +
                '<button type="button" class="chronicle-pill" id="quoteNext">다음 →</button>' +
              '</div>' +
            '</div>' +
          '</article>' +

          // ===== 6막: 2027 희망의 3D 공유 크리스마스 트리 =====
          '<article class="chronicle-act chronicle-act--tree" data-act="5">' +
            '<div class="chronicle-tree-layout">' +
              '<div class="chronicle-tree-stage-hint">' +
                '<p class="chronicle-eyebrow">FINALE · ' + esc(ACT_META[5].short) + ' · MERRY CHRISTMAS</p>' +
                '<h2 class="chronicle-h2">우리가 함께 밝히는<br><em>2027 희망의 트리</em></h2>' +
                '<p class="chronicle-tree-tip">트리를 ' + (isTouch ? '손가락으로 끌어' : '드래그해') + ' 돌려보고, 오너먼트나 <strong>꼭대기 별 ★</strong>을 ' + (isTouch ? '눌러' : '클릭해') + ' 보세요!</p>' +
                '<div class="chronicle-mood-bar" id="chronicleTreeMoods" role="group" aria-label="트리 조명 분위기">' +
                  '<button type="button" class="chronicle-chip is-active" data-mood="warm">따뜻한 금빛</button>' +
                  '<button type="button" class="chronicle-chip" data-mood="white">화이트 크리스마스</button>' +
                  '<button type="button" class="chronicle-chip" data-mood="aurora">겨울 오로라</button>' +
                  '<button type="button" class="chronicle-chip chronicle-chip--star" id="chronicleRingStarBtn">★ 꼭대기 별 울리기</button>' +
                '</div>' +
                '<div class="chronicle-wish-spotlight" id="chronicleWishSpotlight" hidden></div>' +
              '</div>' +

              '<aside class="chronicle-tree-panel" id="chronicleTreePanel">' +
                '<div class="chronicle-panel-head">' +
                  '<div>' +
                    '<strong>우리 방 공유 트리</strong>' +
                    '<span class="chronicle-panel-count" id="chronicleWishCount">불러오는 중…</span>' +
                  '</div>' +
                  '<button type="button" class="chronicle-pill chronicle-pill--sm" id="toggleTreePanelBtn">접기</button>' +
                '</div>' +
                '<div class="chronicle-panel-body" id="chroniclePanelBody">' +
                  // 이름이 늘어도 상자 안 스크롤이 생기지 않게 두 줄까지만 보이고, 나머지는 '모두 보기'로 펼친다
                  '<div class="chronicle-chips-wrap" id="chronicleChipsWrap">' +
                    '<div class="chronicle-ornament-chips" id="chronicleWishChips" aria-label="트리에 걸린 오너먼트 목록"></div>' +
                    '<button type="button" class="chronicle-chips-more" id="chronicleChipsMore" aria-expanded="false" hidden>모두 보기</button>' +
                  '</div>' +
                  '<form class="chronicle-wish-form" id="chronicleWishForm">' +
                    '<div class="chronicle-wish-form__who">' +
                      '<span>걸어둘 이름</span>' +
                      '<strong id="chronicleWishAuthor">' + esc(wishApi.nickname) + '</strong>' +
                    '</div>' +
                    '<div class="chronicle-ornament-picker" id="chronicleOrnamentPicker" role="radiogroup" aria-label="오너먼트 선택">' +
                      ORNAMENTS.map(function (o, idx) {
                        return '<button type="button" class="chronicle-orn-btn' + (idx === 0 ? " is-selected" : "") +
                          '" data-orn="' + o.key + '" role="radio" aria-checked="' + (idx === 0 ? "true" : "false") +
                          '" title="' + esc(o.label) + '">' +
                          '<span class="chronicle-orn-btn__swatch" style="background:' + o.color + '">' + o.symbol + '</span>' +
                          '<span>' + esc(o.label) + '</span>' +
                        '</button>';
                      }).join("") +
                    '</div>' +
                    // 예시 문구는 접어 두어 패널이 화면 높이를 넘지 않게 한다
                    '<details class="chronicle-presets-wrap">' +
                      '<summary>예시 문구에서 고르기</summary>' +
                      '<div class="chronicle-presets">' +
                        WISH_PRESETS.map(function (p) {
                          return '<button type="button" class="chronicle-preset" data-preset="' + esc(p) + '">' + esc(p) + '</button>';
                        }).join("") +
                      '</div>' +
                    '</details>' +
                    '<label class="sr-only" for="chronicleWishInput">2027년 희망의 한마디</label>' +
                    '<textarea id="chronicleWishInput" class="chronicle-textarea" rows="2" maxlength="140" ' +
                      'placeholder="2027년 우리 현장과 동료들에게 바라는 희망을 한 줄 남겨 주세요…"></textarea>' +
                    '<div class="chronicle-wish-form__foot">' +
                      '<span class="chronicle-char-count" id="chronicleCharCount">0 / 140</span>' +
                      '<div class="chronicle-wish-form__actions">' +
                        '<button type="button" class="chronicle-pill chronicle-pill--ghost" id="chronicleWishDelete" hidden>내 장식 떼기</button>' +
                        '<button type="submit" class="chronicle-cta chronicle-cta--sm" id="chronicleWishSubmit">트리에 걸기 ★</button>' +
                      '</div>' +
                    '</div>' +
                    '<p class="chronicle-wish-status" id="chronicleWishStatus" role="status" aria-live="polite"></p>' +
                  '</form>' +
                  (wishApi.mode === "local"
                    ? '<p class="chronicle-local-note">로컬 미리보기 모드에서는 이 브라우저에만 저장됩니다. 배포 사이트에서는 방 멤버 모두가 함께 보는 공유 트리로 동작합니다.</p>'
                    : '') +
                '</div>' +
              '</aside>' +
            '</div>' +
          '</article>' +

        '</div>' +
        // 날아가는 멤버 이름 클릭 & 꼭대기 별 이스터에그용 플로팅 토스트
        '<div class="chronicle-float-toast" id="chronicleFloatToast" hidden role="status" aria-live="polite"></div>';

      document.body.appendChild(root);
      document.body.classList.add("chronicle-open");

      // ---------- 오디오 & 3D 무대 초기화 ----------
      var audio = window.ArchiveChronicleAudio ? window.ArchiveChronicleAudio() : null;
      var canvas = root.querySelector("#chronicleCanvas");
      var scroller = root.querySelector("#chronicleScroller");
      var soundBtn = root.querySelector("#chronicleSound");
      var soundLabel = root.querySelector("#chronicleSoundLabel");
      var barEl = root.querySelector("#chronicleBar");

      function syncSoundUi() {
        if (!audio || !soundBtn || !soundLabel) return;
        var on = audio.isPlaying() && !audio.isMuted();
        soundBtn.classList.toggle("is-on", on);
        soundBtn.setAttribute("aria-pressed", on ? "true" : "false");
        soundLabel.innerHTML = '<span class="chronicle-hide-sm">겨울 </span>' + (on ? "오르골 끄기" : "오르골 켜기");
      }
      if (audio) {
        audio.onChange(syncSoundUi);
        syncSoundUi();
        soundBtn.onclick = function () { audio.toggleMute(); };
        // 첫 클릭으로 자연스럽게 오르골 시작(음소거 상태가 아니면)
        root.addEventListener("pointerdown", function onceUnlock() {
          if (audio && !audio.isMuted() && !audio.isPlaying()) audio.unlock();
        }, { once: true });
      } else if (soundBtn) {
        soundBtn.hidden = true;
      }

      var currentWishes = [];
      var selectedWishId = null;
      var floatToastEl = root.querySelector("#chronicleFloatToast");
      var floatToastTimer = null;

      function hideFloatToast() {
        if (floatToastTimer) { clearTimeout(floatToastTimer); floatToastTimer = null; }
        if (floatToastEl) floatToastEl.hidden = true;
      }

      function showFloatToast(html, autoMs) {
        if (!floatToastEl) return;
        if (floatToastTimer) { clearTimeout(floatToastTimer); floatToastTimer = null; }
        floatToastEl.innerHTML = html;
        floatToastEl.hidden = false;
        var cls = floatToastEl.querySelector("[data-close-toast]");
        if (cls) cls.onclick = hideFloatToast;
        if (autoMs) {
          floatToastTimer = setTimeout(hideFloatToast, autoMs);
        }
      }

      function showMemberSpotlight(nickname) {
        var fp = computePersonalFootprint([nickname], d, story);
        if (!fp) return;
        if (audio) audio.playChime(nickname.length);
        var appsLine = fp.myApps.length
          ? '<p class="chronicle-toast__sub">직접 만든 도구: ' +
              fp.myApps.slice(0, 2).map(function (a) { return esc(a.label); }).join(", ") + '</p>'
          : '';
        showFloatToast(
          '<div class="chronicle-toast-card">' +
            '<div class="chronicle-toast__head">' +
              '<span class="chronicle-toast__star" aria-hidden="true">✦</span>' +
              '<strong>' + esc(fp.name) + '</strong>' +
              '<span class="chronicle-toast__meta">' +
                (fp.firstDate ? esc(fmtDateKo(fp.firstDate)) + ' ~ · ' : '') +
                fmtNum(fp.threadCount) + '개 주제' +
              '</span>' +
              '<button type="button" class="chronicle-wish-card__close" data-close-toast="1" aria-label="닫기">×</button>' +
            '</div>' +
            appsLine +
            '<div class="chronicle-toast__actions">' +
              '<button type="button" class="chronicle-pill chronicle-pill--sm" data-open-nick="' + esc(fp.name) + '">이 동료의 기록 새 탭 ↗</button>' +
            '</div>' +
          '</div>',
          9000
        );
      }

      function triggerTopStarCelebration() {
        if (audio) audio.playStarBlessing();
        showFloatToast(
          '<div class="chronicle-toast-card chronicle-toast-card--blessing">' +
            '<div class="chronicle-toast__head">' +
              '<span class="chronicle-toast__star" aria-hidden="true">★</span>' +
              '<strong>메리 크리스마스!</strong>' +
              '<button type="button" class="chronicle-wish-card__close" data-close-toast="1" aria-label="닫기">×</button>' +
            '</div>' +
            '<p class="chronicle-toast__sub">2027년에도 우리 현장에 따뜻한 눈과 설레는 변화가 가득하길 바랍니다 ✨</p>' +
          '</div>',
          6000
        );
      }

      var scene = window.ArchiveChronicleScene.create(canvas, {
        monthly: story.monthly,
        knowledge: d.KNOW,
        participants: story.participantList,
        onHoverChange: function (hovering) {
          root.classList.toggle("is-ornament-hover", !!hovering);
        },
        onSelectWish: function (w) {
          if (audio) audio.playChime(w.id.length);
          selectWish(w.id);
        },
        onSelectMember: showMemberSpotlight,
        onSkyClick: function (xNorm) {
          if (audio) audio.playRipple(xNorm);
        },
        onTopStarClick: triggerTopStarCelebration,
      });

      // ---------- 2막: 월별 인터랙티브 파도 그래프 ----------
      var waveEl = root.querySelector("#chronicleWave");
      var monthDetailEl = root.querySelector("#chronicleMonthDetail");
      var maxM = Math.max(1, story.peakMonth.count || 1);
      var selectedMonth = story.peakMonth.month || (story.monthly.length ? story.monthly[story.monthly.length - 1].month : "");

      function renderWave() {
        waveEl.innerHTML = story.monthly.map(function (m, idx) {
          var pct = Math.max(8, Math.round((m.count / maxM) * 100));
          var isPeak = m.month === story.peakMonth.month;
          var isSel = m.month === selectedMonth;
          var pt = m.partial;
          var note = pt ? (pt.ongoing ? "진행 중" : pt.days + "일") : "";
          return '<button type="button" class="chronicle-bar-col' +
            (isSel ? " is-selected" : "") + (isPeak ? " is-peak" : "") + (pt ? " is-partial" : "") +
            '" data-month="' + esc(m.month) + '" role="listitem" title="' +
            esc(fmtMonthKo(m.month) + " · " + fmtNum(m.count) + "개 대화" + (pt ? " (" + partialRangeKo(pt) + ")" : "")) + '">' +
            '<span class="chronicle-bar-col__num">' + fmtNum(m.count) + '</span>' +
            '<span class="chronicle-bar-col__track"><span class="chronicle-bar-col__fill" style="height:' + pct + '%"></span></span>' +
            '<span class="chronicle-bar-col__ym">' + esc(m.month.slice(2)) + '</span>' +
            (note ? '<span class="chronicle-bar-col__note">' + note + '</span>' : '') +
          '</button>';
        }).join("");

        // 폰처럼 막대 줄이 가로로 넘치는 화면에서는, 고른 달이 늘 보이도록 줄을 그쪽으로 민다
        // (타임머신 재생 중 오른쪽으로 옮겨 가는 선택이 화면 밖으로 사라지던 문제)
        var selCol = waveEl.querySelector(".chronicle-bar-col.is-selected");
        if (selCol && waveEl.scrollWidth > waveEl.clientWidth + 2) {
          var wantLeft = selCol.offsetLeft - (waveEl.clientWidth - selCol.offsetWidth) / 2;
          wantLeft = Math.max(0, Math.min(wantLeft, waveEl.scrollWidth - waveEl.clientWidth));
          if (Math.abs(waveEl.scrollLeft - wantLeft) > 2) {
            if (typeof waveEl.scrollTo === "function") waveEl.scrollTo({ left: wantLeft, behavior: "smooth" });
            else waveEl.scrollLeft = wantLeft;
          }
        }

        var chosen = story.monthly.filter(function (m) { return m.month === selectedMonth; })[0] || story.monthly[0];
        if (!chosen) { monthDetailEl.innerHTML = ""; return; }
        monthDetailEl.innerHTML =
          '<div class="chronicle-month-detail__head">' +
            '<strong>' + esc(fmtMonthKo(chosen.month)) +
              (chosen.partial
                ? ' <small class="chronicle-month-detail__partial">' + partialRangeKo(chosen.partial) +
                  (chosen.partial.ongoing ? ' · 진행 중' : '') + '</small>'
                : '') +
            '</strong>' +
            '<span>' + fmtNum(chosen.count) + '개 메시지 · ' + fmtNum(chosen.threadsCount) + '개 주제</span>' +
          '</div>' +
          '<div class="chronicle-month-detail__list">' +
            (chosen.highlights.length
              ? chosen.highlights.map(function (t) {
                  return '<button type="button" class="chronicle-mini-story" data-jump-thread="' + esc(t.id) + '">' +
                    '<strong>' + esc(t.title) + '</strong>' +
                    '<p>' + esc(t.summary || "") + '</p>' +
                    '<span>기록 보러 가기 ↗</span>' +
                  '</button>';
                }).join("")
              : '<p class="chronicle-muted">이달의 기록을 불러오지 못했습니다.</p>') +
          '</div>';
      }
      renderWave();

      var waveTimer = null;
      var waveAutoPlayed = false;
      var playWaveBtn = root.querySelector("#chroniclePlayWave");

      function stopWaveTour(finished) {
        if (waveTimer) { clearInterval(waveTimer); waveTimer = null; }
        if (playWaveBtn) {
          playWaveBtn.textContent = finished ? "↺ 타임머신 다시 보기" : "▶ " + story.monthly.length + "개월 타임머신";
          playWaveBtn.classList.remove("is-playing");
        }
      }

      function focusMonthByIndex(idx) {
        var m = story.monthly[idx];
        if (!m) return;
        selectedMonth = m.month;
        renderWave();
        scene.focusMonth(idx, story.monthly.length);
        if (audio) audio.playDataNote((m.count || 0) / maxM);
      }

      function startWaveTour() {
        if (waveTimer || !story.monthly.length) return;
        waveAutoPlayed = true;
        var idx = 0;
        if (playWaveBtn) {
          playWaveBtn.textContent = "⏸ 재생 멈춤";
          playWaveBtn.classList.add("is-playing");
        }
        focusMonthByIndex(0);
        waveTimer = setInterval(function () {
          idx++;
          if (idx >= story.monthly.length) {
            stopWaveTour(true);
            return;
          }
          focusMonthByIndex(idx);
        }, 680);
      }

      waveEl.addEventListener("click", function (ev) {
        var btn = ev.target.closest("[data-month]");
        if (!btn) return;
        stopWaveTour(false);
        var ym = btn.getAttribute("data-month");
        var idx = 0;
        for (var k = 0; k < story.monthly.length; k++) {
          if (story.monthly[k].month === ym) { idx = k; break; }
        }
        focusMonthByIndex(idx);
      });

      if (playWaveBtn) {
        playWaveBtn.onclick = function () {
          if (waveTimer) { stopWaveTour(false); return; }
          startWaveTour();
        };
      }

      // ---------- 3막: 직접 만든 도구 카드 벽 (클릭 뒤집기) ----------
      var appGridEl = root.querySelector("#chronicleAppGrid");
      var appFiltersEl = root.querySelector("#chronicleAppFilters");
      var activeBucket = "all";

      function renderApps() {
        var pool = activeBucket === "all"
          ? story.apps
          : story.apps.filter(function (a) { return a.bucket === activeBucket; });
        var shown = pool.slice(0, 12);
        appGridEl.innerHTML = shown.map(function (app, idx) {
          var badge = app.bucket === "practice" ? "현장·당사자"
            : (app.bucket === "work" ? "문서·업무" : "커뮤니티·도구");
          return '<div class="chronicle-flip" data-flip-idx="' + idx + '">' +
            '<div class="chronicle-flip__inner">' +
              '<button type="button" class="chronicle-flip__face chronicle-flip__front" data-flip-toggle="1">' +
                '<span class="chronicle-flip__badge chronicle-flip__badge--' + app.bucket + '">' + badge + '</span>' +
                '<strong>' + esc(app.label) + '</strong>' +
                '<span class="chronicle-flip__meta">' +
                  (app.maker ? esc(app.maker) : "우리 방 협업") +
                  (app.first_seen ? " · " + esc(app.first_seen.slice(0, 7)) : "") +
                '</span>' +
                '<span class="chronicle-flip__hint">클릭해 이야기 보기 ↻</span>' +
              '</button>' +
              '<div class="chronicle-flip__face chronicle-flip__back">' +
                (app.threadTitle
                  ? '<p class="chronicle-flip__source">「' + esc(app.threadTitle) + '」</p>'
                  : '') +
                '<p class="chronicle-flip__summary">' +
                  esc(app.summary || (app.label + " — 대화 곳곳에서 함께 이야기된 도구입니다.")) +
                '</p>' +
                '<div class="chronicle-flip__back-actions">' +
                  (app.threadId
                    ? '<button type="button" class="chronicle-pill chronicle-pill--sm" data-jump-thread="' + esc(app.threadId) + '">기록 열기 ↗</button>'
                    : '') +
                  '<button type="button" class="chronicle-pill chronicle-pill--ghost chronicle-pill--sm" data-flip-toggle="1">앞면</button>' +
                '</div>' +
              '</div>' +
            '</div>' +
          '</div>';
        }).join("");
      }
      renderApps();

      appFiltersEl.addEventListener("click", function (ev) {
        var b = ev.target.closest("[data-bucket]");
        if (!b) return;
        activeBucket = b.getAttribute("data-bucket");
        Array.prototype.forEach.call(appFiltersEl.querySelectorAll("[data-bucket]"), function (el) {
          el.classList.toggle("is-active", el === b);
        });
        scene.setGalaxyBucket(activeBucket);
        if (audio) audio.playChime(2);
        renderApps();
      });

      // 3막 보물 도구 랜덤 뽑기 (158개 전체 풀에서 숨은 앱 발견!)
      var treasureBtn = root.querySelector("#chronicleTreasureBtn");
      var treasureBox = root.querySelector("#chronicleTreasureBox");
      var seenTreasure = {};
      var treasureAutoDrawn = false;

      function drawTreasureApp(silent) {
        if (!treasureBox || !story.apps.length) return;
        treasureAutoDrawn = true;
        var unseen = story.apps.filter(function (a) { return !seenTreasure[a.id]; });
        if (!unseen.length) { seenTreasure = {}; unseen = story.apps; }
        var pick = unseen[Math.floor(Math.random() * unseen.length)];
        seenTreasure[pick.id] = true;
        scene.setGalaxyBucket(pick.bucket);
        if (!silent && audio) audio.playOrnamentHang();
        if (treasureBtn) treasureBtn.textContent = "🎲 다른 보물 도구 뽑기";
        treasureBox.hidden = false;
        treasureBox.innerHTML =
          '<div class="chronicle-treasure-card">' +
            '<div class="chronicle-treasure-card__head">' +
              '<span class="chronicle-treasure-card__tag">✨ 방금 발견한 보물 도구</span>' +
              '<strong>' + esc(pick.label) + '</strong>' +
              '<span class="chronicle-treasure-card__meta">' +
                (pick.maker ? esc(pick.maker) : "우리 방 협업") +
                (pick.first_seen ? " · " + esc(pick.first_seen.slice(0, 7)) : "") +
              '</span>' +
              '<button type="button" class="chronicle-wish-card__close" id="closeTreasure" aria-label="닫기">×</button>' +
            '</div>' +
            '<p>' + esc(pick.summary || (pick.label + " — 대화 곳곳에서 함께 이야기된 도구입니다.")) + '</p>' +
            (pick.threadId
              ? '<button type="button" class="chronicle-pill chronicle-pill--sm" data-jump-thread="' + esc(pick.threadId) + '">이 도구 기록 새 탭으로 열기 ↗</button>'
              : '') +
          '</div>';
        var ct = treasureBox.querySelector("#closeTreasure");
        if (ct) ct.onclick = function () { treasureBox.hidden = true; };
      }

      if (treasureBtn && treasureBox) {
        treasureBtn.onclick = function () { drawTreasureApp(false); };
      }

      appGridEl.addEventListener("click", function (ev) {
        if (ev.target.closest("[data-jump-thread]")) return;
        var toggle = ev.target.closest("[data-flip-toggle]");
        if (!toggle) return;
        var card = toggle.closest(".chronicle-flip");
        if (card) {
          card.classList.toggle("is-flipped");
          if (audio) audio.playChime(parseInt(card.getAttribute("data-flip-idx"), 10) || 0);
        }
      });

      // ---------- 4막: 나의 2026 발자취 개인 카드 ----------
      var footprintEl = root.querySelector("#chronicleFootprint");
      function renderFootprint(nicks) {
        var fp = computePersonalFootprint(nicks, d, story);
        var switcherHtml = "";
        if (!session && story.participantList.length) {
          switcherHtml =
            '<label class="chronicle-preview-pick">' +
              '<span>참여자 시점 미리보기</span>' +
              '<select id="chroniclePreviewNick">' +
                story.participantList.slice(0, 30).map(function (p) {
                  var sel = (nicks[0] === p.nickname) ? " selected" : "";
                  return '<option value="' + esc(p.nickname) + '"' + sel + '>' + esc(p.nickname) + '</option>';
                }).join("") +
              '</select>' +
            '</label>';
        }
        if (!fp) {
          footprintEl.innerHTML =
            '<div class="chronicle-my-card">' +
              '<span class="chronicle-my-card__eyebrow">우리의 별자리</span>' +
              '<h3>함께해 주셔서 고맙습니다</h3>' +
              '<p>이 방의 모든 기록은 각자의 현장에서 고민을 나누고 서로를 응원한 발자취로 쌓였습니다.</p>' +
              switcherHtml +
            '</div>';
        } else if (fp.isNewcomer) {
          footprintEl.innerHTML =
            '<div class="chronicle-my-card">' +
              '<span class="chronicle-my-card__eyebrow">나의 2026 발자취 · 새로운 별</span>' +
              '<h3>' + esc(fp.name) + ' 님, 반가운 합류!</h3>' +
              '<p>' +
                (fp.firstDate ? esc(fmtDateKo(fp.firstDate)) + '에 이 방과 처음 만나셨어요. ' : '') +
                '당신이 들어오면서 우리 방의 별자리가 한 뼘 더 넓어졌습니다. ' +
                '2027년에는 이곳에서 더 많은 설렘과 실험을 함께 나누어요.' +
              '</p>' +
              (fp.coWorkers.length
                ? '<div class="chronicle-my-tags"><span>함께 인사한 동료</span>' +
                    fp.coWorkers.map(function (w) {
                      return '<button type="button" class="chronicle-peer-chip" data-open-nick="' + esc(w) + '">' + esc(w) + ' ↗</button>';
                    }).join("") +
                  '</div>'
                : '') +
              switcherHtml +
            '</div>';
        } else {
          footprintEl.innerHTML =
            '<div class="chronicle-my-card">' +
              '<span class="chronicle-my-card__eyebrow">나의 2026 발자취</span>' +
              '<h3>' + esc(fp.name) + ' 님이 밝힌 빛</h3>' +
              '<p>' +
                (fp.firstDate ? '<strong>' + esc(fmtDateKo(fp.firstDate)) + '</strong>부터 지금까지 ' : '') +
                '<strong>' + fmtNum(fp.threadCount) + '개의 주제</strong>에 마음을 보태 주셨습니다.' +
                (fp.topCats.length ? ' 특히 <strong>' + esc(fp.topCats.join(" · ")) + '</strong> 자리에서 빛났어요.' : '') +
              '</p>' +
              (fp.myApps.length
                ? '<div class="chronicle-my-tags"><span>직접 빚은 도구</span>' +
                    fp.myApps.map(function (a) { return '<em class="is-app">' + esc(a.label) + '</em>'; }).join("") +
                  '</div>'
                : '') +
              (fp.coWorkers.length
                ? '<div class="chronicle-my-tags"><span>자주 마주친 동료</span>' +
                    fp.coWorkers.map(function (w) {
                      return '<button type="button" class="chronicle-peer-chip" data-open-nick="' + esc(w) + '">' + esc(w) + ' ↗</button>';
                    }).join("") +
                  '</div>'
                : '') +
              (fp.memorableThread
                ? '<button type="button" class="chronicle-pill chronicle-pill--sm" data-jump-thread="' +
                    esc(fp.memorableThread.id) + '">가장 뜨거웠던 대화 보기 ↗</button>'
                : '') +
              switcherHtml +
            '</div>';
        }

        var selEl = footprintEl.querySelector("#chroniclePreviewNick");
        if (selEl) {
          selEl.onchange = function () {
            previewNick = selEl.value;
            if (wishApi.setNickname) {
              wishApi.setNickname(previewNick);
              var authEl = root.querySelector("#chronicleWishAuthor");
              if (authEl) authEl.textContent = previewNick;
            }
            if (focusMeOn) scene.setConstellationFocus([previewNick]);
            renderFootprint([previewNick]);
          };
        }
      }
      var activeNicks = function () { return myNicks.length ? myNicks : (previewNick ? [previewNick] : []); };
      var focusMeBtn = root.querySelector("#chronicleFocusMeBtn");
      var focusMeOn = false;
      var focusAutoLit = false;

      function setFocusMe(nextOn, silent) {
        focusMeOn = !!nextOn;
        if (focusMeBtn) {
          focusMeBtn.setAttribute("aria-pressed", focusMeOn ? "true" : "false");
          focusMeBtn.classList.toggle("is-on", focusMeOn);
          focusMeBtn.textContent = focusMeOn ? "✨ 전체 별자리 보기" : "✨ 내 별자리만 밝히기";
        }
        scene.setConstellationFocus(focusMeOn ? activeNicks() : []);
        if (!silent && audio) audio.playChime(focusMeOn ? 5 : 1);
      }

      if (focusMeBtn) {
        focusMeBtn.onclick = function () { setFocusMe(!focusMeOn, false); };
      }
      var toggleConBtn = root.querySelector("#toggleConstellationPanelBtn");
      var conBodyEl = root.querySelector("#chronicleConstellationBody");
      if (toggleConBtn && conBodyEl) {
        toggleConBtn.onclick = function () {
          var collapsed = conBodyEl.hidden;
          conBodyEl.hidden = !collapsed;
          toggleConBtn.textContent = collapsed ? "접기" : "발자취 보기";
        };
        // 좁은 화면에서는 상자가 3D 별자리를 다 덮으므로 접은 채로 시작한다
        if (isNarrow) {
          conBodyEl.hidden = true;
          toggleConBtn.textContent = "발자취 보기";
        }
      }
      renderFootprint(activeNicks());

      // ---------- 5막: 보고서 명언 카드 덱 + 자동 슬라이드 + 공감 반딧불 ----------
      var quoteStageEl = root.querySelector("#chronicleQuoteStage");
      var quoteCounterEl = root.querySelector("#quoteCounter");
      var quoteEmpathyBtn = root.querySelector("#quoteEmpathyBtn");
      var quoteEmpathyCount = root.querySelector("#quoteEmpathyCount");
      var quoteIdx = 0;
      var quoteSparks = {};
      var quoteAutoTimer = null;
      var quoteUserTouched = false;
      var voicesAutoLit = false;

      function stopQuoteAuto() {
        if (quoteAutoTimer) { clearInterval(quoteAutoTimer); quoteAutoTimer = null; }
      }

      function startQuoteAuto() {
        if (quoteAutoTimer || quoteUserTouched || story.quotes.length <= 1) return;
        quoteAutoTimer = setInterval(function () {
          quoteIdx = (quoteIdx + 1) % story.quotes.length;
          renderQuote();
        }, 5500);
      }

      function syncEmpathyUi() {
        if (!quoteEmpathyCount) return;
        var n = quoteSparks[quoteIdx] || 0;
        quoteEmpathyCount.textContent = n > 0 ? ("+" + n) : "";
      }

      function renderQuote() {
        if (!story.quotes.length) {
          quoteStageEl.innerHTML = '<p class="chronicle-muted">함께 나눈 문장들을 불러오는 중입니다.</p>';
          quoteCounterEl.textContent = "";
          return;
        }
        var q = story.quotes[quoteIdx];
        quoteStageEl.innerHTML =
          '<div class="chronicle-quote-card" id="chronicleQuoteCard">' +
            '<span class="chronicle-quote-mark" aria-hidden="true">“</span>' +
            '<blockquote>' + esc(q.text) + '</blockquote>' +
            '<div class="chronicle-quote-meta">' +
              '<span>' + esc(fmtDateKo(q.date)) + ' · 「' + esc(q.title) + '」</span>' +
              '<button type="button" class="chronicle-pill chronicle-pill--sm" data-jump-thread="' + esc(q.threadId) + '">이 대화 보기 ↗</button>' +
            '</div>' +
          '</div>';
        quoteCounterEl.textContent = (quoteIdx + 1) + " / " + story.quotes.length;
        syncEmpathyUi();
      }
      renderQuote();

      function stepQuote(delta) {
        if (!story.quotes.length) return;
        quoteUserTouched = true;
        stopQuoteAuto();
        quoteIdx = (quoteIdx + delta + story.quotes.length) % story.quotes.length;
        if (audio) audio.playChime(quoteIdx);
        renderQuote();
      }
      root.querySelector("#quotePrev").onclick = function () { stepQuote(-1); };
      root.querySelector("#quoteNext").onclick = function () { stepQuote(1); };
      var quoteRandBtn = root.querySelector("#quoteRandomBtn");
      if (quoteRandBtn) {
        quoteRandBtn.onclick = function () {
          if (story.quotes.length <= 1) return;
          quoteUserTouched = true;
          stopQuoteAuto();
          var next = quoteIdx;
          for (var tries = 0; tries < 6 && next === quoteIdx; tries++) {
            next = Math.floor(Math.random() * story.quotes.length);
          }
          quoteIdx = next;
          scene.emitEmpathySpark();
          if (audio) audio.playChime(quoteIdx);
          renderQuote();
        };
      }
      if (quoteEmpathyBtn) {
        quoteEmpathyBtn.onclick = function () {
          quoteSparks[quoteIdx] = (quoteSparks[quoteIdx] || 0) + 1;
          syncEmpathyUi();
          scene.emitEmpathySpark();
          if (audio) audio.playChime(quoteSparks[quoteIdx] + 2);
          quoteEmpathyBtn.classList.remove("is-pop");
          void quoteEmpathyBtn.offsetWidth;
          quoteEmpathyBtn.classList.add("is-pop");
        };
      }
      quoteStageEl.addEventListener("click", function (ev) {
        if (ev.target.closest("[data-jump-thread]")) return;
        stepQuote(1);
      });

      // ---------- 6막: 2027 희망의 3D 공유 크리스마스 트리 ----------
      preloadWishCardArt();
      var wishCountEl = root.querySelector("#chronicleWishCount");
      var wishChipsEl = root.querySelector("#chronicleWishChips");
      var wishSpotlightEl = root.querySelector("#chronicleWishSpotlight");
      var wishFormEl = root.querySelector("#chronicleWishForm");
      var wishInputEl = root.querySelector("#chronicleWishInput");
      var charCountEl = root.querySelector("#chronicleCharCount");
      var wishStatusEl = root.querySelector("#chronicleWishStatus");
      var wishSubmitEl = root.querySelector("#chronicleWishSubmit");
      var wishDeleteEl = root.querySelector("#chronicleWishDelete");
      var ornPickerEl = root.querySelector("#chronicleOrnamentPicker");
      var panelBodyEl = root.querySelector("#chroniclePanelBody");
      var togglePanelBtn = root.querySelector("#toggleTreePanelBtn");
      var chipsWrapEl = root.querySelector("#chronicleChipsWrap");
      var chipsMoreEl = root.querySelector("#chronicleChipsMore");
      var chipsExpanded = true; // 처음엔 이름을 모두 보여 준다(사용자 요청 2026-12-08)
      var chipsObserver = null;

      /** 이름 칩이 두 줄을 넘칠 때만 '접기/모두 보기' 단추를 보인다. 안쪽 스크롤은 만들지 않는다. */
      function syncChipsMore() {
        chipsWrapEl.classList.toggle("is-expanded", chipsExpanded);
        var overflow = wishChipsEl.scrollHeight > 64; // 두 줄(62px)을 넘는가
        chipsMoreEl.hidden = !overflow;
        chipsMoreEl.textContent = chipsExpanded ? "접기" : "모두 보기 (" + currentWishes.length + ")";
        chipsMoreEl.setAttribute("aria-expanded", chipsExpanded ? "true" : "false");
      }
      chipsMoreEl.addEventListener("click", function () {
        chipsExpanded = !chipsExpanded;
        syncChipsMore();
      });
      if (window.ResizeObserver) {
        chipsObserver = new ResizeObserver(function () { syncChipsMore(); });
        chipsObserver.observe(wishChipsEl);
      }

      var chosenOrnament = "gold";

      function setChosenOrnament(key) {
        chosenOrnament = key;
        Array.prototype.forEach.call(ornPickerEl.querySelectorAll("[data-orn]"), function (b) {
          var on = b.getAttribute("data-orn") === key;
          b.classList.toggle("is-selected", on);
          b.setAttribute("aria-checked", on ? "true" : "false");
        });
      }

      ornPickerEl.addEventListener("click", function (ev) {
        var b = ev.target.closest("[data-orn]");
        if (!b) return;
        setChosenOrnament(b.getAttribute("data-orn"));
        if (audio) audio.playChime(3);
      });

      root.querySelector(".chronicle-presets").addEventListener("click", function (ev) {
        var p = ev.target.closest("[data-preset]");
        if (!p) return;
        wishInputEl.value = p.getAttribute("data-preset");
        charCountEl.textContent = wishInputEl.value.length + " / 140";
        wishInputEl.focus();
      });

      wishInputEl.addEventListener("input", function () {
        charCountEl.textContent = wishInputEl.value.length + " / 140";
      });

      togglePanelBtn.onclick = function () {
        var collapsed = panelBodyEl.hidden;
        panelBodyEl.hidden = !collapsed;
        togglePanelBtn.textContent = collapsed ? "접기" : "소원 남기기";
      };
      if (isNarrow) {
        panelBodyEl.hidden = true;
        togglePanelBtn.textContent = "소원 남기기";
      }

      function selectWish(id) {
        selectedWishId = id || null;
        scene.highlightOrnament(selectedWishId);
        Array.prototype.forEach.call(wishChipsEl.querySelectorAll("[data-wish-id]"), function (c) {
          c.classList.toggle("is-active", c.getAttribute("data-wish-id") === selectedWishId);
        });
        var found = currentWishes.filter(function (w) { return w.id === selectedWishId; })[0];
        if (!found) {
          wishSpotlightEl.hidden = true;
          return;
        }
        var o = ornamentOf(found.ornament);
        wishSpotlightEl.hidden = false;
        wishSpotlightEl.innerHTML =
          '<div class="chronicle-wish-card">' +
            '<div class="chronicle-wish-card__head">' +
              '<span class="chronicle-wish-card__orn" style="background:' + o.color + '">' + o.symbol + '</span>' +
              '<strong>' + esc(found.nickname) + '</strong>' +
              (found.mine ? '<span class="chronicle-wish-card__me">내 장식</span>' : '') +
              '<button type="button" class="chronicle-wish-card__close" id="closeWishCard" aria-label="닫기">×</button>' +
            '</div>' +
            '<p class="chronicle-wish-card__msg">“' + esc(found.message) + '”</p>' +
            '<div class="chronicle-wish-card__foot">' +
              '<button type="button" class="chronicle-pill chronicle-pill--sm" id="saveWishPng">기념 카드 저장 (PNG)</button>' +
              '<button type="button" class="chronicle-pill chronicle-pill--sm" id="copyWishText">카톡 문구 복사</button>' +
            '</div>' +
          '</div>';
        var closeBtn = wishSpotlightEl.querySelector("#closeWishCard");
        if (closeBtn) closeBtn.onclick = function () { selectWish(null); };
        var pngBtn = wishSpotlightEl.querySelector("#saveWishPng");
        if (pngBtn) {
          pngBtn.onclick = function () {
            if (audio) audio.playChime(5);
            downloadWishCardPng(found, story.chatRoom);
            pngBtn.textContent = "저장했어요 ✓";
            setTimeout(function () { pngBtn.textContent = "기념 카드 저장 (PNG)"; }, 2200);
          };
        }
        var copyBtn = wishSpotlightEl.querySelector("#copyWishText");
        if (copyBtn) {
          copyBtn.onclick = function () {
            var txt = "🎄 2027 우리의 기록 크리스마스 트리에 장식을 걸었어요!\n" +
              "“" + found.message + "” — " + found.nickname;
            if (navigator.clipboard && navigator.clipboard.writeText) {
              navigator.clipboard.writeText(txt).then(function () {
                copyBtn.textContent = "복사했어요 ✓";
                setTimeout(function () { copyBtn.textContent = "카톡 문구 복사"; }, 2200);
              }).catch(function () {});
            }
          };
        }
      }

      function renderWishes(list) {
        currentWishes = list || [];
        scene.setWishes(currentWishes);
        wishCountEl.textContent = currentWishes.length + "개의 희망 장식이 반짝이는 중";

        var mine = currentWishes.filter(function (w) { return w.mine; })[0] || null;
        if (mine) {
          wishSubmitEl.textContent = "내 장식 고치기 ★";
          wishDeleteEl.hidden = false;
          if (!wishInputEl.value) {
            wishInputEl.value = mine.message || "";
            charCountEl.textContent = wishInputEl.value.length + " / 140";
            setChosenOrnament(mine.ornament || "gold");
          }
        } else {
          wishSubmitEl.textContent = "트리에 걸기 ★";
          wishDeleteEl.hidden = true;
        }

        if (!currentWishes.length) {
          wishChipsEl.innerHTML = '<p class="chronicle-muted">첫 번째 오너먼트의 주인공이 되어 주세요!</p>';
        } else {
          // 내 장식과 고른 장식이 접힌 두 줄 안에 보이도록 앞으로 둔다
          var ordered = currentWishes.slice().sort(function (a, b) {
            var ra = a.mine ? 0 : (a.id === selectedWishId ? 1 : 2);
            var rb = b.mine ? 0 : (b.id === selectedWishId ? 1 : 2);
            return ra - rb;
          });
          wishChipsEl.innerHTML = ordered.map(function (w) {
            var o = ornamentOf(w.ornament);
            return '<button type="button" class="chronicle-wish-chip' +
              (w.id === selectedWishId ? " is-active" : "") + (w.mine ? " is-mine" : "") +
              '" data-wish-id="' + esc(w.id) + '">' +
              '<span class="chronicle-wish-chip__dot" style="background:' + o.color + '"></span>' +
              esc(w.nickname) +
            '</button>';
          }).join("");
        }
        syncChipsMore();

        if (selectedWishId) {
          var still = currentWishes.some(function (w) { return w.id === selectedWishId; });
          if (still) selectWish(selectedWishId);
          else selectWish(null);
        }
      }

      wishChipsEl.addEventListener("click", function (ev) {
        var c = ev.target.closest("[data-wish-id]");
        if (!c) return;
        if (audio) audio.playChime(4);
        selectWish(c.getAttribute("data-wish-id"));
      });

      wishFormEl.onsubmit = function (ev) {
        ev.preventDefault();
        var msg = (wishInputEl.value || "").trim();
        if (msg.length < 2) {
          wishStatusEl.textContent = "2027년 바람을 2자 이상 적어 주세요.";
          wishInputEl.focus();
          return;
        }
        wishSubmitEl.disabled = true;
        wishStatusEl.textContent = "트리에 오너먼트를 거는 중…";
        wishApi.save(msg, chosenOrnament).then(function () {
          wishSubmitEl.disabled = false;
          wishStatusEl.textContent = "트리에 반짝이는 장식을 걸었어요! ✨";
          if (audio) audio.playOrnamentHang();
          setTimeout(function () {
            scene.burstAtWish(wishApi.uid, chosenOrnament);
            selectWish(wishApi.uid);
          }, 120);
        }, function (err) {
          wishSubmitEl.disabled = false;
          wishStatusEl.textContent = "저장하지 못했습니다: " + (err && err.message ? err.message : "잠시 후 다시 시도해 주세요");
        });
      };

      wishDeleteEl.onclick = function () {
        wishDeleteEl.disabled = true;
        wishApi.remove().then(function () {
          wishDeleteEl.disabled = false;
          wishInputEl.value = "";
          charCountEl.textContent = "0 / 140";
          wishStatusEl.textContent = "내 오너먼트를 조용히 내려놓았습니다.";
          selectWish(null);
        }, function () {
          wishDeleteEl.disabled = false;
          wishStatusEl.textContent = "내려놓지 못했습니다. 잠시 후 다시 시도해 주세요.";
        });
      };

      // 6막 트리 조명 분위기 전환 + 꼭대기 별 울리기 버튼
      var moodBarEl = root.querySelector("#chronicleTreeMoods");
      if (moodBarEl) {
        moodBarEl.addEventListener("click", function (ev) {
          var mb = ev.target.closest("[data-mood]");
          if (!mb) return;
          Array.prototype.forEach.call(moodBarEl.querySelectorAll("[data-mood]"), function (x) {
            x.classList.toggle("is-active", x === mb);
          });
          scene.setTreeMood(mb.getAttribute("data-mood"));
          if (audio) audio.playChime(4);
        });
      }
      var ringStarBtn = root.querySelector("#chronicleRingStarBtn");
      if (ringStarBtn) {
        ringStarBtn.onclick = function () {
          if (scene.triggerStarFlurry) scene.triggerStarFlurry();
          triggerTopStarCelebration();
        };
      }
      var treeAutoWelcomed = false;

      var unsubWishes = wishApi.watch(renderWishes, function () {
        wishCountEl.textContent = "공유 트리를 불러오지 못했습니다";
      });

      // ---------- 스크롤 연동 (progress 0.0 ~ 5.0) ----------
      var acts = Array.prototype.slice.call(root.querySelectorAll("[data-act]"));
      var railDots = Array.prototype.slice.call(root.querySelectorAll("#chronicleRail [data-act-jump]"));
      var currentAct = 0;

      // 3D 진행도(0~5)는 실제 막 위치로 계산한다. 예전처럼 전체 스크롤 비율 × 5 로 하면
      // 막 높이가 서로 다른 폰(3막 도구 카드가 몇 배 길다)에서 별자리 막에 도착했을 때
      // 3D 는 이미 다음 막으로 절반쯤 넘어가 있어 별자리가 제대로 보이지 않았다.
      // 긴 막에서는 읽는 동안 그 막의 3D 를 유지하고, 다음 막이 화면에 들어오는 마지막 한 화면 동안만 넘어간다.
      var actEls = Array.prototype.slice.call(root.querySelectorAll(".chronicle-act"));
      function scrollProgress() {
        var st = scroller.scrollTop;
        var vh = scroller.clientHeight || 1;
        var base = scroller.getBoundingClientRect().top - st;
        var tops = actEls.map(function (el) { return el.getBoundingClientRect().top - base; });
        var last = tops.length - 1;
        if (last < 1) return 0;
        if (st >= tops[last]) return last;
        for (var k = 0; k < last; k++) {
          if (st < tops[k + 1]) {
            var holdUntil = Math.max(tops[k], tops[k + 1] - vh);
            if (st <= holdUntil) return k;
            return k + (st - holdUntil) / Math.max(1, tops[k + 1] - holdUntil);
          }
        }
        return last;
      }

      function updateScroll() {
        var maxScroll = Math.max(1, scroller.scrollHeight - scroller.clientHeight);
        var ratio = Math.max(0, Math.min(1, scroller.scrollTop / maxScroll));
        var prog = Math.max(0, Math.min(5, scrollProgress()));
        scene.setProgress(prog);
        if (barEl) barEl.style.width = (ratio * 100).toFixed(1) + "%";

        var nearest = Math.round(prog);
        if (nearest !== currentAct) {
          currentAct = nearest;
          if (audio) audio.playActShift(currentAct);
          railDots.forEach(function (dot, i) {
            dot.classList.toggle("is-active", i === currentAct);
          });
          // 각 막에 처음 도착하면 대표 상호작용이 자연스럽게 깨어나도록 유도
          if (currentAct === 1 && !waveAutoPlayed) {
            startWaveTour();
          } else if (currentAct !== 1 && waveTimer) {
            stopWaveTour(true);
          }
          if (currentAct === 2 && !treasureAutoDrawn) {
            drawTreasureApp(true);
          }
          if (currentAct === 3 && !focusAutoLit && activeNicks().length) {
            focusAutoLit = true;
            setFocusMe(true, true);
          }
          if (currentAct === 4) {
            if (!voicesAutoLit) {
              voicesAutoLit = true;
              scene.emitEmpathySpark();
            }
            startQuoteAuto();
          } else {
            stopQuoteAuto();
          }
          if (currentAct === 5 && !treeAutoWelcomed) {
            treeAutoWelcomed = true;
            // 좁은 화면에서는 소원 카드가 트리를 가리므로 저절로 열지 않는다(오너먼트를 누르면 열린다)
            if (!isNarrow && !selectedWishId && currentWishes.length) {
              selectWish(currentWishes[0].id);
            }
          }
        }
        // 4막(별자리)·6막(트리)에서는 캔버스 드래그 회전 커서 표시
        root.classList.toggle("is-tree-act", prog > 4.35 || (prog >= 2.55 && prog <= 3.55));
      }

      scroller.addEventListener("scroll", updateScroll, { passive: true });
      updateScroll();

      // 장 점프 버튼 & 기록/동료 새 탭 바로가기 위임
      root.addEventListener("click", function (ev) {
        var jumpAct = ev.target.closest("[data-act-jump]");
        if (jumpAct) {
          var idx = parseInt(jumpAct.getAttribute("data-act-jump"), 10);
          if (acts[idx]) {
            acts[idx].scrollIntoView({ behavior: "smooth", block: "start" });
            if (audio) audio.playChime(idx);
          }
          return;
        }
        var openNick = ev.target.closest("[data-open-nick]");
        if (openNick) {
          var nick = openNick.getAttribute("data-open-nick");
          if (nick) openTimelineTab("?nick=" + encodeURIComponent(nick));
          return;
        }
        var jumpThread = ev.target.closest("[data-jump-thread]");
        if (jumpThread) {
          var tid = jumpThread.getAttribute("data-jump-thread");
          var targetThread = (d.THREAD_BY_ID && d.THREAD_BY_ID[tid]) || null;
          if (targetThread && targetThread.title) {
            openTimelineTab("?q=" + encodeURIComponent(targetThread.title));
          } else {
            destroy();
            ctx.jumpToTimeline("t-" + tid, { open: true });
          }
        }
      });

      // 나가기 버튼 & 키보드(ESC, 5막 좌우 화살표)
      function exitToArchive() {
        destroy();
        ctx.setView("summary");
      }
      root.querySelector("#chronicleExit").onclick = exitToArchive;

      function onKeyDown(ev) {
        var tag = (ev.target && ev.target.tagName || "").toLowerCase();
        var typing = tag === "input" || tag === "textarea" || tag === "select";
        if (ev.key === "Escape") {
          if (floatToastEl && !floatToastEl.hidden) { hideFloatToast(); return; }
          if (selectedWishId) { selectWish(null); return; }
          exitToArchive();
        } else if (!typing && currentAct === 4 && ev.key === "ArrowLeft") {
          ev.preventDefault();
          stepQuote(-1);
        } else if (!typing && currentAct === 4 && ev.key === "ArrowRight") {
          ev.preventDefault();
          stepQuote(1);
        }
      }
      document.addEventListener("keydown", onKeyDown);

      active = {
        root: root,
        scene: scene,
        audio: audio,
        unsubWishes: unsubWishes,
        stopTimers: function () {
          stopWaveTour(false); stopQuoteAuto(); hideFloatToast();
          if (chipsObserver) chipsObserver.disconnect();
        },
        onKeyDown: onKeyDown,
      };
    }

    return {
      renderChronicle: renderChronicle,
      destroy: destroy,
      // 테스트 및 외부 재사용을 위한 순수 큐레이션 함수
      curateStory: curateStory,
      computePersonalFootprint: computePersonalFootprint,
    };
  };
})();

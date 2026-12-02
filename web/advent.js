/* ============ 우리의 스물다섯 밤 · 2026 어드벤트 캘린더 (web/advent.js) ============
 *
 * 12월 1일부터 25일까지 하루에 문이 하나씩 열린다. 문 뒤에는 우리 방 한 해의 기록이
 * 선물처럼 들어 있다(숫자·대화·도구·사진·나의 기록). 25일에는 모두의 2027 소원이 켜진다.
 *
 * - 대화 내용·참여자 이름은 코드에 한 글자도 적지 않는다. 저장소가 공개다.
 *   모든 값은 로그인 뒤 받아 온 window.ARCHIVE(ctx.data())에서 그 자리에서 계산한다.
 * - 문이 열리는 날은 한국 시각 기준. 관리자(와 로그인 없는 로컬 미리보기)는
 *   '미리 열어 보기' 로 아직 안 열린 문도 볼 수 있다.
 * - 열어 본 문은 이 브라우저에만 기억한다(localStorage). 못 읽어도 화면은 그대로 돈다.
 * - 2027 소원은 연말 3D 전시(chronicle)와 같은 yearEndWishes 를 쓴다 — 한쪽에서 건
 *   소원이 다른 쪽에도 보인다. 새 규칙 배포가 필요 없다.
 */
(function () {
  "use strict";

  var EVENT_YEAR = 2026;
  var OPENED_KEY = "archive-advent-opened-v1";

  // 달력 위 문 자리. 진짜 어드벤트 캘린더처럼 숫자를 흩어 놓는다.
  // 1·24 는 가로 두 칸, 25 는 2×2 — 6열(PC)·5열(폰) 모두 30칸에 딱 맞는다.
  var LAYOUT = [7, 15, 1, 22, 10, 4, 18, 12, 25, 9, 3, 20, 14, 6, 24, 11, 17, 2, 23, 8, 13, 5, 19, 16, 21];
  var WIDE = { 1: 1, 24: 1 };
  var BIG = { 25: 1 };
  var TONES = ["pine", "berry", "night", "cream", "gold"];

  var ORNAMENTS = [
    { key: "gold",       label: "금빛",   color: "#F4C76B" },
    { key: "terracotta", label: "노을빛", color: "#E58E6F" },
    { key: "sage",       label: "솔잎빛", color: "#9FC08A" },
    { key: "star",       label: "별빛",   color: "#FFF0B8" },
    { key: "snow",       label: "눈빛",   color: "#BFE0F5" },
  ];
  var ORN_BY_KEY = {};
  ORNAMENTS.forEach(function (o) { ORN_BY_KEY[o.key] = o; });

  var WEEK = ["일", "월", "화", "수", "목", "금", "토"];

  // 키워드 구름에서 뺄 '행동' 낱말(대화 성격이지 주제가 아니다)
  var GENERIC_KW = /공유$|^인사$|^자료$|초대|^안내$|^질문$|^공지$/;

  // 링크 주소 → 알아보기 쉬운 이름
  var SITE_NAMES = [
    [/(^|\.)youtube\.com$|(^|\.)youtu\.be$/, "유튜브"],
    [/(^|\.)github\.(com|io)$/, "깃허브"],
    [/(^|\.)naver\.(com|me)$/, "네이버"],
    [/(^|\.)daum\.net$/, "다음"],
    [/(^|\.)google\.com$|(^|\.)goo\.gl$|(^|\.)g\.co$/, "구글"],
    [/(^|\.)facebook\.com$|(^|\.)fb\.me$/, "페이스북"],
    [/(^|\.)threads\.(net|com)$/, "스레드"],
    [/(^|\.)instagram\.com$/, "인스타그램"],
    [/(^|\.)web\.app$|(^|\.)firebaseapp\.com$/, "우리가 만든 웹앱"],
    [/(^|\.)vercel\.app$/, "버셀 앱"],
    [/(^|\.)anthropic\.com$|(^|\.)claude\.(ai|com)$/, "클로드·앤트로픽"],
    [/(^|\.)openai\.com$|(^|\.)chatgpt\.com$/, "오픈AI"],
    [/(^|\.)notion\.(so|site)$/, "노션"],
    [/(^|\.)kakao\.com$/, "카카오"],
  ];

  // ---------------------------------------------------------------- 작은 도구들
  function fmtNum(n) { return Number(n || 0).toLocaleString("ko-KR"); }
  function pad2(n) { return (n < 10 ? "0" : "") + n; }
  function isPerson(name) { return !!name && !/^\(.*\)$/.test(String(name)); }

  function todayKST() {
    try {
      return new Intl.DateTimeFormat("en-CA", {
        timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit",
      }).format(new Date());
    } catch (e) {
      var d = new Date();
      return d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate());
    }
  }
  /** 오늘까지 열린 문 수(0~25) */
  function openedUpTo(today) {
    var start = EVENT_YEAR + "-12-01", end = EVENT_YEAR + "-12-25";
    if (today < start) return 0;
    if (today > end) return 25;
    return parseInt(today.slice(8, 10), 10) || 0;
  }
  function daysBetween(a, b) {
    var t1 = Date.parse(a + "T00:00:00Z"), t2 = Date.parse(b + "T00:00:00Z");
    if (isNaN(t1) || isNaN(t2)) return 0;
    return Math.round((t2 - t1) / 86400000);
  }
  function dateKo(ymd) {
    if (!ymd || ymd.length < 10) return "";
    return parseInt(ymd.slice(0, 4), 10) + "년 " + parseInt(ymd.slice(5, 7), 10) + "월 " +
      parseInt(ymd.slice(8, 10), 10) + "일";
  }
  function dateKoShort(ymd) {
    if (!ymd || ymd.length < 10) return "";
    return parseInt(ymd.slice(5, 7), 10) + "월 " + parseInt(ymd.slice(8, 10), 10) + "일";
  }
  function monthKo(ym) {
    if (!ym || ym.length < 7) return "";
    return parseInt(ym.slice(0, 4), 10) + "년 " + parseInt(ym.slice(5, 7), 10) + "월";
  }
  function weekdayOf(ymd) {
    var t = Date.parse(ymd + "T12:00:00Z");
    return isNaN(t) ? -1 : new Date(t).getUTCDay();
  }
  function hourKo(h) {
    if (h === 0) return "자정";
    if (h === 12) return "낮 12시";
    if (h < 6) return "새벽 " + h + "시";
    if (h < 12) return "아침 " + h + "시";
    if (h < 18) return "오후 " + (h - 12) + "시";
    return "저녁 " + (h - 12) + "시";
  }
  function josa(word, a, b) {
    var s = String(word || "");
    var c = s.charCodeAt(s.length - 1);
    if (c >= 0xAC00 && c <= 0xD7A3) return s + (((c - 0xAC00) % 28) ? a : b);
    return s + a + "(" + b + ")";
  }
  /** '○○이었어요' / '○○였어요' */
  function wasKo(word) {
    var s = String(word || "");
    var c = s.charCodeAt(s.length - 1);
    var batchim = c >= 0xAC00 && c <= 0xD7A3 ? (c - 0xAC00) % 28 : /[0-9a-zA-Z)]$/.test(s) ? 1 : 0;
    return s + (batchim ? "이었어요" : "였어요");
  }
  function sum(arr) { return arr.reduce(function (s, v) { return s + (v || 0); }, 0); }
  function siteName(url) {
    var host = "";
    try { host = new URL(url).hostname.replace(/^www\.|^m\./, ""); } catch (e) { return ""; }
    for (var i = 0; i < SITE_NAMES.length; i++) {
      if (SITE_NAMES[i][0].test(host)) return SITE_NAMES[i][1];
    }
    return host;
  }
  function shuffle(list, seed) {
    var a = list.slice();
    var s = seed || 1;
    for (var i = a.length - 1; i > 0; i--) {
      s = (s * 9301 + 49297) % 233280;
      var j = Math.floor((s / 233280) * (i + 1));
      var t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }
  function readOpened() {
    try {
      var v = JSON.parse(localStorage.getItem(OPENED_KEY) || "[]");
      return Array.isArray(v) ? v : [];
    } catch (e) { return []; }
  }
  function writeOpened(list) {
    try { localStorage.setItem(OPENED_KEY, JSON.stringify(list)); } catch (e) { /* 사생활 모드 */ }
  }

  /** 로그인 없는 로컬 미리보기용 소원 저장소(메모리에만) */
  function createLocalWishApi(nick) {
    var list = [];
    var subs = [];
    function emit() { subs.forEach(function (cb) { cb(list.slice()); }); }
    return {
      mode: "local",
      nickname: nick,
      watch: function (cb) { subs.push(cb); cb(list.slice()); return function () { subs = subs.filter(function (s) { return s !== cb; }); }; },
      save: function (message, ornament) {
        list = list.filter(function (w) { return !w.mine; });
        list.push({ id: "local", mine: true, nickname: nick, message: message, ornament: ornament, updatedAtMs: Date.now() });
        emit();
        return Promise.resolve();
      },
      remove: function () { list = list.filter(function (w) { return !w.mine; }); emit(); return Promise.resolve(); },
    };
  }

  // ---------------------------------------------------------------- 데이터 모으기
  function buildModel(d, myNicks) {
    var threads = (d.THREADS || []).slice().sort(function (a, b) {
      return ((a.start_date || "") + (a.start_time || "")).localeCompare((b.start_date || "") + (b.start_time || ""));
    });
    var stats = d.STATS || {};
    var totals = stats.totals || {};
    var people = (stats.participants || []).filter(function (p) { return isPerson(p.nickname); });
    var know = d.KNOW || { nodes: [], edges: [] };
    var nodes = know.nodes || [];
    var mine = {};
    myNicks.forEach(function (n) { mine[n] = 1; });
    var myThreads = threads.filter(function (t) {
      return (t.participants || []).some(function (p) { return mine[p]; });
    });
    var me = people.filter(function (p) { return mine[p.nickname]; });
    return {
      d: d,
      threads: threads,
      totals: totals,
      monthly: stats.monthly || [],
      kinds: stats.kinds || {},
      categories: stats.categories || [],
      people: people,
      apps: nodes.filter(function (n) { return n.type === "app"; }),
      tools: nodes.filter(function (n) { return n.type === "tool"; }),
      edges: know.edges || [],
      media: d.A && d.A.media ? d.A.media : (d.MEDIA || []),
      tags: (d.TAGIDX && d.TAGIDX.tags) || (d.A && d.A.tag_index && d.A.tag_index.tags) || [],
      interests: (d.A && d.A.interests && d.A.interests.people) || [],
      myNicks: myNicks,
      mineSet: mine,
      me: me,
      myThreads: myThreads,
    };
  }

  // ---------------------------------------------------------------- 선물(문 뒤 내용)
  // 각 문: { day, icon, title(M) , build(M, h) → html, after?(root, M, h) }
  // h 는 렌더러가 넘기는 도구 묶음(esc, threadCard, bars, needMe …)
  var DOORS = [
    { day: 1, icon: "🕯️", title: function () { return "우리 방에 첫 불이 켜진 날"; },
      build: function (M, h) {
        var start = M.totals.date_start || (M.threads[0] && M.threads[0].start_date) || "";
        var firstDay = M.people.filter(function (p) { return (p.first_timestamp || "").slice(0, 10) === start; }).length;
        var days = daysBetween(start, h.today) + 1;
        return h.lead(dateKo(start) + ", 이 방에 첫 메시지가 올라왔어요.") +
          h.big([
            { n: days, unit: "일째", label: "오늘까지 함께한 날" },
            { n: firstDay, unit: "명", label: "첫날 함께 있던 사람" },
          ]) +
          (M.threads[0] ? h.sub("첫 번째로 정리된 대화") + h.threadCard(M.threads[0]) : "") +
          h.note("앞으로 스물네 밤 동안, 하루에 문 하나씩 그 뒤의 이야기를 열어 드릴게요.");
      } },

    { day: 2, icon: "🎁", title: function () { return "한 해를 숫자로 풀어 보면"; },
      build: function (M, h) {
        var t = M.totals;
        var ai = M.threads.filter(function (x) { return x.ai_checked; }).length;
        return h.lead("우리 방에 쌓인 것들을 하나씩 세어 봤어요.") +
          h.big([
            { n: t.messages, unit: "개", label: "메시지" },
            { n: M.people.length, unit: "명", label: "함께한 사람" },
            { n: M.threads.length, unit: "개", label: "정리된 대화 주제" },
            { n: M.kinds.image || t.images, unit: "장", label: "나눈 사진" },
            { n: t.urls, unit: "개", label: "건넨 링크" },
            { n: ai, unit: "편", label: "AI가 다시 확인한 보고서" },
          ], true);
      } },

    { day: 3, icon: "👣", personal: true, title: function () { return "나의 첫 발자국"; },
      build: function (M, h) {
        if (!M.me.length) return h.needMe();
        var first = M.me.map(function (p) { return p.first_timestamp || ""; }).sort()[0] || "";
        var ymd = first.slice(0, 10);
        var order = M.people.filter(function (p) { return (p.first_timestamp || "") < first; }).length + 1;
        var ft = M.myThreads[0];
        return h.lead(h.esc(h.myName()) + "님이 이 방에 처음 말을 건넨 날은 <b>" + dateKo(ymd) + "</b>이에요.") +
          h.big([
            { n: order, unit: "번째", label: "이 방에 목소리를 낸 순서" },
            { n: daysBetween(ymd, h.today) + 1, unit: "일", label: "그날부터 오늘까지" },
          ]) +
          (ft ? h.sub("내가 처음 함께한 대화") + h.threadCard(ft) : "");
      } },

    { day: 4, icon: "🔥", title: function (M) { return "가장 뜨거웠던 달"; },
      build: function (M, h) {
        var peak = M.monthly.reduce(function (a, b) { return (b.count || 0) > (a.count || 0) ? b : a; }, { count: 0 });
        var lastYear = "";
        if (peak.month) {
          var prev = (parseInt(peak.month.slice(0, 4), 10) - 1) + peak.month.slice(4);
          var pm = M.monthly.filter(function (m) { return m.month === prev; })[0];
          if (pm && pm.count && !h.partial(pm.month) && !h.partial(peak.month)) {
            lastYear = "1년 전 같은 달(" + fmtNum(pm.count) + "개)보다 <b>" +
              (Math.round(peak.count / pm.count * 10) / 10) + "배</b> 많아요.";
          }
        }
        return h.lead("<b>" + monthKo(peak.month) + "</b>, 한 달에 메시지 " + fmtNum(peak.count) + "개가 오갔어요. " + lastYear) +
          h.monthBars(M.monthly, peak.month) +
          h.note("점선 막대는 한 달을 다 채우지 못한 달이에요(첫 달·이번 달).");
      } },

    { day: 5, icon: "🛠️", title: function (M) { return "우리가 직접 만든 것 " + fmtNum(M.apps.length) + "가지"; },
      build: function (M, h) {
        var top = M.apps.slice().sort(function (a, b) { return (b.mentions || 0) - (a.mentions || 0); }).slice(0, 14);
        return h.lead("현장의 손으로 만든 앱과 결과물이 " + fmtNum(M.apps.length) + "개나 돼요. 가장 많이 이야기된 것부터 꺼내 볼게요.") +
          '<ul class="adv-tags">' + top.map(function (n) {
            return '<li><span class="adv-tag__name">' + h.esc(n.label) + "</span>" +
              (n.maker && isPerson(n.maker) ? '<span class="adv-tag__by">' + h.esc(n.maker) + "</span>" : "") + "</li>";
          }).join("") + "</ul>";
      } },

    { day: 6, icon: "📜", title: function () { return "가장 길게 이어진 대화"; },
      build: function (M, h) {
        var t = M.threads.slice().sort(function (a, b) { return (b.count || 0) - (a.count || 0); })[0];
        if (!t) return h.lead("아직 정리된 대화가 없어요.");
        return h.lead("한 주제로 메시지 <b>" + fmtNum(t.count) + "개</b>가 이어진 대화가 있었어요.") +
          h.threadCard(t, true);
      } },

    { day: 7, icon: "🧰", title: function () { return "올해 가장 많이 꺼낸 도구"; },
      build: function (M, h) {
        var top = M.tools.slice().sort(function (a, b) { return (b.mentions || 0) - (a.mentions || 0); }).slice(0, 6);
        if (!top.length) return h.lead("아직 모인 도구가 없어요.");
        return h.lead("<b>" + h.esc(top[0].label) + "</b>, 올해 우리 방 공구함에서 가장 자주 나온 도구예요.") +
          h.rank(top.map(function (n) { return { label: n.label, value: n.mentions || 0, unit: "개 대화" }; }));
      } },

    { day: 8, icon: "⏰", title: function () { return "우리 방의 시계"; },
      build: function (M, h) {
        var hours = [];
        for (var i = 0; i < 24; i++) hours.push(0);
        M.threads.forEach(function (t) {
          var hr = parseInt((t.start_time || "").slice(0, 2), 10);
          if (!isNaN(hr) && hr >= 0 && hr < 24) hours[hr] += (t.count || 1);
        });
        var peak = hours.indexOf(Math.max.apply(null, hours));
        return h.lead("<b>" + hourKo(peak) + "</b>에 가장 많은 대화가 시작됐어요. 출근길 휴대전화 속 작은 회의실이었네요.") +
          h.clock(hours, peak) +
          h.note("대화가 시작된 시각에 그 대화의 메시지 수를 더해 셌어요.");
      } },

    { day: 9, icon: "📅", title: function () { return "요일마다 다른 얼굴"; },
      build: function (M, h) {
        var w = [0, 0, 0, 0, 0, 0, 0];
        M.threads.forEach(function (t) {
          var k = weekdayOf(t.start_date || "");
          if (k >= 0) w[k] += (t.count || 1);
        });
        var order = [1, 2, 3, 4, 5, 6, 0];
        var peak = w.indexOf(Math.max.apply(null, w));
        var weekday = w[1] + w[2] + w[3] + w[4] + w[5], weekend = w[0] + w[6];
        var share = Math.round(weekday / Math.max(1, weekday + weekend) * 100);
        return h.lead("<b>" + WEEK[peak] + "요일</b>이 가장 붐볐어요. 대화의 " + share + "%가 평일에 오갔고, 주말에는 조용히 쉬었어요.") +
          h.columns(order.map(function (k) { return { label: WEEK[k], value: w[k], hot: k === peak, soft: k === 0 || k === 6 }; }));
      } },

    { day: 10, icon: "🤝", personal: true, title: function () { return "나와 가장 자주 마주친 사람들"; },
      build: function (M, h) {
        if (!M.me.length) return h.needMe();
        var co = {};
        M.myThreads.forEach(function (t) {
          (t.participants || []).forEach(function (p) {
            if (M.mineSet[p] || !isPerson(p)) return;
            co[p] = (co[p] || 0) + 1;
          });
        });
        var top = Object.keys(co).map(function (k) { return { label: k, value: co[k] }; })
          .sort(function (a, b) { return b.value - a.value; }).slice(0, 5);
        if (!top.length) return h.lead("아직 함께한 대화가 많지 않아요. 내년엔 더 자주 마주쳐요!");
        return h.lead(h.esc(h.myName()) + "님이 함께한 대화 " + fmtNum(M.myThreads.length) + "개 가운데, <b>" +
          h.esc(top[0].label) + "</b>님과 가장 자주 같은 자리에 있었어요.") +
          h.rank(top.map(function (x) { return { label: x.label + "님", value: x.value, unit: "번 함께" }; })) +
          h.note("고마운 마음을 25일 소원 전구에 적어 보는 건 어때요?");
      } },

    { day: 11, icon: "🎉", title: function () { return "가장 많은 사람이 모인 자리"; },
      build: function (M, h) {
        var t = M.threads.slice().sort(function (a, b) {
          return (b.participants || []).length - (a.participants || []).length || (b.count || 0) - (a.count || 0);
        })[0];
        if (!t) return h.lead("아직 정리된 대화가 없어요.");
        return h.lead("한 대화에 <b>" + fmtNum((t.participants || []).length) + "명</b>이 한꺼번에 말을 보탰어요.") +
          h.threadCard(t, true) +
          '<ul class="adv-chips">' + (t.participants || []).filter(isPerson).map(function (p) {
            return "<li>" + h.esc(p) + "</li>";
          }).join("") + "</ul>";
      } },

    { day: 12, icon: "💬", title: function () { return "올해의 낱말"; },
      build: function (M, h) {
        var kw = {};
        M.threads.forEach(function (t) {
          (t.keywords || []).forEach(function (k) {
            if (!k || GENERIC_KW.test(k)) return;
            kw[k] = (kw[k] || 0) + 1;
          });
        });
        var list = Object.keys(kw).map(function (k) { return { k: k, n: kw[k] }; })
          .sort(function (a, b) { return b.n - a.n; }).slice(0, 28);
        if (!list.length) return h.lead("아직 모인 낱말이 없어요.");
        var max = list[0].n, min = list[list.length - 1].n;
        var cloud = shuffle(list, 12).map(function (x) {
          var r = max === min ? 1 : (x.n - min) / (max - min);
          return '<span class="adv-word" style="--w:' + (0.85 + r * 1.55).toFixed(2) + '" title="' +
            fmtNum(x.n) + '개 대화">' + h.esc(x.k) + "</span>";
        }).join(" ");
        return h.lead("대화마다 붙은 열쇠말을 모으니, <b>" + h.esc(josa(list[0].k, "이", "가")) + "</b> 가장 크게 떠올랐어요.") +
          '<p class="adv-cloud">' + cloud + "</p>";
      } },

    { day: 13, icon: "👋", title: function () { return "새 얼굴들"; },
      build: function (M, h) {
        var by = {};
        M.people.forEach(function (p) {
          var ym = (p.first_timestamp || "").slice(0, 7);
          if (ym) by[ym] = (by[ym] || 0) + 1;
        });
        var months = M.monthly.map(function (m) { return { month: m.month, count: by[m.month] || 0 }; });
        var first = months[0] ? months[0].month : "";
        var later = months.filter(function (m) { return m.month !== first; });
        var joined = sum(later.map(function (m) { return m.count; }));
        var peak = later.reduce(function (a, b) { return b.count > a.count ? b : a; }, { count: 0 });
        return h.lead("처음 " + fmtNum(by[first] || 0) + "명으로 시작한 방에 <b>" + fmtNum(joined) + "명</b>이 새로 말을 보탰어요." +
          (peak.month ? " " + monthKo(peak.month) + "에 가장 많은 " + peak.count + "명이 왔어요." : "")) +
          h.monthBars(later, peak.month, "명") +
          h.note("처음으로 메시지를 남긴 달 기준이에요. 방이 열린 첫 달은 빼고 그렸어요.");
      } },

    { day: 14, icon: "📷", title: function () { return "한 장씩 꺼낸 사진"; },
      build: function (M, h) {
        var imgs = M.media.filter(function (m) { return m.kind === "image" && m.thumbs && m.thumbs.length; });
        var byMonth = {};
        imgs.forEach(function (m) { var k = (m.date || "").slice(0, 7); (byMonth[k] = byMonth[k] || []).push(m); });
        var seed = parseInt(h.today.replace(/-/g, ""), 10) % 9973;
        var picks = shuffle(Object.keys(byMonth).sort(), seed).slice(0, 6).sort().map(function (k, i) {
          var l = byMonth[k];
          return l[(seed + i * 7) % l.length];
        });
        return h.lead("올해 우리는 사진 " + fmtNum(M.kinds.image || imgs.length) + "장, 영상 " + fmtNum(M.kinds.video || 0) +
          "개를 나눴어요. 달마다 한 장씩 골라 왔어요.") +
          '<div class="adv-photos">' + picks.map(function (m) {
            return '<figure><img data-img="' + h.esc(m.thumbs[0]) + '" alt="사진 — ' + h.esc(m.nickname || "") + " · " +
              h.esc(m.date || "") + '" /><figcaption>' + dateKoShort(m.date || "") + " · " + h.esc(m.nickname || "") +
              "</figcaption></figure>";
          }).join("") + "</div>" +
          h.note("사진은 문을 열 때마다 다르게 골라요.");
      },
      after: function (box) { if (window.ArchiveImages) window.ArchiveImages.observe(box); } },

    { day: 15, icon: "🌟", personal: true, title: function () { return "나의 2026"; },
      build: function (M, h) {
        if (!M.me.length) return h.needMe();
        var msg = sum(M.me.map(function (p) { return p.message_count; }));
        var img = sum(M.me.map(function (p) { return p.image; }));
        var file = sum(M.me.map(function (p) { return p.file; }));
        var by = {};
        M.myThreads.forEach(function (t) { var k = (t.start_date || "").slice(0, 7); by[k] = (by[k] || 0) + 1; });
        var best = Object.keys(by).sort(function (a, b) { return by[b] - by[a] || a.localeCompare(b); })[0];
        return h.lead(h.esc(h.myName()) + "님이 올 한 해 이 방에 남긴 것들이에요.") +
          h.big([
            { n: msg, unit: "개", label: "보낸 메시지" },
            { n: M.myThreads.length, unit: "개", label: "함께한 대화" },
            { n: img, unit: "장", label: "올린 사진" },
            { n: file, unit: "개", label: "나눈 파일" },
          ], true) +
          (best ? h.note("가장 활발했던 달은 " + monthKo(best) + "이었어요(" + by[best] + "개 대화).") : "");
      } },

    { day: 16, icon: "🗺️", title: function () { return "우리가 나눈 이야기 지도"; },
      build: function (M, h) {
        var cats = M.categories.slice().filter(function (c) { return c.threads; })
          .sort(function (a, b) { return (b.threads || 0) - (a.threads || 0); });
        var total = sum(cats.map(function (c) { return c.threads; })) || 1;
        if (!cats.length) return h.lead("아직 나뉜 주제가 없어요.");
        return h.lead("가장 많은 대화는 <b>" + h.esc(wasKo(cats[0].label)) + "</b>. " + fmtNum(cats.length) + "갈래 이야기가 이렇게 나뉘어요.") +
          '<div class="adv-stack" role="img" aria-label="주제별 대화 비율">' + cats.map(function (c, i) {
            return '<span style="flex:' + c.threads + ';--i:' + i + '"></span>';
          }).join("") + "</div>" +
          '<ul class="adv-legend">' + cats.map(function (c, i) {
            return '<li style="--i:' + i + '"><i></i>' + h.esc(c.label) + " <b>" + Math.round(c.threads / total * 100) + "%</b></li>";
          }).join("") + "</ul>";
      } },

    { day: 17, icon: "🌙", title: function () { return "가장 늦은 밤, 가장 이른 아침"; },
      build: function (M, h) {
        // 새벽 5시를 하루의 시작으로 본다 — 00:30 은 '늦은 밤', 05:30 은 '이른 아침'
        function shifted(t) {
          var m = /^(\d{1,2}):(\d{2})/.exec(t.start_time || "");
          if (!m) return null;
          var v = parseInt(m[1], 10) * 60 + parseInt(m[2], 10);
          return (v - 300 + 1440) % 1440;
        }
        var withT = M.threads.filter(function (t) { return shifted(t) != null; });
        if (!withT.length) return h.lead("시각이 적힌 대화가 없어요.");
        var late = withT.slice().sort(function (a, b) { return shifted(b) - shifted(a); })[0];
        var early = withT.slice().sort(function (a, b) { return shifted(a) - shifted(b); })[0];
        return h.lead("누군가는 잠들기 전에, 누군가는 해 뜨기 전에 이 방을 찾았어요.") +
          '<div class="adv-pair">' +
          '<div><p class="adv-pair__k">🌙 가장 늦은 밤 ' + h.esc(late.start_time) + "</p>" + h.threadCard(late) + "</div>" +
          '<div><p class="adv-pair__k">🌅 가장 이른 아침 ' + h.esc(early.start_time) + "</p>" + h.threadCard(early) + "</div>" +
          "</div>";
      } },

    { day: 18, icon: "🔗", title: function () { return "함께 읽은 링크"; },
      build: function (M, h) {
        var by = {};
        var n = 0;
        M.threads.forEach(function (t) {
          (t.links || []).forEach(function (l) {
            var s = siteName(l.url || "");
            if (!s) return;
            n++;
            by[s] = (by[s] || 0) + 1;
          });
        });
        var top = Object.keys(by).map(function (k) { return { label: k, value: by[k] }; })
          .sort(function (a, b) { return b.value - a.value; }).slice(0, 6);
        if (!top.length) return h.lead("아직 모인 링크가 없어요.");
        return h.lead("서로에게 건넨 링크 " + fmtNum(M.totals.urls || n) + "개. 가장 많이 건너간 곳은 <b>" + h.esc(wasKo(top[0].label)) + "</b>.") +
          h.rank(top.map(function (x) { return { label: x.label, value: x.value, unit: "개" }; }));
      } },

    { day: 19, icon: "🏷️", title: function () { return "가장 많이 이어진 주제"; },
      build: function (M, h) {
        var top = M.tags.filter(function (t) { return !t.person && !t.place && !GENERIC_KW.test(t.tag || ""); })
          .slice().sort(function (a, b) { return (b.count || 0) - (a.count || 0); }).slice(0, 8);
        if (!top.length) return h.lead("아직 모인 태그가 없어요.");
        return h.lead("대화 " + fmtNum(top[0].count) + "개에 걸쳐 이어진 <b>" + h.esc(top[0].tag) + "</b>, 올해 우리 방의 큰 줄기였어요.") +
          h.rank(top.map(function (t) { return { label: t.tag, value: t.count || 0, unit: "개 대화" }; }));
      } },

    { day: 20, icon: "🧭", personal: true, title: function () { return "내가 가장 많이 이야기한 것"; },
      build: function (M, h) {
        if (!M.me.length) return h.needMe();
        var it = M.interests.filter(function (p) { return M.mineSet[p.nickname]; })[0];
        var tagCount = {};
        M.myThreads.forEach(function (t) { (t.tags || []).forEach(function (g) { tagCount[g] = (tagCount[g] || 0) + 1; }); });
        var personTags = {};
        M.tags.forEach(function (t) { if (t.person || t.place) personTags[t.tag] = 1; });
        var tops = Object.keys(tagCount).filter(function (k) { return !personTags[k] && !GENERIC_KW.test(k); })
          .sort(function (a, b) { return tagCount[b] - tagCount[a]; }).slice(0, 6);
        var fields = (it && it.fields) || [];
        return h.lead(h.esc(h.myName()) + "님의 한 해를 이끈 주제들이에요.") +
          (fields.length ? h.sub("특히 남들보다 자주 이야기한 분야") +
            '<ul class="adv-chips adv-chips--warm">' + fields.slice(0, 3).map(function (f) {
              return "<li>" + h.esc(f.label) + "</li>";
            }).join("") + "</ul>" : "") +
          (tops.length ? h.sub("가장 많이 함께한 주제") +
            h.rank(tops.map(function (k) { return { label: k, value: tagCount[k], unit: "개 대화" }; })) : "");
      } },

    { day: 21, icon: "🧑‍🔧", title: function () { return "무언가를 만든 사람들"; },
      build: function (M, h) {
        var made = {};
        function add(who, app) {
          if (!isPerson(who)) return;
          (made[who] = made[who] || {})[app] = 1;
        }
        var label = {};
        M.apps.forEach(function (a) { label[a.id] = a.label; if (a.maker) add(a.maker, a.id); });
        M.edges.forEach(function (e) {
          if (e.type !== "made") return;
          var s = String(e.source), t = String(e.target);
          if (s.indexOf("person:") === 0 && label[t]) add(s.slice(7), t);
        });
        var list = Object.keys(made).map(function (k) { return { who: k, apps: Object.keys(made[k]) }; })
          .sort(function (a, b) { return b.apps.length - a.apps.length; });
        if (!list.length) return h.lead("아직 기록된 만든 이가 없어요.");
        return h.lead("<b>" + fmtNum(list.length) + "명</b>이 직접 무언가를 만들어 이 방에 내놓았어요. 그 손들에 고마움을 전해요.") +
          '<ul class="adv-makers">' + list.slice(0, 8).map(function (x) {
            return '<li><b>' + h.esc(x.who) + '</b><span>' + x.apps.slice(0, 3).map(function (id) {
              return h.esc(label[id]);
            }).join(" · ") + (x.apps.length > 3 ? " 외 " + (x.apps.length - 3) + "개" : "") + "</span></li>";
          }).join("") + "</ul>";
      } },

    { day: 22, icon: "☕", title: function () { return "가장 붐볐던 하루"; },
      build: function (M, h) {
        var by = {};
        M.threads.forEach(function (t) { if (t.start_date) (by[t.start_date] = by[t.start_date] || []).push(t); });
        var best = Object.keys(by).map(function (k) { return { day: k, list: by[k], n: sum(by[k].map(function (t) { return t.count; })) }; })
          .sort(function (a, b) { return b.n - a.n; })[0];
        if (!best) return h.lead("아직 정리된 대화가 없어요.");
        var w = weekdayOf(best.day);
        return h.lead("<b>" + dateKo(best.day) + (w >= 0 ? " " + WEEK[w] + "요일" : "") + "</b>, 하루에 메시지 " + fmtNum(best.n) +
          "개가 오갔어요. 그날 무슨 이야기가 있었을까요?") +
          best.list.sort(function (a, b) { return (b.count || 0) - (a.count || 0); }).slice(0, 3).map(function (t) {
            return h.threadCard(t);
          }).join("") +
          h.note("대화가 시작된 날을 기준으로 셌어요.");
      } },

    { day: 23, icon: "🔔", title: function () { return "이 날을 기억하나요?"; },
      build: function (M, h) {
        return h.lead("한 해 가운데 하루를 무작위로 뽑아 왔어요. 종을 울리면 다른 추억이 나와요.") +
          '<div class="adv-memory" data-adv-memory></div>' +
          '<p class="adv-center"><button type="button" class="adv-btn" data-adv-reroll>🔔 다른 추억 뽑기</button></p>';
      },
      after: function (box, M, h) {
        var pool = M.threads.filter(function (t) { return (t.count || 0) >= 5 && t.summary; });
        if (!pool.length) pool = M.threads;
        var slot = box.querySelector("[data-adv-memory]");
        var btn = box.querySelector("[data-adv-reroll]");
        var last = -1;
        function roll() {
          if (!pool.length || !slot) return;
          var i = Math.floor(Math.random() * pool.length);
          if (pool.length > 1 && i === last) i = (i + 1) % pool.length;
          last = i;
          var t = pool[i];
          slot.innerHTML = '<p class="adv-memory__date">' + dateKo(t.start_date) + "</p>" + h.threadCard(t, true);
          slot.classList.remove("is-new"); void slot.offsetWidth; slot.classList.add("is-new");
        }
        if (btn) btn.onclick = roll;
        roll();
      } },

    { day: 24, icon: "✉️", title: function () { return "크리스마스 이브, 2027년에게"; },
      build: function (M, h) {
        return h.lead("내일 밤, 모두의 소원이 한꺼번에 켜져요. 2027년의 우리에게 한 줄을 남겨 주세요.") +
          '<div data-adv-wishform></div>';
      },
      after: function (box, M, h) { h.mountWishForm(box.querySelector("[data-adv-wishform]")); } },

    { day: 25, icon: "🎄", title: function () { return "메리 크리스마스"; },
      build: function (M, h) {
        var start = M.totals.date_start || "";
        var days = daysBetween(start, h.today) + 1;
        return '<p class="adv-finale">' + fmtNum(M.people.length) + "명이 " + fmtNum(days) + "일 동안 " +
          fmtNum(M.totals.messages) + "개의 메시지로 지은 한 해.<br>함께해 주셔서 고맙습니다.</p>" +
          h.sub("모두의 2027 소원") + '<div class="adv-letters" data-adv-letters></div>' +
          '<div data-adv-wishform></div>';
      },
      after: function (box, M, h) {
        h.mountLetters(box.querySelector("[data-adv-letters]"));
        h.mountWishForm(box.querySelector("[data-adv-wishform]"));
      } },
  ];
  var DOOR_BY_DAY = {};
  DOORS.forEach(function (d) { DOOR_BY_DAY[d.day] = d; });

  // ================================================================ 화면
  window.ArchiveAdvent = function (ctx) {
    var esc = ctx.esc;
    var live = null;   // 지금 열린 화면의 정리 함수들

    function destroy() {
      if (!live) return;
      live.cleanups.forEach(function (fn) { try { fn(); } catch (e) { /* 이미 정리됨 */ } });
      live = null;
    }

    function render() {
      destroy();
      var session = ctx.state.session;
      var myNicks = (session && session.user)
        ? ((session.user.nicknames && session.user.nicknames.length)
            ? session.user.nicknames
            : [session.user.nickname || session.user.name].filter(Boolean))
        : [];
      var d = ctx.data();
      var preview = !session;
      var M0 = buildModel(d, myNicks);
      // 로그인 없는 로컬 미리보기에서는 가장 말을 많이 한 사람 기준으로 '나의' 문을 보여 준다
      if (preview && !M0.me.length && M0.people.length) {
        var top = M0.people.slice().sort(function (a, b) { return (b.message_count || 0) - (a.message_count || 0); })[0];
        myNicks = [top.nickname];
        M0 = buildModel(d, myNicks);
      }
      var M = M0;
      var today = todayKST();
      var canPeek = preview || !!(session && session.admin);
      var wishApi = (session && session.wishes) ? session.wishes
        : createLocalWishApi(myNicks[0] || "미리보기 참여자");

      live = { cleanups: [], peekAll: false, wishes: [], wishSubs: [] };
      var me = live;
      var opened = readOpened();

      function unlockedDays() { return me.peekAll ? 25 : openedUpTo(today); }
      function isUnlocked(day) { return day <= unlockedDays(); }
      function myName() { return myNicks[0] || "나"; }

      // ---------------- 선물 상자 안을 그리는 도구
      var monthPartial = (function () {
        var s = M.totals.date_start || "", e = M.totals.date_end || "";
        return function (ym) {
          if (!ym) return false;
          var y = parseInt(ym.slice(0, 4), 10), mo = parseInt(ym.slice(5, 7), 10);
          var last = new Date(y, mo, 0).getDate();
          if (s && s.slice(0, 7) === ym && parseInt(s.slice(8, 10), 10) > 1) return true;
          if (e && e.slice(0, 7) === ym && parseInt(e.slice(8, 10), 10) < last) return true;
          return false;
        };
      })();

      var h = {
        esc: esc,
        today: today,
        myName: myName,
        partial: monthPartial,
        lead: function (html) { return '<p class="adv-lead">' + html + "</p>"; },
        sub: function (text) { return '<p class="adv-sub">' + esc(text) + "</p>"; },
        note: function (text) { return '<p class="adv-note">' + esc(text) + "</p>"; },
        needMe: function () {
          return '<p class="adv-lead">이 문은 나의 기록으로 채워지는 선물이에요.</p>' +
            '<p class="adv-note">대화방에서 쓰는 대화명과 이 계정이 아직 이어지지 않았어요. 관리자에게 대화명 연결을 부탁해 보세요.</p>';
        },
        big: function (items, grid) {
          return '<div class="adv-big' + (grid ? " adv-big--grid" : "") + '">' + items.map(function (x) {
            return '<div class="adv-big__item"><p class="adv-big__n"><span data-count="' + (x.n || 0) + '">' +
              fmtNum(x.n) + "</span><small>" + esc(x.unit) + "</small></p><p class=\"adv-big__l\">" + esc(x.label) + "</p></div>";
          }).join("") + "</div>";
        },
        rank: function (rows) {
          var max = Math.max.apply(null, rows.map(function (r) { return r.value; }).concat([1]));
          return '<ol class="adv-rank">' + rows.map(function (r, i) {
            return '<li><span class="adv-rank__i">' + (i + 1) + '</span><span class="adv-rank__label">' + esc(r.label) +
              '</span><span class="adv-rank__bar"><i style="--p:' + (r.value / max * 100).toFixed(1) + '%"></i></span>' +
              '<span class="adv-rank__v">' + fmtNum(r.value) + "<small>" + esc(r.unit || "") + "</small></span></li>";
          }).join("") + "</ol>";
        },
        monthBars: function (months, hot, unit) {
          var max = Math.max.apply(null, months.map(function (m) { return m.count || 0; }).concat([1]));
          return '<div class="adv-months" role="img" aria-label="달별 막대그래프">' + months.map(function (m) {
            var p = (m.count || 0) / max * 100;
            var cls = (m.month === hot ? " is-hot" : "") + (monthPartial(m.month) ? " is-partial" : "");
            var mo = parseInt(m.month.slice(5, 7), 10);
            return '<div class="adv-months__col' + cls + '" title="' + esc(monthKo(m.month)) + " · " +
              fmtNum(m.count) + (unit || "개") + '"><span class="adv-months__v">' + (m.month === hot ? fmtNum(m.count) : "") +
              '</span><i style="--p:' + Math.max(p, m.count ? 2 : 0).toFixed(1) + '%"></i><span class="adv-months__m">' +
              (mo === 1 || m === months[0] ? "<b>" + m.month.slice(2, 4) + ".</b>" : "") + mo + "</span></div>";
          }).join("") + "</div>";
        },
        columns: function (cols) {
          var max = Math.max.apply(null, cols.map(function (c) { return c.value; }).concat([1]));
          return '<div class="adv-cols">' + cols.map(function (c) {
            return '<div class="adv-cols__c' + (c.hot ? " is-hot" : "") + (c.soft ? " is-soft" : "") + '">' +
              '<i style="--p:' + (c.value / max * 100).toFixed(1) + '%"></i><span>' + esc(c.label) + "</span></div>";
          }).join("") + "</div>";
        },
        clock: function (hours, peak) {
          var max = Math.max.apply(null, hours.concat([1]));
          var cx = 110, cy = 110, r0 = 38, r1 = 100;
          var parts = hours.map(function (v, i) {
            var a = (i / 24) * Math.PI * 2 - Math.PI / 2;
            var len = r0 + (r1 - r0) * (v / max);
            var x1 = cx + Math.cos(a) * r0, y1 = cy + Math.sin(a) * r0;
            var x2 = cx + Math.cos(a) * len, y2 = cy + Math.sin(a) * len;
            return '<line x1="' + x1.toFixed(1) + '" y1="' + y1.toFixed(1) + '" x2="' + x2.toFixed(1) + '" y2="' + y2.toFixed(1) +
              '" class="' + (i === peak ? "is-hot" : "") + '"/>';
          }).join("");
          var labels = [0, 6, 12, 18].map(function (i) {
            var a = (i / 24) * Math.PI * 2 - Math.PI / 2;
            return '<text x="' + (cx + Math.cos(a) * 24).toFixed(1) + '" y="' + (cy + Math.sin(a) * 24 + 4).toFixed(1) + '">' + i + "</text>";
          }).join("");
          return '<svg class="adv-clock" viewBox="0 0 220 220" role="img" aria-label="시각별 대화 시작 분포">' +
            '<circle cx="110" cy="110" r="' + r1 + '" class="adv-clock__ring"/>' + parts + labels + "</svg>";
        },
        threadCard: function (t, withSummary) {
          if (!t) return "";
          return '<article class="adv-thread"><p class="adv-thread__meta">' + esc(dateKo(t.start_date)) +
            " · 메시지 " + fmtNum(t.count) + "개 · " + fmtNum((t.participants || []).length) + "명</p>" +
            '<h4 class="adv-thread__title">' + esc(t.title || "") + "</h4>" +
            (withSummary !== false && t.summary ? '<p class="adv-thread__sum">' + esc(t.summary) + "</p>" : "") +
            '<button type="button" class="adv-link" data-adv-jump="' + esc(t.id) + '">타임라인에서 읽기 →</button></article>';
        },
        mountWishForm: function (slot) { if (slot) mountWishForm(slot); },
        mountLetters: function (slot) { if (slot) mountLetters(slot); },
      };

      // ---------------- 뼈대
      var unlocked = unlockedDays();
      var nightsLeft = Math.max(0, daysBetween(today, EVENT_YEAR + "-12-25"));
      var statusText = unlocked === 0
        ? "12월 1일 밤, 첫 문이 열려요."
        : unlocked >= 25 ? "스물다섯 개의 문이 모두 열렸어요. 메리 크리스마스!"
          : "오늘은 " + dateKoShort(today) + " · 문 " + unlocked + "개가 열렸어요 · 크리스마스까지 " + nightsLeft + "밤";

      ctx.el.view.innerHTML =
        '<section class="adv" aria-label="우리의 스물다섯 밤, 2026 어드벤트 캘린더">' +
        '<div class="adv-sky">' +
        '<canvas class="adv-snow" aria-hidden="true"></canvas>' +
        '<header class="adv-hero">' +
        '<p class="adv-hero__eyebrow">2026 ADVENT CALENDAR</p>' +
        '<h2 class="adv-hero__title">우리의 스물다섯 밤</h2>' +
        '<p class="adv-hero__desc">12월, 하루에 문 하나씩. 우리 방의 한 해가 선물처럼 열립니다.</p>' +
        '<p class="adv-hero__status" data-adv-status>' + esc(statusText) + "</p>" +
        (canPeek ? '<button type="button" class="adv-peek" data-adv-peek aria-pressed="false">' +
          (preview ? "미리보기" : "관리자") + " · 아직 안 열린 문도 보기</button>" : "") +
        "</header>" +
        '<div class="adv-grid" role="list">' + LAYOUT.map(function (day, i) {
          var door = DOOR_BY_DAY[day];
          return '<div class="adv-cell' + (WIDE[day] ? " is-wide" : "") + (BIG[day] ? " is-big" : "") + '" role="listitem">' +
            '<button type="button" class="adv-door tone-' + TONES[(day * 7 + i) % TONES.length] + '" data-adv-day="' + day + '">' +
            '<span class="adv-door__inside" aria-hidden="true"><span class="adv-door__icon">' + door.icon + '</span>' +
            '<span class="adv-door__peek">' + esc(door.title(M)) + "</span></span>" +
            '<span class="adv-door__panel" aria-hidden="true"><span class="adv-door__num">' + day + "</span>" +
            '<span class="adv-door__lock"></span></span>' +
            '<span class="adv-sr"></span></button></div>';
        }).join("") + "</div>" +
        "</div>" +
        '<section class="adv-garland" aria-label="2027 소원 전구줄">' +
        '<div class="adv-garland__head"><h3>2027 소원 전구줄</h3><p data-adv-wishcount>소원을 불러오는 중…</p></div>' +
        '<div class="adv-garland__lines" data-adv-lines></div>' +
        '<p class="adv-garland__bubble" data-adv-bubble aria-live="polite">전구를 누르면 소원이 보여요.</p>' +
        '<div data-adv-wishform></div>' +
        "</section>" +
        '<div class="adv-modal" data-adv-modal hidden>' +
        '<div class="adv-modal__card" role="dialog" aria-modal="true" aria-labelledby="advModalTitle">' +
        '<button type="button" class="adv-modal__close" data-adv-close aria-label="닫기">×</button>' +
        '<p class="adv-modal__kicker" data-adv-kicker></p>' +
        '<h3 class="adv-modal__title" id="advModalTitle" data-adv-title></h3>' +
        '<div class="adv-modal__body" data-adv-body></div>' +
        '<div class="adv-modal__nav"><button type="button" class="adv-btn adv-btn--ghost" data-adv-prev>← 이전 문</button>' +
        '<button type="button" class="adv-btn adv-btn--ghost" data-adv-next>다음 문 →</button></div>' +
        "</div></div>" +
        '<p class="adv-toast" data-adv-toast role="status" aria-live="polite"></p>' +
        "</section>";

      var root = ctx.el.view.querySelector(".adv");
      var modal = root.querySelector("[data-adv-modal]");
      var toastEl = root.querySelector("[data-adv-toast]");
      var current = 0;
      var returnFocus = null;
      var toastTimer = 0;

      function toast(msg) {
        toastEl.textContent = msg;
        toastEl.classList.add("on");
        clearTimeout(toastTimer);
        toastTimer = setTimeout(function () { toastEl.classList.remove("on"); }, 2600);
      }
      me.cleanups.push(function () { clearTimeout(toastTimer); });

      function paintDoors() {
        var upTo = unlockedDays();
        Array.prototype.forEach.call(root.querySelectorAll("[data-adv-day]"), function (btn) {
          var day = parseInt(btn.getAttribute("data-adv-day"), 10);
          var unlockedNow = day <= upTo;
          var wasOpened = opened.indexOf(day) !== -1;
          var isToday = day === openedUpTo(today);
          btn.classList.toggle("is-locked", !unlockedNow);
          btn.classList.toggle("is-open", unlockedNow && wasOpened);
          btn.classList.toggle("is-today", unlockedNow && isToday && !wasOpened);
          var left = daysBetween(today, EVENT_YEAR + "-12-" + pad2(day));
          btn.querySelector(".adv-door__lock").textContent = unlockedNow ? "" : (left > 0 ? "D-" + left : "");
          btn.querySelector(".adv-sr").textContent = "12월 " + day + "일 문" +
            (unlockedNow ? (wasOpened ? ", 열어 봄: " + DOOR_BY_DAY[day].title(M) : ", 열 수 있음") : ", " + day + "일에 열려요");
        });
      }
      paintDoors();

      function openDoor(day, fromBtn) {
        var door = DOOR_BY_DAY[day];
        if (!door) return;
        if (!isUnlocked(day)) {
          if (fromBtn) {
            fromBtn.classList.remove("is-shake"); void fromBtn.offsetWidth; fromBtn.classList.add("is-shake");
          }
          toast("12월 " + day + "일에 열려요. 조금만 기다려 주세요 🎄");
          return;
        }
        var first = opened.indexOf(day) === -1;
        if (first && !me.peekAll) { opened.push(day); writeOpened(opened); }
        if (fromBtn && first) {
          fromBtn.classList.add("is-opening");
          paintDoors();
          setTimeout(function () { fromBtn.classList.remove("is-opening"); showGift(day); }, prefersReducedMotion() ? 0 : 650);
        } else {
          paintDoors();
          showGift(day);
        }
        if (fromBtn) returnFocus = fromBtn;
      }

      function showGift(day) {
        var door = DOOR_BY_DAY[day];
        current = day;
        root.querySelector("[data-adv-kicker]").textContent = door.icon + "  12월 " + day + "일" + (door.personal ? " · 나에게 온 선물" : "");
        root.querySelector("[data-adv-title]").textContent = door.title(M);
        var body = root.querySelector("[data-adv-body]");
        var html;
        try { html = door.build(M, h); } catch (e) {
          html = '<p class="adv-lead">이 선물을 여는 중에 문제가 생겼어요.</p>';
          if (window.console) console.warn("advent door", day, e);
        }
        body.innerHTML = html;
        if (door.after) { try { door.after(body, M, h); } catch (e2) { if (window.console) console.warn(e2); } }
        countUp(body);
        var upTo = unlockedDays();
        root.querySelector("[data-adv-prev]").disabled = day <= 1;
        root.querySelector("[data-adv-next]").disabled = day >= upTo;
        modal.hidden = false;
        document.documentElement.classList.add("adv-lock");
        body.scrollTop = 0;
        root.querySelector(".adv-modal__card").scrollTop = 0;
        root.querySelector("[data-adv-close]").focus();
      }
      function closeGift() {
        if (modal.hidden) return;
        modal.hidden = true;
        document.documentElement.classList.remove("adv-lock");
        var b = root.querySelector('[data-adv-day="' + current + '"]') || returnFocus;
        if (b && b.focus) b.focus();
      }
      me.cleanups.push(function () { document.documentElement.classList.remove("adv-lock"); });

      function countUp(scope) {
        var els = scope.querySelectorAll("[data-count]");
        if (!els.length || prefersReducedMotion()) return;
        var t0 = performance.now(), dur = 900, raf = 0;
        function tick(now) {
          var p = Math.min(1, (now - t0) / dur);
          var e = 1 - Math.pow(1 - p, 3);
          Array.prototype.forEach.call(els, function (n) {
            n.textContent = fmtNum(Math.round(parseInt(n.getAttribute("data-count"), 10) * e));
          });
          if (p < 1) raf = requestAnimationFrame(tick);
        }
        raf = requestAnimationFrame(tick);
        me.cleanups.push(function () { cancelAnimationFrame(raf); });
      }

      // ---------------- 클릭·키
      root.addEventListener("click", function (e) {
        var door = e.target.closest("[data-adv-day]");
        if (door) { openDoor(parseInt(door.getAttribute("data-adv-day"), 10), door); return; }
        if (e.target.closest("[data-adv-close]") || e.target === modal) { closeGift(); return; }
        if (e.target.closest("[data-adv-prev]")) { if (current > 1) openDoor(current - 1); return; }
        if (e.target.closest("[data-adv-next]")) { if (current < unlockedDays()) openDoor(current + 1); return; }
        var jump = e.target.closest("[data-adv-jump]");
        if (jump) {
          closeGift();
          if (ctx.jumpToTimeline) ctx.jumpToTimeline(jump.getAttribute("data-adv-jump"), { open: true });
          return;
        }
        var peek = e.target.closest("[data-adv-peek]");
        if (peek) {
          me.peekAll = !me.peekAll;
          peek.setAttribute("aria-pressed", me.peekAll ? "true" : "false");
          peek.classList.toggle("on", me.peekAll);
          paintDoors();
          toast(me.peekAll ? "미리보기: 모든 문을 열 수 있어요(열어 본 기록은 남기지 않아요)." : "오늘 날짜 기준으로 돌아왔어요.");
          return;
        }
        var bulb = e.target.closest("[data-adv-bulb]");
        if (bulb) { showBulb(bulb.getAttribute("data-adv-bulb")); }
      });
      function onKey(e) {
        if (modal.hidden) return;
        if (e.key === "Escape") { e.stopPropagation(); closeGift(); }
        else if (e.key === "ArrowLeft" && !/INPUT|TEXTAREA/.test(document.activeElement.tagName)) { if (current > 1) openDoor(current - 1); }
        else if (e.key === "ArrowRight" && !/INPUT|TEXTAREA/.test(document.activeElement.tagName)) { if (current < unlockedDays()) openDoor(current + 1); }
        else if (e.key === "Tab") {
          var f = Array.prototype.filter.call(
            modal.querySelectorAll("button:not([disabled]), textarea, input, [href]"),
            function (n) { return n.offsetParent !== null; });
          if (!f.length) return;
          var at = f.indexOf(document.activeElement);
          if (e.shiftKey && (at <= 0)) { e.preventDefault(); f[f.length - 1].focus(); }
          else if (!e.shiftKey && at === f.length - 1) { e.preventDefault(); f[0].focus(); }
        }
      }
      document.addEventListener("keydown", onKey, true);
      me.cleanups.push(function () { document.removeEventListener("keydown", onKey, true); });

      // ---------------- 소원 전구줄
      function ornOf(w) { return ORN_BY_KEY[w.ornament] || ORNAMENTS[0]; }
      function renderGarland() {
        var list = me.wishes;
        var lines = root.querySelector("[data-adv-lines]");
        var count = root.querySelector("[data-adv-wishcount]");
        count.textContent = list.length
          ? list.length + "명이 소원 전구를 걸었어요."
          : "아직 걸린 전구가 없어요. 첫 번째 불을 밝혀 주세요.";
        var per = 9;
        var rows = [];
        for (var i = 0; i < Math.max(1, Math.ceil(list.length / per)); i++) rows.push(list.slice(i * per, i * per + per));
        // 전선은 처진 줄 세 개(|sin|). 전구는 같은 함수로 높이를 구해 줄 위에 정확히 매단다.
        function wireY(x, ri) { return 3 + (14 - (ri % 2) * 3) * Math.abs(Math.sin(Math.PI * 3 * (x + ri * 7) / 100)); }
        lines.innerHTML = rows.map(function (row, ri) {
          var n = Math.max(row.length, 1);
          var pts = [];
          for (var k = 0; k <= 60; k++) pts.push((k / 60 * 100).toFixed(2) + "," + wireY(k / 60 * 100, ri).toFixed(2));
          return '<div class="adv-line"><svg viewBox="0 0 100 24" preserveAspectRatio="none" aria-hidden="true">' +
            '<polyline points="' + pts.join(" ") + '" /></svg>' +
            row.map(function (w, i) {
              var x = (i + 0.5) / n * 100;
              var y = wireY(x, ri);
              var o = ornOf(w);
              return '<button type="button" class="adv-bulb' + (w.mine ? " is-mine" : "") + '" data-adv-bulb="' + esc(w.id) +
                '" style="left:' + x.toFixed(1) + "%;top:" + (10 + y * 2).toFixed(1) + "px;--c:" + o.color + ";--d:" + ((i * 0.37 + ri * 0.21) % 2.2).toFixed(2) + 's"' +
                ' aria-label="' + esc(w.nickname || "멤버") + '님의 소원 전구"></button>';
            }).join("") + "</div>";
        }).join("");
      }
      function showBulb(id) {
        var w = me.wishes.filter(function (x) { return String(x.id) === String(id); })[0];
        var bub = root.querySelector("[data-adv-bubble]");
        if (!w) return;
        bub.innerHTML = '<b style="color:' + ornOf(w).color + '">●</b> <b>' + esc(w.nickname || "멤버") + "</b>님의 2027 소원 — " + esc(w.message);
        Array.prototype.forEach.call(root.querySelectorAll("[data-adv-bulb]"), function (b) {
          b.classList.toggle("is-picked", b.getAttribute("data-adv-bulb") === String(id));
        });
      }

      function mountLetters(slot) {
        function paint() {
          slot.innerHTML = me.wishes.length ? me.wishes.map(function (w) {
            return '<figure class="adv-letter" style="--c:' + ornOf(w).color + '"><blockquote>' + esc(w.message) + "</blockquote>" +
              "<figcaption>" + esc(w.nickname || "멤버") + "</figcaption></figure>";
          }).join("") : '<p class="adv-note">아직 걸린 소원이 없어요. 아래에서 첫 소원을 걸어 주세요.</p>';
        }
        me.wishSubs.push(paint);
        paint();
      }

      function mountWishForm(slot) {
        var mineW = function () { return me.wishes.filter(function (w) { return w.mine; })[0] || null; };
        var picked = (mineW() && mineW().ornament) || "gold";
        function paint() {
          var mw = mineW();
          if (mw && !slot.getAttribute("data-dirty")) picked = mw.ornament || picked;
          slot.innerHTML =
            '<form class="adv-wish" novalidate>' +
            '<label class="adv-wish__label">' + (mw ? "내 소원 고치기" : "나의 2027 소원") + '<textarea maxlength="140" rows="2" placeholder="예) 2027년에는 우리 기관에도 작은 자동화 하나를 꼭 들여놓기">' +
            esc(mw && !slot.getAttribute("data-dirty") ? mw.message : (slot.getAttribute("data-draft") || "")) + "</textarea></label>" +
            '<div class="adv-wish__row"><div class="adv-wish__colors" role="radiogroup" aria-label="전구 색">' +
            ORNAMENTS.map(function (o) {
              return '<button type="button" role="radio" aria-checked="' + (o.key === picked) + '" data-orn="' + o.key + '" style="--c:' + o.color + '" title="' + o.label + '"><span class="adv-sr">' + o.label + "</span></button>";
            }).join("") + "</div>" +
            '<span class="adv-wish__len"></span>' +
            (mw ? '<button type="button" class="adv-btn adv-btn--ghost" data-wish-remove>떼기</button>' : "") +
            '<button type="submit" class="adv-btn">' + (mw ? "다시 걸기" : "전구 걸기") + "</button></div>" +
            '<p class="adv-wish__msg" aria-live="polite"></p></form>';
          var ta = slot.querySelector("textarea");
          var len = slot.querySelector(".adv-wish__len");
          function upd() { len.textContent = ta.value.trim().length + "/140"; }
          ta.addEventListener("input", function () {
            slot.setAttribute("data-dirty", "1");
            slot.setAttribute("data-draft", ta.value);
            upd();
          });
          upd();
          Array.prototype.forEach.call(slot.querySelectorAll("[data-orn]"), function (b) {
            b.onclick = function () {
              picked = b.getAttribute("data-orn");
              slot.setAttribute("data-dirty", "1");
              slot.setAttribute("data-draft", ta.value);
              Array.prototype.forEach.call(slot.querySelectorAll("[data-orn]"), function (x) {
                x.setAttribute("aria-checked", x === b ? "true" : "false");
              });
            };
          });
          var msg = slot.querySelector(".adv-wish__msg");
          slot.querySelector("form").onsubmit = function (e) {
            e.preventDefault();
            var text = ta.value.trim();
            if (text.length < 2) { msg.textContent = "두 글자 이상 적어 주세요."; ta.focus(); return; }
            msg.textContent = "거는 중…";
            wishApi.save(text, picked).then(function () {
              slot.removeAttribute("data-dirty");
              slot.removeAttribute("data-draft");
              toast("소원 전구를 걸었어요 ✨");
            }, function (err) {
              msg.textContent = "걸지 못했어요. 잠시 뒤에 다시 해 주세요.";
              if (window.console) console.warn("wish save", err);
            });
          };
          var rm = slot.querySelector("[data-wish-remove]");
          if (rm) rm.onclick = function () {
            wishApi.remove().then(function () {
              slot.removeAttribute("data-dirty");
              slot.removeAttribute("data-draft");
              toast("전구를 뗐어요.");
            }, function () { msg.textContent = "떼지 못했어요. 잠시 뒤에 다시 해 주세요."; });
          };
        }
        // 입력 중에 다른 사람의 소원이 도착해도 쓰던 글이 날아가지 않게, 내 소원이 바뀔 때만 다시 그린다
        var lastMine = "";
        me.wishSubs.push(function () {
          var mw = mineW();
          var sig = mw ? mw.message + "|" + mw.ornament : "";
          if (sig === lastMine && slot.firstChild) return;
          lastMine = sig;
          paint();
        });
        lastMine = (mineW() ? mineW().message + "|" + mineW().ornament : "");
        paint();
      }

      mountWishForm(root.querySelector(".adv-garland [data-adv-wishform]"));
      renderGarland();
      try {
        var unsub = wishApi.watch(function (list) {
          if (!live || live !== me) return;
          me.wishes = list || [];
          renderGarland();
          me.wishSubs.forEach(function (fn) { fn(); });
        }, function (err) {
          var c = root.querySelector("[data-adv-wishcount]");
          if (c) c.textContent = "소원을 불러오지 못했어요.";
          if (window.console) console.warn("wishes", err);
        });
        if (typeof unsub === "function") me.cleanups.push(unsub);
      } catch (e) { if (window.console) console.warn(e); }

      // ---------------- 눈
      startSnow(root.querySelector(".adv-snow"), me);
    }

    function prefersReducedMotion() {
      return !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
    }

    function startSnow(canvas, me) {
      if (!canvas || !canvas.getContext || prefersReducedMotion()) return;
      var g = canvas.getContext("2d");
      var flakes = [], raf = 0, w = 0, hgt = 0, dpr = 1;
      function size() {
        var r = canvas.getBoundingClientRect();
        dpr = Math.min(2, window.devicePixelRatio || 1);
        w = r.width; hgt = r.height;
        canvas.width = Math.round(w * dpr); canvas.height = Math.round(hgt * dpr);
        g.setTransform(dpr, 0, 0, dpr, 0, 0);
        var want = Math.round(Math.min(110, w * hgt / 9000));
        while (flakes.length < want) flakes.push(newFlake(true));
        flakes.length = want;
      }
      function newFlake(any) {
        return { x: Math.random() * w, y: any ? Math.random() * hgt : -6, r: 0.8 + Math.random() * 2.2,
          s: 0.25 + Math.random() * 0.8, p: Math.random() * 6.28, a: 0.35 + Math.random() * 0.5 };
      }
      function tick() {
        g.clearRect(0, 0, w, hgt);
        for (var i = 0; i < flakes.length; i++) {
          var f = flakes[i];
          f.y += f.s; f.p += 0.012; f.x += Math.sin(f.p) * 0.35;
          if (f.y > hgt + 4) flakes[i] = f = newFlake(false);
          g.globalAlpha = f.a;
          g.beginPath(); g.arc(f.x, f.y, f.r, 0, 6.283); g.fillStyle = "#fff"; g.fill();
        }
        g.globalAlpha = 1;
        raf = requestAnimationFrame(tick);
      }
      function onVis() {
        cancelAnimationFrame(raf);
        if (!document.hidden) raf = requestAnimationFrame(tick);
      }
      size();
      raf = requestAnimationFrame(tick);
      var ro = window.ResizeObserver ? new ResizeObserver(size) : null;
      if (ro) ro.observe(canvas); else window.addEventListener("resize", size);
      document.addEventListener("visibilitychange", onVis);
      me.cleanups.push(function () {
        cancelAnimationFrame(raf);
        if (ro) ro.disconnect(); else window.removeEventListener("resize", size);
        document.removeEventListener("visibilitychange", onVis);
      });
    }

    return { renderAdvent: render, destroy: destroy };
  };

  // 검사용(node 에서 날짜 계산을 확인할 수 있게)
  window.ArchiveAdvent.openedUpTo = openedUpTo;
})();

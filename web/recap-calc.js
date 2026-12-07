/* ============ 나의 2026 — 리캡 계산 (web/recap-calc.js) ============
 *
 * 연말 리캡('나의 2026') 화면이 보여 줄 것을 계산한다. 화면(web/recap.js)과 떼어 둔
 * 까닭은 node 에서 불러 검사하기 위해서다(tests/recap.test.js) — 닫힌 IIFE 안에
 * 있으면 "기록이 적은 사람에게 무엇을 보여 주나" 같은 갈래를 시험할 길이 없다.
 *
 * 지키는 선
 *  - 본인 것만 센다. 남과 견주는 숫자(순위·상위 몇 %)는 만들지 않는다 —
 *    통계 화면에서 참여자 순위를 없앤 것과 같은 이유다(stats.js '나의 기록').
 *  - 문제(맞혀 보기)는 정답이 뚜렷할 때만 낸다. 1등과 2등이 비슷하면 내지 않는다.
 *    억지로 낸 문제는 "틀렸다"는 기분만 남긴다.
 *  - 보기는 정답과 멀리 떨어진 것으로 채운다. 헷갈리게 하려는 문제가 아니다.
 *  - 원문(myMessages)이 없으면(로컬 미리보기·불러오기 실패) 주제 참여만으로
 *    계산하고, 원문이 있어야만 말할 수 있는 것(시간대·남긴 말 수)은 빼 둔다.
 */
(function () {
  "use strict";

  /** 하루를 셋으로만 나눈다. 여섯 칸(stats.js MY_SLOTS)은 문제로 내기에 너무 잘다. */
  var SLOTS = [
    { id: "morning", label: "아침", icon: "🌅", hint: "5~12시" },
    { id: "day", label: "낮", icon: "☀️", hint: "12~18시" },
    { id: "night", label: "저녁·밤", icon: "🌙", hint: "18~5시" },
  ];
  /** 계절은 달력 순서대로 둔다. 보기 순서가 매번 달라 보이면 그것도 헷갈린다. */
  var SEASONS = [
    { id: "spring", label: "봄", icon: "🌸", months: [3, 4, 5] },
    { id: "summer", label: "여름", icon: "🌿", months: [6, 7, 8] },
    { id: "autumn", label: "가을", icon: "🍁", months: [9, 10, 11] },
    { id: "winter", label: "겨울", icon: "❄️", months: [12, 1, 2] },
  ];
  /** '큰 이야기'로 고르지 않는 분야 — 인사·잡담은 한 해를 대표하는 이야기가 아니다. */
  var SMALL_TALK = { chat: 1, members: 1 };

  /** '자주 꺼낸 이야기' 에 넣지 않는 말 — 어느 주제에나 붙는 흔한 꼬리표다. */
  var GENERIC_KW = {
    "사진 공유": 1, "링크 공유": 1, "동영상 공유": 1, "파일 공유": 1,
    "인사": 1, "멤버 초대": 1, "자기소개": 1, "잡담": 1,
  };

  /** 이 기준보다 적게 함께했으면 숫자보다 '방의 이야기'를 앞에 둔다. */
  var LIGHT_TOPICS = 5;

  function slotOf(time) {
    var hh = parseInt(String(time || "").slice(0, 2), 10);
    if (isNaN(hh)) return null;
    if (hh >= 5 && hh < 12) return "morning";
    if (hh >= 12 && hh < 18) return "day";
    return "night";
  }

  function seasonOf(date) {
    var m = parseInt(String(date || "").slice(5, 7), 10);
    for (var i = 0; i < SEASONS.length; i++) {
      if (SEASONS[i].months.indexOf(m) !== -1) return SEASONS[i].id;
    }
    return null;
  }

  function inYear(date, year) { return String(date || "").slice(0, 4) === String(year); }

  /** 정답이 뚜렷한가 — 전체가 넉넉하고, 1등이 2등보다 분명히 많을 때만. */
  function clearWinner(counts, ids, minTotal, minShare, minGap) {
    var total = 0;
    ids.forEach(function (k) { total += counts[k] || 0; });
    if (total < minTotal) return null;
    var sorted = ids.slice().sort(function (a, b) { return (counts[b] || 0) - (counts[a] || 0); });
    var first = (counts[sorted[0]] || 0) / total, second = (counts[sorted[1]] || 0) / total;
    if (first < minShare || first - second < minGap) return null;
    return { answer: sorted[0], share: Math.round(first * 100), total: total };
  }

  /** 정답 하나 + 가장 적었던 둘. 보기는 원래 순서(ids)대로 돌려준다. */
  function pickOptions(counts, ids, answer, n) {
    var others = ids.filter(function (k) { return k !== answer; })
      .sort(function (a, b) { return (counts[a] || 0) - (counts[b] || 0); })
      .slice(0, n - 1);
    return ids.filter(function (k) { return k === answer || others.indexOf(k) !== -1; });
  }

  /** 한 해를 대표할 만한 이야기인가 — 여럿이, 오래 나눈 것. */
  function weight(t) {
    return (t.participants || []).length * 3 + Math.min(t.count || 0, 80) / 4;
  }

  /** 분야가 겹치지 않게 큰 것부터 고른다. 한 분야가 다섯 자리를 다 차지하지 않게. */
  function pickBig(threads, n, skip) {
    var pool = threads.filter(function (t) {
      return !SMALL_TALK[t.category] && t.summary && !(skip && skip[t.id]);
    }).sort(function (a, b) { return weight(b) - weight(a) || (a.id < b.id ? -1 : 1); });
    var out = [], usedCat = {};
    pool.forEach(function (t) {
      if (out.length < n && !usedCat[t.category]) { out.push(t); usedCat[t.category] = 1; }
    });
    // 분야가 모자라면 남은 큰 것으로 채운다
    pool.forEach(function (t) { if (out.length < n && out.indexOf(t) === -1) out.push(t); });
    return out;
  }

  /**
   * 내가 자주 꺼낸 이야기 — 함께한 주제의 키워드 가운데 방 전체보다 유난히 많은 것.
   *
   * 숫자만 늘어놓은 리캡이 '사람을 숫자로만 설명한다' 는 말을 들었다(2026-12-07).
   * 무슨 이야기를 했는지 말해 주는 가장 가까운 재료가 주제 키워드다. 많이 나온 순으로만
   * 고르면 누구에게나 '데이터 보안·구글 워크스페이스' 가 나오므로, 방 전체에서의 몫과
   * 견준 쏠림(lift, 4 에서 자른다)을 곱한다. 두 주제 이상에 나온 것만 쓴다.
   *
   * 사람 이름이 든 키워드는 뺀다 — 저장 이미지에 들어가 밖으로 나갈 수 있다.
   * AI 가 쓴 한 사람 글(themes)이 있으면 화면은 그쪽을 먼저 쓴다(recap.js).
   */
  function myThemes(joined, yearThreads, n) {
    var people = [];
    var seen = {};
    yearThreads.forEach(function (t) {
      (t.participants || []).forEach(function (p) {
        p = String(p || "").trim();
        if (p.length >= 2 && !seen[p] && !/^\(.*\)$/.test(p)) { seen[p] = 1; people.push(p); }
      });
    });
    var all = {}, mine = {};
    yearThreads.forEach(function (t) {
      (t.keywords || []).forEach(function (k) { all[k] = (all[k] || 0) + 1; });
    });
    var mineN = 0;
    joined.forEach(function (t) {
      if (SMALL_TALK[t.category]) return;
      mineN++;
      (t.keywords || []).forEach(function (k) { mine[k] = (mine[k] || 0) + 1; });
    });
    var total = yearThreads.length || 1;
    return Object.keys(mine).filter(function (k) {
      if (mine[k] < 2 || GENERIC_KW[k]) return false;
      return !people.some(function (p) { return k.indexOf(p) !== -1; });
    }).map(function (k) {
      var lift = (mine[k] / (mineN || 1)) / (all[k] / total);
      return { label: k, n: mine[k], score: mine[k] * Math.min(lift, 4) };
    }).sort(function (a, b) {
      return b.score - a.score || b.n - a.n || (a.label < b.label ? -1 : 1);
    }).slice(0, n).map(function (x) { return x.label; });
  }

  /**
   * opts.names    내 대화명들(이름을 바꾼 사람은 여럿)
   * opts.threads  발행된 주제 전체
   * opts.media    사진·동영상·첨부 목록
   * opts.categories [{id,label}] — 분야 순서와 이름
   * opts.items    내 글 원문(myMessages). 없으면 null — 주제 참여만으로 계산한다
   * opts.year     몇 년을 볼지 (기본 2026)
   */
  function build(opts) {
    var year = opts.year || 2026;
    var names = opts.names || [];
    var mine = function (n) { return names.indexOf(n) !== -1; };
    var cats = opts.categories || [];
    var catLabel = {};
    cats.forEach(function (c) { catLabel[c.id] = c.label; });
    var catIds = cats.map(function (c) { return c.id; });

    var yearThreads = (opts.threads || []).filter(function (t) { return inYear(t.start_date, year); });
    var joined = yearThreads.filter(function (t) { return (t.participants || []).some(mine); });
    var joinedIds = {};
    joined.forEach(function (t) { joinedIds[t.id] = 1; });

    var items = Array.isArray(opts.items)
      ? opts.items.filter(function (m) { return inYear(m.date, year); })
      : null;
    var hasOwn = !!(items && items.length);

    var tier = !joined.length && !hasOwn ? "none" : joined.length < LIGHT_TOPICS ? "light" : "full";

    // ---- 함께한 사람 수 (이름은 돌려주지 않는다 — 숫자만 보인다)
    var mates = {};
    joined.forEach(function (t) {
      (t.participants || []).forEach(function (p) { if (!mine(p)) mates[p] = 1; });
    });

    // ---- 나눈 것
    var links = 0;
    yearThreads.forEach(function (t) {
      (t.links || []).forEach(function (l) { if (mine(l.nickname) && inYear(l.date || t.start_date, year)) links++; });
    });
    var photos = 0, videos = 0, files = 0;
    (opts.media || []).forEach(function (m) {
      if (!mine(m.nickname) || !inYear(m.date, year)) return;
      if (m.kind === "image") photos += (m.images && m.images.length) || m.count || 1;
      else if (m.kind === "video") videos += (m.videos && m.videos.length) || m.count || 1;
      else files++;
    });

    // ---- 달별 — 원문이 있으면 글 수, 없으면 함께한 주제 수
    var monthCounts = [];
    for (var mm = 1; mm <= 12; mm++) monthCounts.push(0);
    if (hasOwn) items.forEach(function (m) {
      var k = parseInt(String(m.date).slice(5, 7), 10);
      if (k) monthCounts[k - 1]++;
    });
    else joined.forEach(function (t) {
      var k = parseInt(String(t.start_date).slice(5, 7), 10);
      if (k) monthCounts[k - 1]++;
    });
    var topMonth = -1;
    monthCounts.forEach(function (v, i) { if (v && (topMonth < 0 || v > monthCounts[topMonth])) topMonth = i; });

    // ---- 문제 1: 언제 (원문이 있어야 한다)
    var slot = null;
    if (hasOwn) {
      var sc = {};
      items.forEach(function (m) { var s = slotOf(m.time); if (s) sc[s] = (sc[s] || 0) + 1; });
      var ids = SLOTS.map(function (s) { return s.id; });
      var w = clearWinner(sc, ids, 10, 0.4, 0.1);
      if (w) slot = { answer: w.answer, share: w.share, total: w.total, counts: sc, options: ids };
    }

    // ---- 문제 2: 계절
    var season = null;
    var seasonCounts = {};
    monthCounts.forEach(function (v, i) {
      var s = seasonOf(year + "-" + ("0" + (i + 1)).slice(-2) + "-01");
      seasonCounts[s] = (seasonCounts[s] || 0) + v;
    });
    var sIds = SEASONS.map(function (s) { return s.id; });
    var sw = clearWinner(seasonCounts, sIds, hasOwn ? 10 : 5, 0.35, 0.1);
    if (sw) {
      season = { answer: sw.answer, share: sw.share, total: sw.total, counts: seasonCounts,
                 options: pickOptions(seasonCounts, sIds, sw.answer, 3) };
    }

    // ---- 문제 3: 분야 (함께한 주제의 분야)
    var byCat = {};
    joined.forEach(function (t) { byCat[t.category] = (byCat[t.category] || 0) + 1; });
    var topCats = Object.keys(byCat).map(function (k) {
      return { id: k, label: catLabel[k] || k, n: byCat[k] };
    }).sort(function (a, b) { return b.n - a.n || (a.id < b.id ? -1 : 1); });
    var catQuiz = null;
    if (topCats.length && topCats[0].n >= 3 &&
        topCats[0].n >= (topCats[1] ? topCats[1].n : 0) + 2) {
      // 보기는 내가 거의 안 간 분야 중, 잡담·인사가 아닌 것으로
      var pool = catIds.filter(function (k) { return !SMALL_TALK[k] || k === topCats[0].id; });
      catQuiz = { answer: topCats[0].id, options: pickOptions(byCat, pool, topCats[0].id, 3) };
    }

    // ---- 내 한마디로 시작된 이야기 / 가장 길게 함께한 이야기
    var opened = [];
    if (hasOwn) {
      var myIds = {};
      items.forEach(function (m) { if (m.id) myIds[m.id] = 1; });
      opened = yearThreads.filter(function (t) { return myIds[t.start_msg]; })
        .sort(function (a, b) { return (b.count || 0) - (a.count || 0); });
    }
    var longest = joined.slice().sort(function (a, b) {
      return (b.count || 0) - (a.count || 0) || (a.id < b.id ? -1 : 1);
    })[0] || null;

    // ---- 올해 방의 큰 이야기 5, 함께하지 못했던 큰 이야기 3
    var big = pickBig(yearThreads, 5);
    var skip = {};
    big.forEach(function (t) { skip[t.id] = 1; });
    Object.keys(joinedIds).forEach(function (id) { skip[id] = 1; });
    var missed = tier === "full" ? [] : pickBig(yearThreads, 3, skip);

    return {
      year: year, names: names, hasOwn: hasOwn, tier: tier,
      totalTopics: yearThreads.length,
      joined: joined, joinedCount: joined.length,
      msgs: hasOwn ? items.length : null,
      items: items || [],
      mates: Object.keys(mates).length,
      shares: { links: links, photos: photos, videos: videos, files: files,
                total: links + photos + videos + files },
      months: monthCounts, monthBasis: hasOwn ? "messages" : "topics", topMonth: topMonth,
      slot: slot, season: season,
      topCats: topCats, catQuiz: catQuiz, catLabel: catLabel,
      opened: opened, longest: longest,
      themes: myThemes(joined, yearThreads, 5),
      big: big, missed: missed,
    };
  }

  var api = {
    build: build, slotOf: slotOf, seasonOf: seasonOf, myThemes: myThemes,
    SLOTS: SLOTS, SEASONS: SEASONS, LIGHT_TOPICS: LIGHT_TOPICS,
  };
  if (typeof window !== "undefined") window.RecapData = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})();

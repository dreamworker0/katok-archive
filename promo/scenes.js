/* 「우리의 기록」 소개 영상 — 장면 코드.
 *
 * seek(t) 하나로 t초 순간의 화면을 처음부터 다시 그린다. 이전 프레임 상태에 기대지 않으므로
 * render.mjs 가 프레임을 아무 순서로 찍어도 같은 그림이 나온다. CSS 전환·애니메이션은 쓰지 않는다
 * (그것들은 실제 시계를 따라가서 프레임 단위 렌더와 어긋난다).
 *
 * 화면 속 데이터는 전부 지어낸 것이다. 사람 이름은 넣지 않는다 — 저장소가 공개라서.
 */
(function () {
  "use strict";

  var TL = window.TIMELINE;
  var BAR = 240 / TL.bpm;
  var B = function (bars) { return bars * BAR; };
  var END = B(TL.endBar);
  var RENDER = /[?&]render\b/.test(location.search);
  var $ = function (id) { return document.getElementById(id); };
  var stage = $("stage");

  /* ---------- 수학 ---------- */
  function clamp(v, a, b) { a = a === undefined ? 0 : a; b = b === undefined ? 1 : b; return Math.min(b, Math.max(a, v)); }
  function lerp(a, b, p) { return a + (b - a) * p; }
  function prog(t, s, d) { return clamp((t - s) / d); }
  var E = {
    out: function (p) { return 1 - Math.pow(1 - p, 3); },
    in: function (p) { return p * p * p; },
    inOut: function (p) { return p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2; },
    quint: function (p) { return 1 - Math.pow(1 - p, 5); },
    back: function (p) { var c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * Math.pow(p - 1, 3) + c1 * Math.pow(p - 1, 2); }
  };
  function rng(seed) {
    return function () {
      seed |= 0; seed = seed + 0x6D2B79F5 | 0;
      var t = Math.imul(seed ^ seed >>> 15, 1 | seed);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }
  function hex(h) { h = h.replace("#", ""); return [0, 2, 4].map(function (i) { return parseInt(h.slice(i, i + 2), 16); }); }
  function mix(a, b, p) {
    var A = hex(a), C = hex(b);
    return "rgb(" + A.map(function (v, i) { return Math.round(lerp(v, C[i], p)); }).join(",") + ")";
  }
  function el(tag, cls, html) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (html !== undefined) n.innerHTML = html;
    return n;
  }
  function svgEl(tag, attrs) {
    var n = document.createElementNS("http://www.w3.org/2000/svg", tag);
    for (var k in attrs) n.setAttribute(k, attrs[k]);
    return n;
  }
  function vis(node, on) { node.style.visibility = on ? "visible" : "hidden"; }
  /** 나타나기: 투명도 + 아래에서 위로 */
  function rise(node, p, dy) {
    dy = dy === undefined ? 30 : dy;
    node.style.opacity = p;
    node.style.transform = "translateY(" + lerp(dy, 0, p) + "px)";
  }
  function stageScale() { return stage.getBoundingClientRect().width / 1920; }
  function posOf(node) {
    var r = node.getBoundingClientRect(), s = stage.getBoundingClientRect(), k = s.width / 1920;
    return { x: (r.left - s.left) / k, y: (r.top - s.top) / k, w: r.width / k, h: r.height / k,
             cx: (r.left - s.left + r.width / 2) / k, cy: (r.top - s.top + r.height / 2) / k };
  }
  function fmt(n) { return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ","); }

  var CAT = {
    projects: "#3b6fe0", "ai-tools": "#8b5cf6", "ai-models": "#ec4899", hwp: "#f59e0b", infra: "#14b8a6",
    "welfare-practice": "#22c55e", "news-articles": "#06b6d4", events: "#f97316", members: "#94a3b8",
    community: "#eab308", governance: "#ef4444"
  };
  var PAPER = ["#FFFDF8", "#F4EEE5", "#F4DDCF", "#E3E9DA", "#F3E2B8", "#EFD9C8"];

  /* ---------- 키네틱 글자: 「 」 안의 낱말이 타자처럼 자란다 ---------- */
  function Kin(node, segs) {
    this.node = node; this.items = []; this.n = 0;
    var idx = 0, self = this;
    segs.forEach(function (s) {
      var text = s[0], br = s[1], hl = s[2], first = idx, wrap = node;
      if (br) {
        var bl = el("span", "bl"); node.appendChild(bl);
        self.items.push({ node: bl, b: true, i: first });
        wrap = el("span", "w" + (hl ? " hl" : "")); node.appendChild(wrap);
      }
      Array.from(text).forEach(function (ch) {
        var c = el("span", "c"); c.textContent = ch; wrap.appendChild(c);
        self.items.push({ node: c, b: false, i: idx }); idx++;
      });
      if (br) { var b2 = el("span", "br"); node.appendChild(b2); self.items.push({ node: b2, b: true, i: first }); }
    });
    this.n = idx;
  }
  Kin.prototype.dur = function (cps) { return this.n / cps; };
  Kin.prototype.render = function (t, start, cps) {
    var rel = t - start;
    this.items.forEach(function (it) {
      var at = it.b ? it.i / cps - 0.07 : it.i / cps;
      var on = rel >= at;
      it.node.classList.toggle("on", on);
      if (it.b) it.node.style.transform = "scale(" + (on ? lerp(0.2, 1, E.back(prog(rel, at, 0.24))) : 0) + ")";
    });
  };
  /** 다 쳤을 때의 폭으로 고정 — 가운데 정렬한 줄이 타자 중에 흔들리지 않게 */
  Kin.prototype.lockWidth = function () {
    this.items.forEach(function (it) { it.node.classList.add("on"); it.node.style.transform = "none"; });
    this.node.style.width = Math.ceil(this.node.getBoundingClientRect().width / stageScale()) + 2 + "px";
    this.items.forEach(function (it) { it.node.classList.remove("on"); });
  };

  /* ---------- 커서 ---------- */
  var cursorReq = null;
  function cursorAt(lt, keys) {
    if (lt <= keys[0][0]) return [keys[0][1], keys[0][2]];
    for (var i = 1; i < keys.length; i++) {
      if (lt <= keys[i][0]) {
        var a = keys[i - 1], b = keys[i], p = E.inOut(prog(lt, a[0], b[0] - a[0]));
        return [lerp(a[1], b[1], p), lerp(a[2], b[2], p)];
      }
    }
    var z = keys[keys.length - 1]; return [z[1], z[2]];
  }
  function useCursor(lt, keys, clicks, appear, hide) {
    if (lt < appear || (hide !== undefined && lt > hide)) return;
    var xy = cursorAt(lt, keys);
    var op = prog(lt, appear, 0.2) * (hide !== undefined ? 1 - prog(lt, hide - 0.2, 0.2) : 1);
    cursorReq = { x: xy[0], y: xy[1], lt: lt, clicks: clicks || [], op: op };
  }
  function applyCursor() {
    var c = $("cursor"), r = $("ripple");
    if (!cursorReq) { c.style.display = "none"; r.style.display = "none"; return; }
    var q = cursorReq, press = 1, rip = null;
    q.clicks.forEach(function (ct) {
      var d = q.lt - ct;
      if (Math.abs(d) < 0.09) press = 0.82;
      if (d >= 0 && d < 0.5) rip = d / 0.5;
    });
    c.style.display = "block"; c.style.opacity = q.op;
    // 화살표 끝(뷰박스 4,2)이 좌표에 오도록
    c.style.transform = "translate(" + (q.x - 7.7) + "px," + (q.y - 3.8) + "px) scale(" + press + ")";
    if (rip !== null) {
      r.style.display = "block"; r.style.left = q.x + "px"; r.style.top = q.y + "px";
      r.style.opacity = 1 - rip; r.style.transform = "scale(" + lerp(0.3, 1.5, E.out(rip)) + ")";
    } else r.style.display = "none";
  }

  /* =====================================================================
   * 1–2. 흘러가는 대화 → 멈춰서 종잇조각이 된다
   * ===================================================================== */
  var POOL = [
    "이거 한번 써 보세요 👉 링크", "한글 공문 자동화 드디어 성공했어요!", "어제 그 프롬프트 다시 올려 주실 수 있나요?", "#photo",
    "오늘 화상회의 저녁 8시예요", "ㅋㅋㅋㅋ 대박", "클로드 요금제 바뀌었대요", "구글 시트랑 연동하는 법 있을까요?",
    "#file:출석부_v3.xlsx", "와 이거 진짜 편하네요", "앱스스크립트 오류 봐 주실 분 🙏", "그 링크 다시 공유 부탁드려요",
    "해커톤 신청 오늘까지예요", "제미나이로도 되나요?", "감사합니다!", "#photo", "지난번 그 얘기 어디 있었죠?",
    "깃허브에 올려 뒀어요", "다들 수고 많으셨어요", "상담 기록에 AI 써도 괜찮을까요?", "#file:공문서식.hwpx",
    "저도 해 봤는데 잘 돼요", "영상으로 찍어서 올릴게요", "오 저도 궁금했어요", "내일 시연해 볼게요", "#photo",
    "이 앱 이름이 뭐였죠?", "링크가 안 열려요 ㅠㅠ"
  ];
  var COLS = [{ x: 140, y0: 30, f: 1.0 }, { x: 725, y0: -70, f: 1.12 }, { x: 1310, y0: 10, f: 0.94 }];
  var bubbles = [], colEls = [];
  var T4 = B(4), V4 = 60 + 80 * B(4), DEC = 0.7;
  function scrollOff(t) {
    if (t <= T4) return 60 * t + 40 * t * t;
    var d = Math.min(t - T4, DEC);
    return 60 * T4 + 40 * T4 * T4 + V4 * d - (V4 / (2 * DEC)) * d * d;
  }
  function scrollVel(t) { return t <= T4 ? 60 + 80 * t : Math.max(0, V4 * (1 - (t - T4) / DEC)); }

  function photoSvg(r) {
    var bg = PAPER[Math.floor(r() * PAPER.length)];
    return '<svg viewBox="0 0 300 210"><rect width="300" height="210" fill="' + bg + '"/>' +
      '<circle cx="' + (200 + r() * 60) + '" cy="60" r="26" fill="#F3E2B8"/>' +
      '<polygon points="0,210 90,110 160,170 220,120 300,190 300,210" fill="#879D78" opacity=".8"/>' +
      '<polygon points="0,210 60,160 130,210" fill="#CA7154" opacity=".55"/></svg>';
  }
  function buildBubbles() {
    var host = $("bubbles"), r = rng(7);
    COLS.forEach(function (col, ci) {
      var c = el("div", "col"); c.style.left = col.x + "px"; host.appendChild(c); colEls.push(c);
      for (var i = 0; i < 60; i++) {
        var txt = POOL[(i * 5 + ci * 9) % POOL.length], mine = r() < 0.32, b;
        if (txt === "#photo") { b = el("div", "bub photo", photoSvg(r)); }
        else if (txt.indexOf("#file:") === 0) { b = el("div", "bub file", "<i></i><span>" + txt.slice(6) + "</span>"); }
        else { b = el("div", "bub"); b.textContent = txt; }
        b.style[mine ? "right" : "left"] = "0px";
        var base = mine ? "#F4DDCF" : "#FFFDF8";
        b.style.background = base;
        c.appendChild(b);
        bubbles.push({ node: b, col: ci, base: base, paper: PAPER[Math.floor(r() * PAPER.length)],
                       rot: (r() - 0.5) * 14, jx: (r() - 0.5) * 70, jy: (r() - 0.5) * 30, y: 0, h: 0 });
      }
    });
  }
  function layoutBubbles() {
    var y = COLS.map(function (c) { return c.y0; });
    var k = stageScale();
    bubbles.forEach(function (b) {
      b.h = b.node.getBoundingClientRect().height / k;
      b.y = y[b.col]; b.node.style.top = b.y + "px"; y[b.col] += b.h + 26;
    });
  }
  function renderBubbles(t) {
    var off = scrollOff(t), blur = clamp((scrollVel(t) - 260) / 150, 0, 3.2);
    var morph = E.inOut(prog(t, T4, 0.75));
    colEls.forEach(function (c, i) {
      c.style.transform = "translateY(" + (-off * COLS[i].f) + "px)";
      c.style.filter = blur > 0.05 ? "blur(" + blur.toFixed(2) + "px)" : "none";
    });
    bubbles.forEach(function (b) {
      var sy = b.y - off * COLS[b.col].f;
      if (sy < -320 || sy > 1400) return;
      var p = morph;
      b.node.style.transform = "translate(" + (b.jx * p) + "px," + (b.jy * p) + "px) rotate(" + (b.rot * p) + "deg)";
      b.node.style.borderRadius = lerp(26, 5, p) + "px";
      b.node.style.background = mix(b.base, b.paper, p);
      b.node.style.color = "rgba(60,51,44," + lerp(1, 0.28, p) + ")";
      b.node.style.boxShadow = "0 " + lerp(2, 12, p) + "px " + lerp(0, 26, p) + "px rgba(62,49,38," + lerp(0.04, 0.13, p) + ")";
    });
  }

  var K = {};
  function kin(id, segs) { K[id] = new Kin($(id), segs); return K[id]; }

  function renderHook(lt, t) {
    renderBubbles(t);
    $("veil").style.opacity = E.out(prog(lt, B(0.8), B(0.25)));
    vis($("k-hook1"), true); vis($("k-hook2"), true); vis($("k-flow1"), false); vis($("k-flow2"), false);
    K["k-hook1"].render(lt, B(1), 15);
    K["k-hook2"].render(lt, B(2), 14);
  }
  function renderFlow(lt, t) {
    renderBubbles(t);
    $("veil").style.opacity = 1;
    vis($("k-hook1"), false); vis($("k-hook2"), false); vis($("k-flow1"), true); vis($("k-flow2"), true);
    K["k-flow1"].render(lt, 0.02, 13);
    K["k-flow2"].render(lt, B(1), 12);
    $("k-flow1").style.color = mix("#3C332C", "#99887A", E.out(prog(lt, B(1), 0.4)));
  }

  /* =====================================================================
   * 3. 로고 + 앱 첫 화면
   * ===================================================================== */
  function renderLogo(lt) {
    var p = E.out(prog(lt, 0, 0.5));
    var card = $("logo-card");
    card.style.opacity = p;
    card.style.transform = "scale(" + (lerp(0.94, 1, p) * lerp(1, 1.025, prog(lt, 0.5, B(2)))) + ")";
    var pi = E.out(prog(lt, 0.05, 0.9));
    $("logo-img-in").style.transform = "translateX(" + lerp(90, 0, pi) + "px) scale(" + lerp(1.12, 1, E.out(prog(lt, 0, 3))) + ")";
    $("logo-img").style.opacity = pi;
    var ic = $("logo-icon"), pc = prog(lt, 0.05, 0.42);
    ic.style.transform = "scale(" + (pc > 0 ? E.back(pc) : 0) + ") rotate(" + lerp(-14, 0, E.out(pc)) + "deg)";
    Array.prototype.forEach.call(ic.querySelectorAll(".ln"), function (ln, i) {
      ln.style.transformBox = "fill-box"; ln.style.transformOrigin = "0 50%";
      ln.style.transform = "scaleX(" + E.out(prog(lt, 0.3 + i * 0.08, 0.3)) + ")";
    });
    rise($("logo-word"), E.out(prog(lt, 0.15, 0.5)));
    rise($("logo-eyebrow"), E.out(prog(lt, 0.5, 0.5)), 16);
    K["k-logo1"].render(lt, B(0.5), 16);
    K["k-logo2"].render(lt, B(0.875), 16);
  }

  /* =====================================================================
   * 4. 흩어진 대화를 주제별로 — 종잇조각이 날아와 분류 칩이 된다
   * ===================================================================== */
  var GROUPS = [
    ["만들기·기술", [["프로젝트·결과물", "projects", 1040], ["한글(HWP) 문서 자동화", "hwp", 126], ["인프라·클라우드·하드웨어", "infra", 339]]],
    ["AI 도구·모델", [["AI 코딩 도구·에이전트", "ai-tools", 445], ["AI 모델·요금제", "ai-models", 289]]],
    ["실천·제도", [["사회복지 실천·현장 적용", "welfare-practice", 383], ["AI 정책·윤리·보안", "governance", 190]]],
    ["모임·나눔", [["모임·교육·해커톤", "events", 396], ["신규 멤버·인사", "members", 176], ["커뮤니티·아카이빙 운영", "community", 191], ["뉴스·자료 공유", "news-articles", 91]]]
  ];
  var chips = [], groupLabels = [], scraps = [];
  function buildSort() {
    var host = $("sort-groups"), k = 0;
    GROUPS.forEach(function (g) {
      var wrap = el("div"); wrap.style.marginBottom = "34px";
      var lab = el("div", "", g[0]);
      lab.style.cssText = "font-size:25px;font-weight:700;color:var(--ink-faint);margin-bottom:14px";
      wrap.appendChild(lab); groupLabels.push({ node: lab, first: k });
      var row = el("div"); row.style.cssText = "display:flex;gap:16px;flex-wrap:wrap";
      g[1].forEach(function (c) {
        var ch = el("span", "chip", '<span class="dot" style="background:' + CAT[c[1]] + '"></span>' + c[0] +
          ' · <span class="n">0</span>');
        ch.style.transformOrigin = "50% 50%";
        row.appendChild(ch);
        chips.push({ node: ch, num: ch.querySelector(".n"), total: c[2], color: CAT[c[1]], at: 0.62 + k * 0.13 });
        k++;
      });
      wrap.appendChild(row); host.appendChild(wrap);
    });
    var sh = $("sort-scraps"), r = rng(21);
    chips.forEach(function (c, ci) {
      for (var j = 0; j < 3; j++) {
        var s = el("div"); s.className = "abs";
        s.style.cssText += ";width:58px;height:40px;border-radius:4px;box-shadow:0 6px 14px rgba(62,49,38,.12)";
        s.style.background = PAPER[Math.floor(r() * PAPER.length)];
        sh.appendChild(s);
        var side = r();
        scraps.push({ node: s, chip: ci, at: c.at - 0.42 + j * 0.06, rot: (r() - 0.5) * 120,
          sx: side < 0.5 ? r() * 1920 : (r() < 0.5 ? -80 : 2000), sy: side < 0.5 ? 1140 : 300 + r() * 700 });
      }
    });
  }
  function measureSort() { chips.forEach(function (c) { var p = posOf(c.node); c.cx = p.cx; c.cy = p.cy; }); }
  function renderSort(lt) {
    K["k-sort"].render(lt, 0.05, 18);
    chips.forEach(function (c) {
      var p = prog(lt, c.at, 0.36);
      c.node.style.opacity = clamp(p * 3);
      c.node.style.transform = "scale(" + (p > 0 ? lerp(0.55, 1, E.back(p)) : 0.55) + ")";
      c.node.style.borderColor = mix(c.color, "#E7DDD1", E.out(prog(lt, c.at + 0.1, 0.6)));
      c.num.textContent = Math.round(c.total * E.out(prog(lt, c.at, 1.0)));
    });
    groupLabels.forEach(function (g) { rise(g.node, E.out(prog(lt, chips[g.first].at - 0.1, 0.4)), 14); });
    scraps.forEach(function (s) {
      var c = chips[s.chip], p = prog(lt, s.at, 0.42);
      if (p <= 0 || p >= 1) { s.node.style.display = "none"; return; }
      var q = E.inOut(p);
      s.node.style.display = "block";
      s.node.style.left = lerp(s.sx, c.cx, q) - 29 + "px";
      s.node.style.top = lerp(s.sy, c.cy, q) - 20 + "px";
      s.node.style.transform = "rotate(" + lerp(s.rot, 0, q) + "deg) scale(" + lerp(1.1, 0.35, q) + ")";
    });
  }

  /* =====================================================================
   * 5. 기능 시연 — 왼쪽 문구, 오른쪽 앱 화면 (네 장면 × 2마디)
   * ===================================================================== */
  var CAPS = [
    ["타임라인", [["놓친 대화는"]], [["한 장 요약", true, true], ["으로"]]],
    ["AI 검증 주석", [["링크는 AI가"]], [["직접 열어", true, true], [" 확인"]]],
    ["관계망", [["누가 "], ["무엇을", true, true]], [["만들었는지 한눈에"]]],
    ["검색 · 갤러리 · 첨부파일", [["그때 그"]], [["사진·파일", true, true], ["까지"]]]
  ];
  var caps = [];
  var PAGES = ["pg-a", "pg-b", "pg-c", "pg-d"];
  var LINKS = [["ai.google.dev/pricing", "ok"], ["blog.example.kr/gemini-free", "ok"], ["youtu.be/동영상 링크", "fail"]];
  var GN = {}, GE = [];
  var FEAT = {};

  function buildFeatures() {
    var host = $("feat-caps");
    CAPS.forEach(function (c, i) {
      var box = el("div", "abs"); box.style.cssText = "left:0;top:0;width:700px;height:1080px";
      var eb = el("div", "eyebrow abs", c[0]); eb.style.cssText += ";left:4px;top:330px;font-size:26px";
      var l1 = el("div", "kin abs"); l1.style.cssText = "left:0;top:388px;font-size:76px";
      var l2 = el("div", "kin abs"); l2.style.cssText = "left:0;top:488px;font-size:76px";
      box.appendChild(eb); box.appendChild(l1); box.appendChild(l2); host.appendChild(box);
      caps.push({ box: box, eb: eb, k1: new Kin(l1, c[1]), k2: new Kin(l2, c[2]) });
    });

    // B: 링크 확인 줄
    var lh = $("b-links");
    LINKS.forEach(function (L) {
      var row = el("div");
      row.style.cssText = "display:flex;align-items:center;gap:18px;padding:20px 4px;border-bottom:1.5px solid var(--line);font-size:26px";
      row.innerHTML = '<svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="#99887A" stroke-width="2.2" stroke-linecap="round">' +
        '<path d="M10 14a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-1 1"/><path d="M14 10a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l1-1"/></svg>' +
        '<span style="flex:1;color:var(--ink)">' + L[0] + '</span>' +
        '<span class="st-wait" style="color:var(--ink-faint);font-size:22px;display:flex;align-items:center;gap:10px">' +
        '<svg class="spin" width="24" height="24" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9" fill="none" stroke="#D6C8BA" stroke-width="3"/>' +
        '<path d="M12 3a9 9 0 0 1 9 9" fill="none" stroke="#CA7154" stroke-width="3" stroke-linecap="round"/></svg>확인 중</span>' +
        (L[1] === "ok"
          ? '<span class="st-done" style="padding:6px 16px;border-radius:999px;background:var(--sage-soft);color:#5E7550;font-size:22px;font-weight:700">✓ 열어서 확인</span>'
          : '<span class="st-done" style="padding:6px 16px;border-radius:999px;background:var(--surface-2);color:var(--ink-faint);font-size:22px;font-weight:700">열지 못함 · 단정하지 않음</span>');
      lh.appendChild(row);
    });

    // C: 관계망
    var svg = $("graph");
    var nodes = [
      ["t1", "topic", 300, 300, "프로젝트·결과물", "projects", "up"], ["t2", "topic", 660, 250, "AI 코딩 도구", "ai-tools", "up"],
      ["t3", "topic", 650, 580, "한글 문서 자동화", "hwp"], ["t4", "topic", 280, 610, "사회복지 실천", "welfare-practice"],
      ["t5", "topic", 480, 770, "모임·해커톤", "events"],
      ["a1", "app", 470, 430, "출석부 앱"], ["a2", "app", 810, 450, "공문 매크로"],
      ["a3", "app", 140, 450, "후원자 관리 시트"], ["a4", "app", 440, 170, "상담일지 요약"],
      ["o1", "tool", 790, 130, "클로드 코드"], ["o2", "tool", 180, 170, "앱스스크립트"],
      ["o3", "tool", 130, 740, "구글 시트"], ["o4", "tool", 830, 720, "제미나이"],
      ["p1", "person", 380, 330], ["p2", "person", 565, 345], ["p3", "person", 545, 520], ["p4", "person", 375, 545],
      ["p5", "person", 245, 420], ["p6", "person", 705, 395], ["p7", "person", 570, 680], ["p8", "person", 330, 745],
      ["p9", "person", 735, 650], ["p10", "person", 600, 140]
    ];
    var edges = [
      ["a1", "t1"], ["a1", "t4"], ["a1", "t2"], ["a1", "p1"],
      ["a2", "t3"], ["a2", "p6"], ["a2", "o1"], ["a3", "t1"], ["a3", "o3"], ["a3", "p5"],
      ["a4", "t2"], ["a4", "t4"], ["a4", "p10"], ["t1", "p2"], ["t2", "p10"], ["t3", "p3"], ["t4", "p4"],
      ["t5", "p7"], ["t5", "p8"], ["t3", "p9"], ["t2", "o1"], ["t3", "o4"], ["t4", "o3"], ["t1", "o2"],
      ["t5", "p4"], ["t1", "p5"], ["t2", "p6"], ["t3", "p7"], ["t4", "p8"]
    ];
    var gWrap = svgEl("g", {}), gE = svgEl("g", {}), gN = svgEl("g", {});
    gWrap.appendChild(gE); gWrap.appendChild(gN); svg.appendChild(gWrap); FEAT.gWrap = gWrap;
    nodes.forEach(function (n) {
      var g = svgEl("g", {}), kind = n[1], shape, label = null;
      if (kind === "topic") {
        shape = svgEl("circle", { r: 30, fill: "#FFFDF8", stroke: CAT[n[5]], "stroke-width": 7 });
        label = svgEl("text", { y: n[6] === "up" ? -46 : 62, "text-anchor": "middle", "font-size": 22, "font-weight": 800, fill: "#3C332C" });
      } else if (kind === "app") {
        shape = svgEl("rect", { x: -17, y: -17, width: 34, height: 34, rx: 5, fill: "#CA7154", transform: "rotate(45)" });
        label = svgEl("text", { y: 48, "text-anchor": "middle", "font-size": 21, "font-weight": 700, fill: "#706257" });
      } else if (kind === "tool") {
        shape = svgEl("rect", { x: -14, y: -14, width: 28, height: 28, rx: 7, fill: "#879D78" });
        label = svgEl("text", { y: 42, "text-anchor": "middle", "font-size": 20, "font-weight": 600, fill: "#99887A" });
      } else {
        shape = svgEl("circle", { r: 11, fill: "#B8AA9C" });
      }
      g.appendChild(shape);
      if (label) { label.textContent = n[4]; label.setAttribute("font-family", "Noto Sans KR"); g.appendChild(label); }
      gN.appendChild(g);
      GN[n[0]] = { g: g, x: n[2], y: n[3], kind: kind, delay: 0.1 + Math.hypot(n[2] - 470, n[3] - 430) / 900 };
    });
    edges.forEach(function (e, i) {
      var a = GN[e[0]], b = GN[e[1]];
      var line = svgEl("line", { x1: a.x, y1: a.y, x2: b.x, y2: b.y, stroke: "#D6C8BA", "stroke-width": 2.4, "stroke-linecap": "round" });
      var len = Math.hypot(a.x - b.x, a.y - b.y);
      line.setAttribute("stroke-dasharray", len);
      gE.appendChild(line);
      GE.push({ line: line, len: len, i: i, focus: e[0] === "a1" || e[1] === "a1" });
    });
    FEAT.near = { a1: true };
    edges.forEach(function (e) { if (e[0] === "a1") FEAT.near[e[1]] = true; if (e[1] === "a1") FEAT.near[e[0]] = true; });
    // 범례
    var lg = svgEl("text", { x: 40, y: 56, "font-size": 21, fill: "#99887A", "font-family": "Noto Sans KR", "font-weight": 600 });
    lg.textContent = "● 주제   ◆ 앱   ■ 도구   • 사람";
    svg.appendChild(lg);

    // D: 사진 · 첨부
    var grid = $("d-grid"), r = rng(5);
    for (var i = 0; i < 6; i++) {
      var th = el("div"); th.style.cssText = "height:150px;border-radius:16px;overflow:hidden;border:1.5px solid var(--line)";
      var bg = PAPER[(i * 2 + 1) % PAPER.length];
      var inner = i % 3 === 0
        ? '<rect width="260" height="150" fill="#FFFDF8"/><rect x="70" y="14" width="120" height="136" fill="#fff" stroke="#E7DDD1"/>' +
          '<rect x="86" y="34" width="88" height="7" rx="3" fill="#3b6fe0" opacity=".6"/><rect x="86" y="52" width="80" height="5" rx="2" fill="#D6C8BA"/>' +
          '<rect x="86" y="64" width="84" height="5" rx="2" fill="#D6C8BA"/><rect x="86" y="76" width="60" height="5" rx="2" fill="#D6C8BA"/>'
        : i % 3 === 1
          ? '<rect width="260" height="150" fill="' + bg + '"/><rect x="96" y="12" width="68" height="128" rx="12" fill="#3C332C"/>' +
            '<rect x="101" y="22" width="58" height="108" rx="6" fill="#FFFDF8"/><rect x="108" y="34" width="44" height="18" rx="4" fill="#CA7154" opacity=".7"/>' +
            '<rect x="108" y="60" width="44" height="6" rx="3" fill="#D6C8BA"/><rect x="108" y="72" width="34" height="6" rx="3" fill="#D6C8BA"/>'
          : '<rect width="260" height="150" fill="' + bg + '"/><circle cx="' + (180 + r() * 40) + '" cy="44" r="20" fill="#F3E2B8"/>' +
            '<polygon points="0,150 80,70 140,120 200,80 260,140 260,150" fill="#879D78" opacity=".85"/>';
      th.innerHTML = '<svg viewBox="0 0 260 150" preserveAspectRatio="xMidYMid slice" style="width:100%;height:100%;display:block">' + inner + "</svg>";
      grid.appendChild(th);
    }
    var files = [["PDF", "#CA7154", "공문매크로_설치방법.pdf", "1.2MB"], ["HWPX", "#3b6fe0", "공문서식_자동화_v2.hwpx", "86KB"],
                 ["XLSX", "#22a35a", "수신처_목록_예시.xlsx", "24KB"]];
    files.forEach(function (f) {
      var row = el("div");
      row.style.cssText = "display:flex;align-items:center;gap:18px;padding:14px 20px;border-radius:16px;border:1.5px solid var(--line);font-size:25px";
      row.innerHTML = '<span style="width:64px;height:40px;border-radius:8px;background:' + f[1] + ';color:#fff;font-size:15px;font-weight:800;' +
        'display:flex;align-items:center;justify-content:center">' + f[0] + '</span><span style="flex:1;font-weight:600">' + f[2] +
        '</span><span class="meta">' + f[3] + '</span><span class="dl" style="font-size:26px;color:var(--ink-faint);width:30px;text-align:center">⬇</span>';
      $("d-files").appendChild(row);
    });
    FEAT.query = new Kin($("d-q"), [["한글 매크로"]]);

    // 보고서 줄
    FEAT.repKids = Array.prototype.slice.call($("a-rep").querySelectorAll("h4,li"));
  }
  function measureFeatures() {
    FEAT.btnA = posOf($("a-btn"));
    $("a-rep-wrap").style.height = "auto";
    FEAT.repH = $("a-rep").getBoundingClientRect().height / stageScale();
    $("a-rep-wrap").style.height = "0px";
    FEAT.file2 = posOf($("d-files").children[1]);
    caps.forEach(function (c) { c.k1.lockWidth(); c.k2.lockWidth(); });
  }
  function renderFeatures(lt) {
    var S = B(2), k = Math.min(3, Math.floor(lt / S)), slt = lt - k * S;
    var pc = E.out(prog(lt, 0, 0.55)), card = $("feat-card");
    card.style.transform = "translateX(" + lerp(240, 0, pc) + "px)";
    card.style.opacity = clamp(pc * 2);

    caps.forEach(function (c, i) {
      var on = i === k; vis(c.box, on); if (!on) return;
      var s1 = 0.1, s2 = s1 + c.k1.dur(16) + 0.1;
      c.eb.style.opacity = E.out(prog(slt, 0, 0.35));
      c.k1.render(slt, s1, 16); c.k2.render(slt, s2, 16);
    });

    PAGES.forEach(function (id, j) {
      var pg = $(id), st = j * S, en = (j + 1) * S;
      var on = lt >= st && (lt < en + 0.28 || j === 3);
      vis(pg, on); if (!on) return;
      var pe = j === 0 ? 1 : E.out(prog(lt, st, 0.45));
      var px = j === 3 ? 0 : E.in(prog(lt, en, 0.28));
      pg.style.opacity = pe * (1 - px);
      pg.style.transform = "translateX(" + (lerp(90, 0, pe) - 80 * px) + "px)";
    });

    // 넘어가는 0.28초 동안은 앞 장면도 보이므로 그 장면 시각으로 함께 그린다
    var fns = [renderPageA, renderPageB, renderPageC, renderPageD];
    if (k > 0 && slt < 0.3) fns[k - 1](slt + S);
    fns[k](slt);
  }
  function renderPageA(s) {
    var click = B(1);
    var btn = FEAT.btnA;
    useCursor(s, [[0.8, 1780, 1010], [click - 0.25, btn.cx + 20, btn.cy + 6]], [click], 0.8, B(2) - 0.05);
    $("a-btn").style.transform = Math.abs(s - click) < 0.09 ? "scale(.95)" : "none";
    var h = FEAT.repH * E.inOut(prog(s, click + 0.05, 0.5));
    $("a-rep-wrap").style.height = h + "px";
    FEAT.repKids.forEach(function (n, i) { rise(n, E.out(prog(s, click + 0.15 + i * 0.07, 0.35)), 14); });
  }
  function renderPageB(s) {
    var rows = $("b-links").children;
    Array.prototype.forEach.call(rows, function (row, i) {
      rise(row, E.out(prog(s, 0.15 + i * 0.09, 0.4)), 18);
      var done = s >= B(0.4 + i * 0.3);
      row.querySelector(".st-wait").style.display = done ? "none" : "flex";
      var d = row.querySelector(".st-done");
      d.style.display = done ? "inline-block" : "none";
      d.style.transform = "scale(" + lerp(0.6, 1, E.back(prog(s, B(0.4 + i * 0.3), 0.3))) + ")";
      row.querySelector(".spin").style.transform = "rotate(" + (s * 540) + "deg)";
    });
    rise($("b-find"), E.out(prog(s, B(1.1), 0.45)), 24);
    $("b-hlbg").style.transform = "scaleX(" + E.inOut(prog(s, B(1.3), 0.45)) + ")";
  }
  function renderPageC(s) {
    var f = E.inOut(prog(s, B(1), 0.5));
    for (var id in GN) {
      var n = GN[id], p = prog(s, n.delay, 0.35);
      var linked = !!FEAT.near[id];
      var sc = p > 0 ? E.back(p) : 0;
      if (id === "a1") sc *= lerp(1, 1.3, f);
      n.g.setAttribute("transform", "translate(" + n.x + "," + n.y + ") scale(" + sc + ")");
      n.g.setAttribute("opacity", linked ? 1 : lerp(1, 0.16, f));
    }
    GE.forEach(function (e) {
      var p = E.out(prog(s, 0.35 + e.i * 0.022, 0.5));
      e.line.setAttribute("stroke-dashoffset", e.len * (1 - p));
      e.line.setAttribute("stroke", e.focus ? mix("#D6C8BA", "#CA7154", f) : "#D6C8BA");
      e.line.setAttribute("stroke-width", e.focus ? lerp(2.4, 4.5, f) : 2.4);
      e.line.setAttribute("opacity", e.focus ? 1 : lerp(1, 0.18, f));
    });
    var z = lerp(1, 1.16, E.inOut(prog(s, B(0.9), 1.5)));
    FEAT.gWrap.setAttribute("transform", "translate(470,430) scale(" + z + ") translate(-470,-430)");
    var tip = $("c-tip");
    tip.style.left = "540px"; tip.style.top = "565px";
    rise(tip, E.out(prog(s, B(1.2), 0.4)), 16);
    useCursor(s, [[0.8, 1790, 960], [B(1) - 0.1, 860 + 478, 100 + 438]], [], 0.8, B(2) - 0.05);
  }
  function renderPageD(s) {
    var qs = B(0.15);
    var typing = s >= qs;
    FEAT.query.render(s, qs, 10);
    $("d-ph").style.display = typing ? "none" : "inline";
    $("d-caret").style.opacity = (s < qs + FEAT.query.dur(10) + 0.1 || Math.floor(s * 2.6) % 2 === 0) ? 1 : 0;
    rise($("d-l1"), E.out(prog(s, B(0.45), 0.3)), 10);
    Array.prototype.forEach.call($("d-grid").children, function (th, i) {
      var p = prog(s, B(0.45) + i * 0.06, 0.35);
      th.style.opacity = clamp(p * 3);
      th.style.transform = "scale(" + (p > 0 ? lerp(0.7, 1, E.back(p)) : 0.7) + ")";
    });
    rise($("d-l2"), E.out(prog(s, B(0.7), 0.3)), 10);
    var click = B(1.25);
    Array.prototype.forEach.call($("d-files").children, function (row, i) {
      rise(row, E.out(prog(s, B(0.72) + i * 0.07, 0.35)), 16);
      var hit = i === 1 && s >= click;
      row.style.background = hit ? "var(--accent-soft)" : "var(--surface)";
      row.style.borderColor = hit ? "#E8BFA8" : "var(--line)";
      var dl = row.querySelector(".dl");
      dl.textContent = hit ? "✓" : "⬇"; dl.style.color = hit ? "var(--accent)" : "var(--ink-faint)";
    });
    var f2 = FEAT.file2;
    useCursor(s, [[B(0.85), 1760, 1000], [click - 0.2, f2.x + f2.w - 60, f2.cy + 4]], [click], B(0.85), B(2) - 0.05);
  }

  /* =====================================================================
   * 6. 원문은 올리지 않는다 — 말풍선이 가려지고, 요약 카드로 바뀐다
   * ===================================================================== */
  var rawBars = [];
  function buildRaw() {
    Array.prototype.forEach.call(document.querySelectorAll("#raw-bub .rl"), function (line) {
      line.style.position = "relative";
      var bar = el("div", "abs"); bar.style.cssText = "left:-6px;right:-6px;top:14%;bottom:14%;border-radius:8px;background:#D6C8BA;transform-origin:0 50%";
      line.appendChild(bar); rawBars.push(bar);
    });
  }
  function renderRaw(lt) {
    K["k-raw"].render(lt, 0.1, 16);
    var bub = $("raw-bub"), pin = E.out(prog(lt, 0.3, 0.45)), pm = E.inOut(prog(lt, B(1.2), 0.4));
    bub.style.opacity = pin * (1 - pm);
    bub.style.transform = "translateY(" + lerp(40, 0, pin) + "px) scale(" + lerp(1, 0.62, pm) + ")";
    rawBars.forEach(function (b, i) { b.style.transform = "scaleX(" + E.inOut(prog(lt, B(0.7) + i * 0.13, 0.32)) + ")"; });
    var pc = prog(lt, B(1.32), 0.45), card = $("raw-card");
    card.style.opacity = clamp(pc * 2.5);
    card.style.transform = "scale(" + (pc > 0 ? lerp(0.8, 1, E.back(pc)) : 0.8) + ")";
    rise($("raw-sub"), E.out(prog(lt, B(1.55), 0.5)), 20);
  }

  /* =====================================================================
   * 7. 내 글은 내가 내린다
   * ===================================================================== */
  var MINE = [["09-12", "제가 만든 출석부 앱 링크 공유합니다"], ["09-12", "사진 2장"],
              ["09-15", "저희 기관은 아직 승인 전이라서요…"], ["09-20", "다음 모임 때 시연해 볼게요"]];
  var MINEPOS = {};
  function buildMine() {
    MINE.forEach(function (m) {
      var row = el("div");
      row.style.cssText = "display:flex;align-items:center;gap:24px;padding:24px 4px;border-bottom:1.5px solid var(--line);font-size:27px";
      row.innerHTML = '<span class="cb" style="width:38px;height:38px;border-radius:9px;border:3px solid #D6C8BA;flex:none;display:flex;' +
        'align-items:center;justify-content:center;color:#fff;font-size:24px;font-weight:900"></span>' +
        '<span class="meta" style="width:76px">' + m[0] + '</span><span>' + m[1] + "</span>";
      $("mine-list").appendChild(row);
    });
  }
  function measureMine() {
    MINEPOS.cb = posOf($("mine-list").children[2].querySelector(".cb"));
    MINEPOS.btn = posOf($("mine-btn"));
    K["k-mine1"].lockWidth(); K["k-mine2"].lockWidth();
  }
  function renderMine(lt) {
    K["k-mine1"].render(lt, 0.1, 15);
    K["k-mine2"].render(lt, 0.1 + K["k-mine1"].dur(15) + 0.1, 15);
    var pc = E.out(prog(lt, 0, 0.5)), card = $("mine-card");
    card.style.transform = "translateX(" + lerp(220, 0, pc) + "px)"; card.style.opacity = clamp(pc * 2);
    var c1 = B(0.75), c2 = B(1.25);
    Array.prototype.forEach.call($("mine-list").children, function (row, i) {
      rise(row, E.out(prog(lt, 0.25 + i * 0.07, 0.35)), 14);
      var cb = row.querySelector(".cb"), on = i === 2 && lt >= c1;
      cb.style.background = on ? "var(--accent)" : "transparent";
      cb.style.borderColor = on ? "var(--accent)" : "#D6C8BA";
      cb.textContent = on ? "✓" : "";
      row.style.background = on ? "rgba(244,221,207,.45)" : "transparent";
    });
    $("mine-btn").style.transform = Math.abs(lt - c2) < 0.09 ? "scale(.95)" : "none";
    var pt = E.out(prog(lt, B(1.5), 0.4)), toast = $("mine-toast");
    toast.style.opacity = pt; toast.style.transform = "translateY(" + lerp(40, 0, pt) + "px)";
    var cb = MINEPOS.cb, bt = MINEPOS.btn;
    useCursor(lt, [[0.5, 1800, 1010], [c1 - 0.2, cb.cx + 4, cb.cy + 4], [c1 + 0.25, cb.cx + 4, cb.cy + 4],
                   [c2 - 0.2, bt.cx + 30, bt.cy + 6]], [c1, c2], 0.5, B(2) - 0.05);
  }

  /* =====================================================================
   * 8. 몽타주 — 주제 카드가 벽처럼 흐르고 숫자가 올라간다
   * ===================================================================== */
  var TITLES = [
    ["hwp", "한글 공문 자동 작성 매크로"], ["projects", "출석부 앱 새 버전 공개"], ["projects", "구글 시트로 후원자 명단 정리"],
    ["ai-tools", "상담일지 요약 프롬프트"], ["ai-models", "제미나이 무료 한도 정리"], ["events", "바이브코딩 해커톤 후기"],
    ["infra", "앱스스크립트 속도 높이기"], ["governance", "AI 기록과 개인정보"], ["ai-tools", "클로드 코드 첫걸음"],
    ["welfare-practice", "프로그램 만족도 설문 자동 집계"], ["welfare-practice", "사례 회의록 자동 정리"],
    ["infra", "파이어베이스로 옮기기"], ["members", "새 멤버 인사"], ["events", "교육 자료 슬라이드 공유"],
    ["projects", "QR 출석 체크 만들기"], ["hwp", "엑셀 매크로 질문 모음"], ["ai-models", "AI 요금 아끼는 법"],
    ["projects", "기관 홈페이지 새로 만들기"], ["welfare-practice", "보조금 정산 자동화"], ["ai-tools", "회의 녹음 요약하기"],
    ["news-articles", "이미지 생성 AI 비교"], ["ai-tools", "MCP 처음 써 보기"], ["welfare-practice", "공모사업 계획서 초안 쓰기"],
    ["community", "아카이브 운영 이야기"]
  ];
  var CATNAME = { projects: "프로젝트·결과물", hwp: "한글(HWP) 문서 자동화", "ai-tools": "AI 코딩 도구", "ai-models": "AI 모델·요금제",
    events: "모임·교육·해커톤", infra: "인프라·클라우드", governance: "AI 정책·윤리·보안", "welfare-practice": "사회복지 실천",
    members: "신규 멤버·인사", "news-articles": "뉴스·자료 공유", community: "커뮤니티 운영" };
  var wallRows = [];
  function buildMontage() {
    var wall = $("wall"), r = rng(3), n = 0;
    for (var row = 0; row < 7; row++) {
      var rd = el("div", "abs"); rd.style.cssText = "left:0;top:" + (row * 230 + 40) + "px;height:190px;width:3900px";
      for (var c = 0; c < 9; c++) {
        var T = TITLES[(n * 5 + row) % TITLES.length]; n++;
        var cd = el("div", "abs");
        cd.style.cssText = "left:" + (c * 430) + "px;top:0;width:400px;height:180px;border-radius:24px;background:#FFFDF8;" +
          "border:1.5px solid #E7DDD1;box-shadow:0 10px 28px rgba(62,49,38,.08);padding:24px 26px 0 34px;overflow:hidden";
        cd.innerHTML = '<div class="abs" style="left:0;top:0;bottom:0;width:9px;background:' + CAT[T[0]] + '"></div>' +
          '<div style="font-size:18px;font-weight:700;color:' + CAT[T[0]] + '">#' + CATNAME[T[0]] + "</div>" +
          '<div style="font-size:28px;font-weight:800;margin:8px 0 10px;letter-spacing:-.03em;white-space:nowrap">' + T[1] + "</div>" +
          '<div style="font-size:18px;color:#99887A">2026-0' + (1 + Math.floor(r() * 9)) + "-" + (10 + Math.floor(r() * 18)) + " · 대화 " + (3 + Math.floor(r() * 30)) + "건</div>";
        rd.appendChild(cd);
      }
      wall.appendChild(rd); wallRows.push({ node: rd, dir: row % 2 ? 1 : -1, sp: 150 + r() * 60 });
    }
  }
  function renderMontage(lt) {
    var wall = $("wall");
    var z = lerp(1.28, 1.06, E.quint(prog(lt, 0, 0.9))) - 0.03 * prog(lt, 0.9, B(2));
    wall.style.transform = "rotate(-8deg) scale(" + z + ")";
    wall.style.opacity = clamp(lt / 0.15);
    wallRows.forEach(function (w) { w.node.style.transform = "translateX(" + (-590 + w.dir * (-360 + w.sp * lt)) + "px)"; });
    var pp = prog(lt, B(0.25), 0.45), panel = $("mont-panel");
    panel.style.opacity = clamp(pp * 2.5);
    panel.style.transform = "scale(" + (pp > 0 ? lerp(0.82, 1, E.back(pp)) : 0.82) + ")";
    var pn = E.quint(prog(lt, B(0.25), 1.7));
    $("mont-n").textContent = fmt(Math.round(3748 * pn));
    $("mont-p").textContent = Math.round(51 * pn);
  }

  /* =====================================================================
   * 9. 한 문장  /  10. 마무리
   * ===================================================================== */
  function renderQuote(lt) {
    rise($("q1"), E.out(prog(lt, 0.1, 0.6)));
    rise($("q2"), E.out(prog(lt, B(0.5), 0.6)));
    K["k-q3"].render(lt, B(1), 11);
  }
  function buildOutro() {
    var host = $("o-steps"), wrap = el("div");
    wrap.style.cssText = "display:flex;align-items:center;gap:26px";
    ["구글 계정으로 로그인", "대화방 이름으로 열람 신청", "관리자 승인 후 입장"].forEach(function (s, i) {
      if (i) { var ar = el("span", "o-step", "→"); ar.style.cssText = "font-size:40px;color:var(--line-strong);font-weight:700"; wrap.appendChild(ar); }
      var st = el("div", "o-step");
      st.style.cssText = "display:flex;align-items:center;gap:16px;padding:20px 30px;border-radius:22px;background:var(--surface);" +
        "border:1.5px solid var(--line);font-size:34px;font-weight:700;white-space:nowrap";
      st.innerHTML = '<span style="width:50px;height:50px;border-radius:50%;background:var(--accent-soft);color:var(--accent);display:flex;' +
        'align-items:center;justify-content:center;font-size:28px;font-weight:800">' + (i + 1) + "</span>" + s;
      wrap.appendChild(st);
    });
    host.appendChild(wrap);
  }
  function renderOutro(lt) {
    var pb = prog(lt, 0.05, 0.5), br = $("o-brand");
    br.style.opacity = clamp(pb * 2.5);
    br.style.transform = "scale(" + (pb > 0 ? lerp(0.85, 1, E.back(pb)) : 0.85) + ")";
    rise($("o-url"), E.out(prog(lt, 0.45, 0.5)), 24);
    Array.prototype.forEach.call(document.querySelectorAll("#o-steps .o-step"), function (s, i) {
      rise(s, E.out(prog(lt, 0.9 + i * 0.12, 0.45)), 20);
    });
  }

  /* ---------- 장면 표 ---------- */
  var R = {
    hook: { el: "s-hook", fn: renderHook }, flow: { el: "s-hook", fn: renderFlow },
    logo: { el: "s-logo", fn: renderLogo }, sort: { el: "s-sort", fn: renderSort },
    features: { el: "s-features", fn: renderFeatures }, rawtext: { el: "s-raw", fn: renderRaw },
    mine: { el: "s-mine", fn: renderMine }, montage: { el: "s-montage", fn: renderMontage },
    quote: { el: "s-quote", fn: renderQuote }, outro: { el: "s-outro", fn: renderOutro }
  };

  function seek(t) {
    t = clamp(t, 0, END - 1e-6);
    cursorReq = null;
    var on = {};
    TL.scenes.forEach(function (s) { if (t >= B(s.from) && t < B(s.to)) on[R[s.id].el] = s; });
    Array.prototype.forEach.call(document.querySelectorAll(".scene"), function (sc) {
      sc.style.display = on[sc.id] ? "block" : "none";
    });
    for (var id in on) { var s = on[id]; R[s.id].fn(t - B(s.from), t); }
    applyCursor();
    $("fade").style.opacity = prog(t, END - 0.6, 0.6);
    return t;
  }

  async function init() {
    if (document.fonts) {
      await Promise.all([document.fonts.load('800 100px "Noto Sans KR"'), document.fonts.load('500 30px "Noto Sans KR"')]);
      await document.fonts.ready;
    }
    await new Promise(function (res) { var im = new Image(); im.onload = im.onerror = res; im.src = "assets/archive-hero.webp"; });
    fit();

    kin("k-hook1", [["어제 공유된 그 링크,"]]);
    kin("k-hook2", [["어디", true, true], [" 있었더라?"]]);
    kin("k-flow1", [["카톡은 "], ["흘러가고", true]]);
    kin("k-flow2", [["기록은 "], ["남는다", true, true]]);
    kin("k-logo1", [["함께 나눈 이야기를"]]);
    kin("k-logo2", [["천천히 다시 만나요"]]);
    kin("k-sort", [["흩어진 대화를 "], ["주제", true, true], ["별로"]]);
    kin("k-raw", [["대화 원문은 "], ["올리지 않아요", true, true]]);
    kin("k-mine1", [["내 글은 "], ["내가", true, true]]);
    kin("k-mine2", [["내릴 수 있어요"]]);
    kin("k-q3", [["그 안의 내용", true, true], ["입니다"]]);
    buildBubbles(); buildSort(); buildFeatures(); buildRaw(); buildMine(); buildMontage(); buildOutro();

    // 재기: 모든 장면을 펼친 채로
    Array.prototype.forEach.call(document.querySelectorAll(".scene"), function (sc) { sc.style.display = "block"; });
    Array.prototype.forEach.call(document.querySelectorAll(".page"), function (pg) { pg.style.visibility = "visible"; });
    layoutBubbles();
    ["k-hook1", "k-hook2", "k-flow1", "k-flow2", "k-raw", "k-q3"].forEach(function (id) { K[id].lockWidth(); });
    measureSort(); measureFeatures(); measureMine();

    window.DURATION = END;
    window.seek = seek;
    seek(0);
    window.READY = true;
    if (!RENDER) startPreview();
  }

  /* ---------- 미리보기(브라우저에서 열었을 때만) ---------- */
  function fit() {
    if (RENDER) return;
    var k = Math.min(innerWidth / 1920, innerHeight / 1080);
    stage.style.transform = "translate(" + (innerWidth - 1920 * k) / 2 + "px," + (innerHeight - 1080 * k) / 2 + "px) scale(" + k + ")";
  }
  function startPreview() {
    var m = /[?&]t=([\d.]+)/.exec(location.search);
    var t = m ? parseFloat(m[1]) : 0, playing = !/[?&]pause\b/.test(location.search), last = performance.now();
    var audio = new Audio("out/music.wav");
    function sync() { try { audio.currentTime = t; if (playing) audio.play().catch(function () {}); else audio.pause(); } catch (e) {} }
    addEventListener("resize", fit);
    addEventListener("keydown", function (e) {
      if (e.code === "Space") { playing = !playing; sync(); }
      if (e.code === "ArrowRight") { t = Math.min(END, t + BAR); sync(); }
      if (e.code === "ArrowLeft") { t = Math.max(0, t - BAR); sync(); }
      if (e.code === "Home") { t = 0; sync(); }
    });
    stage.addEventListener("click", function () { sync(); });
    window.previewAt = function (x) { t = x; playing = false; sync(); seek(t); };
    (function loop(now) {
      if (playing) { t += (now - last) / 1000; if (t >= END) { t = 0; sync(); } }
      last = now;
      seek(t);
      $("hud").textContent = t.toFixed(2) + "s · " + (t / BAR).toFixed(2) + "마디 · 스페이스 재생/정지 · ←→ 한 마디";
      requestAnimationFrame(loop);
    })(last);
  }

  init();
})();

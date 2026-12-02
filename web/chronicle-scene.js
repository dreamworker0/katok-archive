/* ============ 2026 연말전 · Three.js 3D 겨울밤·별자리·크리스마스 트리 무대 (web/chronicle-scene.js) ============
 *
 * 스크롤 진행도(0.0 ~ 5.0, 총 6막)에 따라 3D 입자 군집과 카메라가 끊김 없이 변신한다.
 *   0막 (0.0): 첫 불씨 — 겨울밤 25개의 따뜻한 빛 점이 모닥불처럼 피어남
 *   1막 (1.0): 성장의 파도 — 실제 월별 대화량(stats.monthly)으로 빚은 3D 빛의 산맥
 *   2막 (2.0): 158개 도구의 은하 — 분야별 색으로 천천히 도는 창작의 나선 은하
 *   3막 (3.0): 우리 방의 별자리 — 지식그래프(knowledge) 기반 3D 별과 1,010개 연결선
 *   4막 (4.0): 따뜻한 등불의 회랑 — 부드럽게 떠오르는 겨울 반딧불
 *   5막 (5.0): 2027 희망의 크리스마스 트리 — 솔잎·황금빛 3D 트리 + 클릭 가능한 공유 오너먼트
 *
 * 복지관 PC·모바일 인앱 브라우저 배려:
 *   - 기기 폭과 모션 감소 설정(prefers-reduced-motion)에 따라 입자 수를 자동 조절.
 *   - WebGL 이 막힌 환경에서는 2D 캔버스 폴백(눈송이 + 빛나는 트리)으로 부드럽게 대체.
 */
(function () {
  "use strict";

  var ORNAMENT_PALETTE = {
    gold:       { hex: 0xf4c76b, emissive: 0x996515, css: "#f4c76b" },
    terracotta: { hex: 0xdf8b6d, emissive: 0x7c341f, css: "#df8b6d" },
    sage:       { hex: 0x9cae8c, emissive: 0x3b5332, css: "#9cae8c" },
    star:       { hex: 0xfff0b8, emissive: 0xb8860b, css: "#fff0b8" },
    snow:       { hex: 0xdbeafe, emissive: 0x4b749f, css: "#dbeafe" },
  };

  function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function smoothstep(t) { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); }

  function hashNum(str) {
    var h = 2166136261;
    var s = String(str || "");
    for (var i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return (h >>> 0) / 4294967295;
  }

  /** 부드러운 원형 발광 스프라이트 텍스처 (외부 이미지 불필요) */
  function makeGlowTexture(THREE, innerColor, outerColor) {
    var c = document.createElement("canvas");
    c.width = 64; c.height = 64;
    var ctx = c.getContext("2d");
    var g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, innerColor || "rgba(255,250,238,1)");
    g.addColorStop(0.28, outerColor || "rgba(255,232,190,0.68)");
    g.addColorStop(0.65, "rgba(255,210,160,0.16)");
    g.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 64);
    var tex = new THREE.CanvasTexture(c);
    tex.needsUpdate = true;
    return tex;
  }

  /** 3D 밤하늘을 날아가는 멤버 이름 별빛 텍스처 (배경 박스 없이 은은한 빛 글씨) */
  function makeMemberTagTexture(THREE, name, accentCss) {
    var c = document.createElement("canvas");
    c.width = 256; c.height = 64;
    var ctx = c.getContext("2d");
    var label = String(name || "").trim();
    if (label.length > 11) label = label.slice(0, 10) + "…";

    // 은은한 후광
    var g = ctx.createRadialGradient(28, 32, 2, 28, 32, 22);
    g.addColorStop(0, accentCss || "rgba(244,199,107,0.95)");
    g.addColorStop(0.45, "rgba(244,199,107,0.32)");
    g.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 64);

    // 작은 별 점
    ctx.fillStyle = "#fff6dc";
    ctx.beginPath();
    ctx.arc(28, 32, 4.2, 0, Math.PI * 2);
    ctx.fill();

    // 또렷한 이름 글씨
    ctx.font = '700 22px "Noto Sans KR", sans-serif';
    ctx.textBaseline = "middle";
    ctx.shadowColor = "rgba(12, 8, 6, 0.92)";
    ctx.shadowBlur = 10;
    ctx.fillStyle = "rgba(255, 246, 232, 0.92)";
    ctx.fillText(label, 44, 33);

    var tex = new THREE.CanvasTexture(c);
    tex.needsUpdate = true;
    return tex;
  }

  /** WebGL 미지원 환경용 가벼운 2D 겨울밤 폴백 */
  function createFallback2D(canvas) {
    var ctx = canvas.getContext("2d");
    var raf = 0;
    var progress = 0;
    var targetProgress = 0;
    var flakes = [];
    var disposed = false;

    function resize() {
      var dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.max(1, Math.floor(canvas.clientWidth * dpr));
      canvas.height = Math.max(1, Math.floor(canvas.clientHeight * dpr));
      if (ctx) ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    for (var i = 0; i < 80; i++) {
      flakes.push({
        x: Math.random(), y: Math.random(),
        r: 1 + Math.random() * 2.4,
        sp: 0.0005 + Math.random() * 0.0014,
        ph: Math.random() * Math.PI * 2,
      });
    }
    resize();
    window.addEventListener("resize", resize);

    function draw(now) {
      if (disposed) return;
      raf = requestAnimationFrame(draw);
      progress = lerp(progress, targetProgress, 0.08);
      if (!ctx) return;
      var w = canvas.clientWidth || 800;
      var h = canvas.clientHeight || 600;
      var grad = ctx.createLinearGradient(0, 0, 0, h);
      grad.addColorStop(0, "#120f0d");
      grad.addColorStop(0.55, "#1b1512");
      grad.addColorStop(1, progress > 4.2 ? "#111c17" : "#1f1713");
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);

      var t = (now || 0) * 0.001;
      flakes.forEach(function (f) {
        f.y += f.sp;
        if (f.y > 1.04) { f.y = -0.04; f.x = Math.random(); }
        var px = (f.x + Math.sin(t + f.ph) * 0.015) * w;
        var py = f.y * h;
        ctx.fillStyle = "rgba(255,244,226,0.55)";
        ctx.beginPath();
        ctx.arc(px, py, f.r, 0, Math.PI * 2);
        ctx.fill();
      });

      // 5막: 따뜻한 2D 트리 실루엣
      if (progress > 4.1) {
        var alpha = clamp((progress - 4.1) / 0.7, 0, 1);
        var cx = w * 0.5, cy = h * 0.55, th = Math.min(h * 0.52, 340);
        ctx.save();
        ctx.globalAlpha = alpha;
        for (var k = 0; k < 140; k++) {
          var u = k / 140;
          var ang = u * Math.PI * 16 + t * 0.35;
          var rad = (1 - u) * th * 0.42;
          var x = cx + Math.cos(ang) * rad;
          var y = cy + th * 0.45 - u * th;
          ctx.fillStyle = k % 5 === 0 ? "#f4c76b" : (k % 7 === 0 ? "#df8b6d" : "#7fa176");
          ctx.beginPath();
          ctx.arc(x, y, k % 5 === 0 ? 3.2 : 2.1, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.fillStyle = "#fff0b8";
        ctx.beginPath();
        ctx.arc(cx, cy - th * 0.57, 7, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }
    raf = requestAnimationFrame(draw);

    return {
      isWebGL: false,
      setProgress: function (p) { targetProgress = clamp(p, 0, 5); },
      setWishes: function () {},
      highlightOrnament: function () {},
      burstAtWish: function () {},
      focusMonth: function () {},
      setGalaxyBucket: function () {},
      setConstellationFocus: function () {},
      emitEmpathySpark: function () {},
      setTreeMood: function () {},
      destroy: function () {
        disposed = true;
        cancelAnimationFrame(raf);
        window.removeEventListener("resize", resize);
      },
    };
  }

  /** Three.js WebGL 3D 무대 생성 */
  function createScene(canvas, opts) {
    var THREE = window.THREE;
    if (!THREE) return createFallback2D(canvas);

    var renderer;
    try {
      renderer = new THREE.WebGLRenderer({
        canvas: canvas,
        antialias: true,
        alpha: true,
        powerPreference: "high-performance",
      });
    } catch (e) {
      return createFallback2D(canvas);
    }

    var reducedMotion = window.matchMedia &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    var isMobile = (window.innerWidth || 1024) < 768;
    var PARTICLE_COUNT = reducedMotion ? 450 : (isMobile ? 760 : 1280);
    var SNOW_COUNT = reducedMotion ? 90 : (isMobile ? 220 : 420);

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(canvas.clientWidth || window.innerWidth, canvas.clientHeight || window.innerHeight, false);

    var scene = new THREE.Scene();
    scene.fog = new THREE.FogExp2(0x130f0d, 0.022);

    var camera = new THREE.PerspectiveCamera(
      52,
      (canvas.clientWidth || window.innerWidth) / Math.max(1, canvas.clientHeight || window.innerHeight),
      0.1,
      160
    );
    camera.position.set(0, 0.6, 17);

    // 따뜻한 겨울 조명 (오너먼트 입체감용)
    var ambientLight = new THREE.AmbientLight(0xffe8d2, 0.65);
    scene.add(ambientLight);
    var keyLight = new THREE.PointLight(0xffd28a, 1.4, 48);
    keyLight.position.set(7, 9, 12);
    scene.add(keyLight);
    var rimLight = new THREE.PointLight(0xdf8b6d, 0.85, 42);
    rimLight.position.set(-9, -2, 8);
    scene.add(rimLight);
    var treeLight = new THREE.PointLight(0xfff0b8, 0.0, 26);
    treeLight.position.set(0, 5.4, 2.5);
    scene.add(treeLight);

    var glowTex = makeGlowTexture(THREE, "rgba(255,252,242,1)", "rgba(255,222,168,0.72)");
    var snowTex = makeGlowTexture(THREE, "rgba(255,255,255,0.95)", "rgba(220,236,255,0.45)");

    // ---------- 1) 6막 형태 좌표 사전 계산 (Morph Targets) ----------
    var monthly = (opts && opts.monthly && opts.monthly.length) ? opts.monthly : [
      { month: "2025-08", count: 25 }, { month: "2026-11", count: 1300 },
    ];
    var maxMonthCount = 1;
    monthly.forEach(function (m) { if ((m.count || 0) > maxMonthCount) maxMonthCount = m.count; });

    var knowNodes = (opts && opts.knowledge && opts.knowledge.nodes) ? opts.knowledge.nodes : [];
    var knowEdges = (opts && opts.knowledge && opts.knowledge.edges) ? opts.knowledge.edges : [];

    var actPos = [];
    var actCol = [];
    for (var a = 0; a < 6; a++) {
      actPos.push(new Float32Array(PARTICLE_COUNT * 3));
      actCol.push(new Float32Array(PARTICLE_COUNT * 3));
    }

    var cGold = new THREE.Color(0xf4c76b);
    var cTerra = new THREE.Color(0xdf8b6d);
    var cSage = new THREE.Color(0x88b378);
    var cPine = new THREE.Color(0x4f7d58);
    var cCream = new THREE.Color(0xfbf0df);
    var cSky = new THREE.Color(0x7ca6d8);
    var tmpCol = new THREE.Color();

    // 3막(별자리)용 주요 노드 3D 좌표 계산
    var node3D = {};
    var usableNodes = knowNodes.slice(0, 140);
    usableNodes.forEach(function (n, idx) {
      var u = (idx + 0.5) / Math.max(1, usableNodes.length);
      var phi = Math.acos(1 - 2 * u);
      var theta = Math.PI * (1 + Math.sqrt(5)) * idx;
      var rad = n.type === "topic" ? 2.4 : (n.type === "person" ? 5.2 : 7.4);
      rad += (hashNum(n.id) - 0.5) * 1.6;
      node3D[n.id] = new THREE.Vector3(
        Math.sin(phi) * Math.cos(theta) * rad * 1.25,
        Math.cos(phi) * rad * 0.78,
        Math.sin(phi) * Math.sin(theta) * rad * 0.85
      );
    });

    for (var i = 0; i < PARTICLE_COUNT; i++) {
      var u = i / PARTICLE_COUNT;
      var i3 = i * 3;
      var r1 = hashNum("a" + i), r2 = hashNum("b" + i), r3 = hashNum("c" + i);

      // [0막] 첫 불씨 — 중심 25개 따뜻한 불빛 + 주변 밤하늘 별빛
      if (i < 25) {
        var ang0 = (i / 25) * Math.PI * 2;
        var rad0 = 0.7 + (i % 5) * 0.36;
        actPos[0][i3] = Math.cos(ang0) * rad0;
        actPos[0][i3 + 1] = Math.sin(ang0) * rad0 * 0.68 + (r1 - 0.5) * 0.6;
        actPos[0][i3 + 2] = (r2 - 0.5) * 1.6 + 2.0;
        tmpCol.copy(i % 2 === 0 ? cGold : cTerra);
      } else {
        var theta0 = r1 * Math.PI * 2;
        var phi0 = Math.acos(2 * r2 - 1);
        var radBg = 6.5 + r3 * 17;
        actPos[0][i3] = Math.sin(phi0) * Math.cos(theta0) * radBg;
        actPos[0][i3 + 1] = Math.cos(phi0) * radBg * 0.7;
        actPos[0][i3 + 2] = Math.sin(phi0) * Math.sin(theta0) * radBg - 4;
        tmpCol.copy(cCream).lerp(cGold, r1 * 0.45);
      }
      actCol[0][i3] = tmpCol.r; actCol[0][i3 + 1] = tmpCol.g; actCol[0][i3 + 2] = tmpCol.b;

      // [1막] 25→1,300 성장 산맥 (실제 monthly 곡선)
      var mPos = u * (monthly.length - 1);
      var mIdx = Math.floor(mPos);
      var mFrac = mPos - mIdx;
      var cA = monthly[mIdx] ? monthly[mIdx].count : 0;
      var cB = monthly[Math.min(mIdx + 1, monthly.length - 1)].count;
      var mHeight = lerp(cA, cB, mFrac) / maxMonthCount;
      var x1 = (u - 0.5) * 20;
      var ridgeY = -3.4 + Math.pow(mHeight, 0.72) * 7.2;
      var spreadY = (r1 - 0.5) * (0.65 + mHeight * 1.5);
      var z1 = (r2 - 0.5) * 3.8 + Math.sin(u * Math.PI * 2.5) * 1.4;
      actPos[1][i3] = x1;
      actPos[1][i3 + 1] = ridgeY + spreadY;
      actPos[1][i3 + 2] = z1;
      tmpCol.copy(cTerra).lerp(cGold, clamp(mHeight * 1.15, 0, 1));
      if (r3 > 0.84) tmpCol.lerp(cCream, 0.6);
      actCol[1][i3] = tmpCol.r; actCol[1][i3 + 1] = tmpCol.g; actCol[1][i3 + 2] = tmpCol.b;

      // [2막] 158개 도구의 나선 은하
      var arm = i % 4;
      var armRadius = 1.2 + Math.pow(r1, 0.68) * 10.5;
      var armAngle = arm * (Math.PI * 0.5) + armRadius * 0.48 + (r2 - 0.5) * 0.55;
      actPos[2][i3] = Math.cos(armAngle) * armRadius;
      actPos[2][i3 + 1] = (r3 - 0.5) * (2.6 - armRadius * 0.14);
      actPos[2][i3 + 2] = Math.sin(armAngle) * armRadius * 0.85;
      if (arm === 0) tmpCol.copy(cTerra);
      else if (arm === 1) tmpCol.copy(cGold);
      else if (arm === 2) tmpCol.copy(cSage);
      else tmpCol.copy(cSky);
      tmpCol.lerp(cCream, 0.22);
      actCol[2][i3] = tmpCol.r; actCol[2][i3 + 1] = tmpCol.g; actCol[2][i3 + 2] = tmpCol.b;

      // [3막] 우리 방의 3D 별자리 (지식 그래프 노드 주위로 응집)
      if (usableNodes.length > 0 && i < usableNodes.length * 6) {
        var nd = usableNodes[i % usableNodes.length];
        var base = node3D[nd.id];
        var jitter = i < usableNodes.length ? 0.08 : 0.65;
        actPos[3][i3] = base.x + (r1 - 0.5) * jitter;
        actPos[3][i3 + 1] = base.y + (r2 - 0.5) * jitter;
        actPos[3][i3 + 2] = base.z + (r3 - 0.5) * jitter;
        if (nd.type === "person") tmpCol.copy(cGold);
        else if (nd.type === "app") tmpCol.copy(cTerra);
        else if (nd.type === "tool") tmpCol.copy(cSage);
        else tmpCol.copy(cCream);
      } else {
        var ang3 = r1 * Math.PI * 2;
        var rad3 = 9 + r2 * 8;
        actPos[3][i3] = Math.cos(ang3) * rad3;
        actPos[3][i3 + 1] = (r3 - 0.5) * 10;
        actPos[3][i3 + 2] = Math.sin(ang3) * rad3 - 3;
        tmpCol.copy(cCream).lerp(cGold, 0.35);
      }
      actCol[3][i3] = tmpCol.r; actCol[3][i3 + 1] = tmpCol.g; actCol[3][i3 + 2] = tmpCol.b;

      // [4막] 따뜻한 등불 회랑 (떠오르는 반딧불/촛불 공간)
      var ringAng = r1 * Math.PI * 2;
      var ringRad = 3.8 + r2 * 8.5;
      actPos[4][i3] = Math.cos(ringAng) * ringRad;
      actPos[4][i3 + 1] = (r3 - 0.5) * 11;
      actPos[4][i3 + 2] = Math.sin(ringAng) * ringRad - 1.5;
      tmpCol.copy(r1 > 0.45 ? cGold : cTerra).lerp(cCream, 0.25);
      actCol[4][i3] = tmpCol.r; actCol[4][i3 + 1] = tmpCol.g; actCol[4][i3 + 2] = tmpCol.b;

      // [5막] 2027 희망의 3D 크리스마스 트리!
      if (i < PARTICLE_COUNT * 0.84) {
        // 다층 솔잎 + 황금 가랜드 나선 원뿔
        var tu = i / (PARTICLE_COUNT * 0.84);
        var tier = Math.floor(tu * 6);
        var tierFrac = (tu * 6) - tier;
        var y5 = -4.3 + tu * 9.1;
        // 층마다 솔가지가 살짝 퍼졌다 오므라드는 자연스러운 전나무 실루엣
        var baseRadius = (1 - tu) * 4.35;
        var boughFlare = 1 + (1 - tierFrac) * 0.16;
        var isGarland = (i % 9 === 0);
        var rad5 = baseRadius * boughFlare * (isGarland ? 1.04 : (0.72 + r2 * 0.32));
        var spiralAng = tu * Math.PI * 26 + (isGarland ? 0 : r1 * Math.PI * 2);
        actPos[5][i3] = Math.cos(spiralAng) * rad5;
        actPos[5][i3 + 1] = y5 + (r3 - 0.5) * 0.18;
        actPos[5][i3 + 2] = Math.sin(spiralAng) * rad5;
        if (isGarland) {
          tmpCol.copy(i % 18 === 0 ? cTerra : cGold);
        } else if (i % 13 === 0) {
          tmpCol.copy(cCream);
        } else {
          tmpCol.copy(cPine).lerp(cSage, r1 * 0.85);
        }
      } else if (i < PARTICLE_COUNT * 0.89) {
        // 따뜻한 나무 기둥
        var trAng = r1 * Math.PI * 2;
        var trRad = 0.25 + r2 * 0.38;
        actPos[5][i3] = Math.cos(trAng) * trRad;
        actPos[5][i3 + 1] = -5.5 + r3 * 1.3;
        actPos[5][i3 + 2] = Math.sin(trAng) * trRad;
        tmpCol.setHex(0x8c5a3c);
      } else {
        // 트리 주변 눈 덮인 바닥 빛 & 밤하늘 별빛
        var haloAng = r1 * Math.PI * 2;
        var haloRad = 5.5 + r2 * 10;
        actPos[5][i3] = Math.cos(haloAng) * haloRad;
        actPos[5][i3 + 1] = r3 > 0.45 ? (-4.8 + r2 * 0.5) : (-1 + r3 * 10);
        actPos[5][i3 + 2] = Math.sin(haloAng) * haloRad;
        tmpCol.copy(cGold).lerp(cCream, 0.55);
      }
      actCol[5][i3] = tmpCol.r; actCol[5][i3 + 1] = tmpCol.g; actCol[5][i3 + 2] = tmpCol.b;
    }

    // 히어로 입자 시스템
    var curPos = new Float32Array(actPos[0]);
    var curCol = new Float32Array(actCol[0]);
    var pGeo = new THREE.BufferGeometry();
    pGeo.setAttribute("position", new THREE.BufferAttribute(curPos, 3));
    pGeo.setAttribute("color", new THREE.BufferAttribute(curCol, 3));

    var pMat = new THREE.PointsMaterial({
      size: isMobile ? 0.34 : 0.30,
      map: glowTex,
      vertexColors: true,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    var heroGroup = new THREE.Group();
    var heroPoints = new THREE.Points(pGeo, pMat);
    heroGroup.add(heroPoints);
    scene.add(heroGroup);

    // ---------- 2) 3막 별자리 연결선 (지식그래프 edges) ----------
    // 1,000개 넘는 선을 다 그으면 실뭉치가 된다. 화면에 있는 별 사이의 선 가운데
    // 굵은(weight 큰) 것만 골라 은은하게 긋고, 나머지는 '내 별자리만 밝히기'에서 드러낸다.
    var edgeVerts = [];
    var MAX_LINES = isMobile ? 60 : 110;
    knowEdges
      .filter(function (e) { return node3D[e.source] && node3D[e.target]; })
      .sort(function (a, b) { return (b.weight || 0) - (a.weight || 0); })
      .slice(0, MAX_LINES)
      .forEach(function (e) {
        var aPos = node3D[e.source];
        var bPos = node3D[e.target];
        edgeVerts.push(aPos.x, aPos.y, aPos.z, bPos.x, bPos.y, bPos.z);
      });
    var lineGeo = new THREE.BufferGeometry();
    lineGeo.setAttribute("position", new THREE.Float32BufferAttribute(edgeVerts, 3));
    var lineMat = new THREE.LineBasicMaterial({
      color: 0xf4c76b,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    var constellationLines = new THREE.LineSegments(lineGeo, lineMat);
    heroGroup.add(constellationLines);

    // ---------- 3) 5막 크리스마스 트리 꼭대기 별 & 공유 오너먼트 그룹 ----------
    var treeExtras = new THREE.Group();
    treeExtras.visible = false;
    heroGroup.add(treeExtras);

    // 8각 입체 별 (꼭대기)
    var starGeo = new THREE.OctahedronGeometry(0.56, 0);
    var starMat = new THREE.MeshStandardMaterial({
      color: 0xfff3c4,
      emissive: 0xf4b942,
      emissiveIntensity: 1.15,
      roughness: 0.2,
      metalness: 0.65,
      transparent: true,
      opacity: 0,
    });
    var topStar = new THREE.Mesh(starGeo, starMat);
    topStar.position.set(0, 5.15, 0);
    treeExtras.add(topStar);

    // 별 뒤 후광 스프라이트
    var haloMat = new THREE.SpriteMaterial({
      map: glowTex,
      color: 0xffdf8c,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    var topHalo = new THREE.Sprite(haloMat);
    topHalo.position.set(0, 5.15, 0);
    topHalo.scale.set(3.8, 3.8, 1);
    treeExtras.add(topHalo);

    var ornamentGroup = new THREE.Group();
    treeExtras.add(ornamentGroup);

    var ornamentMeshes = [];
    var ornamentById = {};
    var selectedWishId = null;
    var hoveredMesh = null;

    var sphereGeo = new THREE.SphereGeometry(0.24, 18, 18);
    var diamondGeo = new THREE.OctahedronGeometry(0.27, 0);
    var ringGeo = new THREE.RingGeometry(0.32, 0.42, 24);

    /** 공유 오너먼트 목록을 3D 트리 표면에 나선형으로 배치 */
    function setWishes(wishes) {
      // 기존 오너먼트 정리
      while (ornamentGroup.children.length) {
        var child = ornamentGroup.children[0];
        ornamentGroup.remove(child);
        if (child.material && child.material.dispose) child.material.dispose();
      }
      ornamentMeshes = [];
      ornamentById = {};
      hoveredMesh = null;

      var list = wishes || [];
      var count = list.length;
      list.forEach(function (w, idx) {
        var pal = ORNAMENT_PALETTE[w.ornament] || ORNAMENT_PALETTE.gold;
        // 트리 높이 구간(-3.5 ~ 3.9)에 황금각으로 골고루 감싸 배치
        var frac = count <= 1 ? 0.52 : (0.12 + (idx / Math.max(1, count - 1)) * 0.74);
        var y = -3.6 + frac * 7.5;
        var radius = (1 - (frac * 0.88 + 0.08)) * 4.35 + 0.28;
        var angle = idx * 2.39996 + hashNum(w.id) * 0.6;

        var geo = (w.ornament === "star" || w.ornament === "snow") ? diamondGeo : sphereGeo;
        var mat = new THREE.MeshStandardMaterial({
          color: pal.hex,
          emissive: pal.emissive,
          emissiveIntensity: w.mine ? 1.05 : 0.72,
          roughness: 0.22,
          metalness: 0.55,
          transparent: true,
          opacity: 0.96,
        });
        var mesh = new THREE.Mesh(geo, mat);
        mesh.position.set(Math.cos(angle) * radius, y, Math.sin(angle) * radius);
        mesh.userData = {
          wish: w,
          baseScale: w.mine ? 1.24 : 1.0,
          baseY: y,
          phase: idx * 0.9,
        };
        mesh.scale.setScalar(mesh.userData.baseScale);

        // 은은한 발광 후광
        var spMat = new THREE.SpriteMaterial({
          map: glowTex,
          color: pal.hex,
          transparent: true,
          opacity: w.mine ? 0.72 : 0.45,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        });
        var sp = new THREE.Sprite(spMat);
        sp.scale.set(1.15, 1.15, 1);
        mesh.add(sp);

        ornamentGroup.add(mesh);
        ornamentMeshes.push(mesh);
        ornamentById[w.id] = mesh;
      });
    }

    // 선택된 오너먼트 강조 링
    var selRingMat = new THREE.MeshBasicMaterial({
      color: 0xfff3c4,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.9,
    });
    var selRing = new THREE.Mesh(ringGeo, selRingMat);
    selRing.visible = false;
    treeExtras.add(selRing);

    // ---------- 4) 오너먼트 걸 때 황금 별가루 폭죽 ----------
    var BURST_N = 48;
    var burstPos = new Float32Array(BURST_N * 3);
    var burstVel = [];
    for (var b = 0; b < BURST_N; b++) burstVel.push(new THREE.Vector3());
    var burstGeo = new THREE.BufferGeometry();
    burstGeo.setAttribute("position", new THREE.BufferAttribute(burstPos, 3));
    var burstMat = new THREE.PointsMaterial({
      size: 0.34,
      map: glowTex,
      color: 0xffe49e,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    var burstPoints = new THREE.Points(burstGeo, burstMat);
    heroGroup.add(burstPoints);
    var burstLife = 0;

    function triggerBurst(pos, hexColor) {
      burstLife = 1.0;
      burstMat.color.setHex(hexColor || 0xffe49e);
      for (var k = 0; k < BURST_N; k++) {
        burstPos[k * 3] = pos.x;
        burstPos[k * 3 + 1] = pos.y;
        burstPos[k * 3 + 2] = pos.z;
        var a1 = Math.random() * Math.PI * 2;
        var a2 = Math.acos(2 * Math.random() - 1);
        var sp = 0.03 + Math.random() * 0.09;
        burstVel[k].set(
          Math.sin(a2) * Math.cos(a1) * sp,
          Math.cos(a2) * sp + 0.03,
          Math.sin(a2) * Math.sin(a1) * sp
        );
      }
      burstGeo.attributes.position.needsUpdate = true;
    }

    // ---------- 5) 겨울밤 3D 눈송이 ----------
    var snowPos = new Float32Array(SNOW_COUNT * 3);
    var snowSpeed = new Float32Array(SNOW_COUNT);
    for (var s = 0; s < SNOW_COUNT; s++) {
      snowPos[s * 3] = (Math.random() - 0.5) * 34;
      snowPos[s * 3 + 1] = (Math.random() - 0.5) * 24;
      snowPos[s * 3 + 2] = (Math.random() - 0.5) * 26;
      snowSpeed[s] = 0.012 + Math.random() * 0.028;
    }
    var snowGeo = new THREE.BufferGeometry();
    snowGeo.setAttribute("position", new THREE.BufferAttribute(snowPos, 3));
    var snowMat = new THREE.PointsMaterial({
      size: isMobile ? 0.24 : 0.22,
      map: snowTex,
      color: 0xf7f1e8,
      transparent: true,
      opacity: 0.52,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    var snowPoints = new THREE.Points(snowGeo, snowMat);
    scene.add(snowPoints);

    // ---------- 5-b) 스크롤할 때 3D 공간 속을 휘리릭 날아가는 멤버 이름 별빛 ----------
    var memberGroup = new THREE.Group();
    scene.add(memberGroup);
    var memberSprites = [];
    var memberTextures = [];
    var rawParts = (opts && opts.participants) || [];
    var cleanParts = rawParts.filter(function (p) {
      // 괄호로 감싼 이름은 카톡의 '나간 사람' 표시라 별자리 이름표에서 뺀다
      return p && p.nickname && !/^\(.*\)$/.test(p.nickname);
    });
    var MAX_TAGS = reducedMotion ? 16 : (isMobile ? 22 : 44);
    var tagColors = ["rgba(244,199,107,0.95)", "rgba(223,139,109,0.95)", "rgba(156,174,140,0.95)", "rgba(255,240,184,0.95)"];
    cleanParts.slice(0, MAX_TAGS).forEach(function (p, idx) {
      var tex = makeMemberTagTexture(THREE, p.nickname, tagColors[idx % tagColors.length]);
      memberTextures.push(tex);
      var mat = new THREE.SpriteMaterial({
        map: tex,
        transparent: true,
        opacity: 0.7,
        depthWrite: false,
      });
      var sp = new THREE.Sprite(mat);
      // 중앙 텍스트 카드를 가리지 않도록 좌우 외곽·상하 별하늘 통로에 배치
      var side = idx % 2 === 0 ? -1 : 1;
      var rx = hashNum("mx" + idx);
      var ry = hashNum("my" + idx);
      var rz = hashNum("mz" + idx);
      var x = side * (6.2 + rx * 7.8);
      var y = (ry - 0.5) * 11.5;
      var z = -18 + (idx / Math.max(1, Math.min(cleanParts.length, MAX_TAGS))) * 30 + (rz - 0.5) * 2.5;
      sp.position.set(x, y, z);
      sp.scale.set(3.4, 0.85, 1);
      sp.userData = {
        nickname: p.nickname,
        baseX: x,
        baseY: y,
        phase: idx * 0.73,
        drift: 0.012 + (idx % 5) * 0.004,
      };
      memberGroup.add(sp);
      memberSprites.push(sp);
    });
    var whooshVel = 0;
    var hoveredMember = null;
    var onSelectMember = (opts && opts.onSelectMember) || function () {};

    // ---------- 6) 카메라·마우스·드래그(별자리·트리)·클릭(별빛 파동·오너먼트·꼭대기 별) ----------
    var progress = 0;
    var targetProgress = 0;
    var pointerX = 0, pointerY = 0;
    var dragSpin = 0;
    var galaxySpinBoost = 0;
    var monthPanTarget = 0;
    var monthPanCurrent = 0;
    var snowFlurry = 0;
    var personalFocusActive = false;

    // 2막 월별 봉우리 강조 3D 비콘
    var beaconMat = new THREE.SpriteMaterial({
      map: glowTex,
      color: 0xffe49e,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    var monthBeacon = new THREE.Sprite(beaconMat);
    monthBeacon.scale.set(2.4, 5.2, 1);
    monthBeacon.visible = false;
    heroGroup.add(monthBeacon);
    var beaconLife = 0;

    // 4막 '내 별자리만 밝히기' 황금 연결선 레이어
    var personalLineGeo = new THREE.BufferGeometry();
    personalLineGeo.setAttribute("position", new THREE.Float32BufferAttribute([], 3));
    var personalLineMat = new THREE.LineBasicMaterial({
      color: 0xffe082,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    var personalLines = new THREE.LineSegments(personalLineGeo, personalLineMat);
    heroGroup.add(personalLines);

    function setConstellationFocus(nicknames) {
      var names = (nicknames || []).filter(Boolean);
      if (!names.length) {
        personalFocusActive = false;
        personalLineGeo.setAttribute("position", new THREE.Float32BufferAttribute([], 3));
        return;
      }
      var nameSet = {};
      names.forEach(function (n) { nameSet[n] = true; });
      var myNodeIds = {};
      usableNodes.forEach(function (n) {
        if ((n.type === "person" && nameSet[n.label]) || (n.maker && nameSet[n.maker])) {
          myNodeIds[n.id] = true;
        }
      });
      var pVerts = [];
      knowEdges.forEach(function (e) {
        if (!myNodeIds[e.source] && !myNodeIds[e.target]) return;
        var aPos = node3D[e.source];
        var bPos = node3D[e.target];
        if (!aPos || !bPos) return;
        pVerts.push(aPos.x, aPos.y, aPos.z, bPos.x, bPos.y, bPos.z);
      });
      personalFocusActive = pVerts.length > 0;
      personalLineGeo.setAttribute("position", new THREE.Float32BufferAttribute(pVerts, 3));
      if (personalFocusActive) {
        triggerBurst(new THREE.Vector3(0, 0.4, 0), 0xffe082);
      }
    }

    function focusMonth(idx, total) {
      var n = Math.max(1, total || monthly.length);
      var u = n <= 1 ? 0.5 : clamp(idx / (n - 1), 0, 1);
      var x = (u - 0.5) * 20;
      var cnt = (monthly[idx] && monthly[idx].count) || 0;
      var h = cnt / maxMonthCount;
      var y = -3.4 + Math.pow(h, 0.72) * 7.2;
      monthPanTarget = clamp(x * 0.48, -6.5, 6.5);
      monthBeacon.position.set(x, y + 0.6, 1.2);
      monthBeacon.visible = true;
      beaconLife = 1.0;
      triggerBurst(new THREE.Vector3(x, y + 0.3, 1.2), h > 0.75 ? 0xfff0b8 : 0xf4c76b);
    }

    function setGalaxyBucket(bucket) {
      galaxySpinBoost = 0.095;
      var cMap = { all: 0xf4c76b, practice: 0x9cae8c, work: 0xdf8b6d, community: 0x7ca6d8 };
      var tint = new THREE.Color(cMap[bucket] || 0xf4c76b);
      for (var i = 0; i < PARTICLE_COUNT; i++) {
        var i3 = i * 3;
        var arm = i % 4;
        var base = arm === 0 ? cTerra : (arm === 1 ? cGold : (arm === 2 ? cSage : cSky));
        if (bucket === "all") {
          tmpCol.copy(base).lerp(cCream, 0.22);
        } else {
          tmpCol.copy(base).lerp(tint, 0.68).lerp(cCream, 0.14);
        }
        actCol[2][i3] = tmpCol.r; actCol[2][i3 + 1] = tmpCol.g; actCol[2][i3 + 2] = tmpCol.b;
      }
      triggerBurst(new THREE.Vector3(0, 0.2, 1.5), cMap[bucket] || 0xf4c76b);
    }

    function emitEmpathySpark() {
      var rx = (Math.random() - 0.5) * 5.2;
      var ry = -1.2 + Math.random() * 2.4;
      triggerBurst(new THREE.Vector3(rx, ry, 2.2), Math.random() > 0.5 ? 0xdf8b6d : 0xf4c76b);
    }

    function setTreeMood(mood) {
      var pineA, pineB, garA, garB, lightHex, rimHex, starHex;
      if (mood === "white") {
        pineA = new THREE.Color(0x9fc5e8); pineB = new THREE.Color(0xf0f7ff);
        garA = new THREE.Color(0xfff4cf);  garB = new THREE.Color(0xc7e2ff);
        lightHex = 0xe0f2fe; rimHex = 0x93c5fd; starHex = 0xffffff;
      } else if (mood === "aurora") {
        pineA = new THREE.Color(0x2dd4bf); pineB = new THREE.Color(0x818cf8);
        garA = new THREE.Color(0xfde68a);  garB = new THREE.Color(0xc084fc);
        lightHex = 0xa7f3d0; rimHex = 0xa78bfa; starHex = 0xfef08a;
      } else {
        pineA = cPine; pineB = cSage;
        garA = cGold;  garB = cTerra;
        lightHex = 0xffd28a; rimHex = 0xdf8b6d; starHex = 0xfff3c4;
      }
      for (var i = 0; i < PARTICLE_COUNT; i++) {
        var i3 = i * 3;
        var r1 = hashNum("a" + i);
        if (i < PARTICLE_COUNT * 0.84) {
          var isGar = (i % 9 === 0);
          if (isGar) tmpCol.copy(i % 18 === 0 ? garB : garA);
          else if (i % 13 === 0) tmpCol.copy(cCream);
          else tmpCol.copy(pineA).lerp(pineB, r1 * 0.88);
          actCol[5][i3] = tmpCol.r; actCol[5][i3 + 1] = tmpCol.g; actCol[5][i3 + 2] = tmpCol.b;
        }
      }
      keyLight.color.setHex(lightHex);
      rimLight.color.setHex(rimHex);
      starMat.color.setHex(starHex);
      haloMat.color.setHex(lightHex);
      triggerBurst(new THREE.Vector3(0, 1.4, 1.8), lightHex);
    }

    var dragging = false;
    var dragLastX = 0;
    var dragMoved = 0;
    var downX = 0, downY = 0;
    var raycaster = new THREE.Raycaster();
    var mouseNDC = new THREE.Vector2();
    var unprojVec = new THREE.Vector3();
    var onSelectWish = (opts && opts.onSelectWish) || function () {};
    var onTopStarClick = (opts && opts.onTopStarClick) || function () {};
    var onSkyClick = (opts && opts.onSkyClick) || function () {};
    var hoveredTopStar = false;

    function updateMouseNDC(ev) {
      var rect = canvas.getBoundingClientRect();
      mouseNDC.x = ((ev.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
      mouseNDC.y = -((ev.clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1;
      pointerX = mouseNDC.x;
      pointerY = mouseNDC.y;
    }

    function pickTreeTarget() {
      if (progress < 4.35) return { ornament: null, topStar: false };
      raycaster.setFromCamera(mouseNDC, camera);
      var starHits = raycaster.intersectObject(topStar, false);
      if (starHits.length) return { ornament: null, topStar: true };
      if (!ornamentMeshes.length) return { ornament: null, topStar: false };
      var hits = raycaster.intersectObjects(ornamentMeshes, false);
      return { ornament: hits.length ? hits[0].object : null, topStar: false };
    }

    function canDragRotate() {
      return progress > 4.2 || (progress >= 2.55 && progress <= 3.55);
    }

    function pickMemberSprite() {
      if (!memberSprites.length) return null;
      raycaster.setFromCamera(mouseNDC, camera);
      var hits = raycaster.intersectObjects(memberSprites, false);
      if (!hits.length) return null;
      var sp = hits[0].object;
      return (sp.material && sp.material.opacity > 0.18) ? sp : null;
    }

    function onPointerMove(ev) {
      updateMouseNDC(ev);
      if (dragging && canDragRotate()) {
        var dx = ev.clientX - dragLastX;
        dragLastX = ev.clientX;
        dragMoved += Math.abs(dx);
        dragSpin += dx * 0.008;
      }
      var pick = pickTreeTarget();
      hoveredMesh = pick.ornament;
      hoveredTopStar = pick.topStar;
      hoveredMember = (!pick.ornament && !pick.topStar) ? pickMemberSprite() : null;
      if (opts && opts.onHoverChange) {
        opts.onHoverChange(!!pick.ornament || pick.topStar || !!hoveredMember);
      }
    }

    function isUiControl(target) {
      if (!target || !target.closest) return false;
      return !!target.closest(
        "button, a, input, textarea, select, label, summary, .chronicle-card, .chronicle-constellation-panel, .chronicle-stage-header, .chronicle-tree-panel, .chronicle-tree-stage-hint, .chronicle-wish-card, .chronicle-top, .chronicle-rail"
      );
    }

    function onPointerDown(ev) {
      if (ev.button !== 0 || isUiControl(ev.target)) return;
      downX = ev.clientX; downY = ev.clientY;
      dragMoved = 0;
      if (canDragRotate()) {
        dragging = true;
        dragLastX = ev.clientX;
      }
    }

    function onPointerUp(ev) {
      if (dragging) dragging = false;
      if (isUiControl(ev.target)) return;
      var totalMove = Math.hypot(ev.clientX - downX, ev.clientY - downY);
      if (totalMove > 10) return;

      updateMouseNDC(ev);
      if (progress >= 4.35) {
        var pick = pickTreeTarget();
        if (pick.topStar) {
          snowFlurry = 1.0;
          triggerBurst(topStar.position, 0xfff4c2);
          onTopStarClick();
          return;
        }
        if (pick.ornament && pick.ornament.userData && pick.ornament.userData.wish) {
          selectedWishId = pick.ornament.userData.wish.id;
          onSelectWish(pick.ornament.userData.wish);
          return;
        }
      }

      // 날아가는 멤버 이름 별빛 클릭 → 별빛 폭죽 + 동료 프로필 카드!
      var hitMem = pickMemberSprite();
      if (hitMem && hitMem.userData && hitMem.userData.nickname) {
        var localMem = heroGroup.worldToLocal(hitMem.position.clone());
        triggerBurst(localMem, 0xffe49e);
        onSelectMember(hitMem.userData.nickname);
        return;
      }

      // 빈 밤하늘 클릭 → 손끝 3D 위치에서 황금 별빛 파동!
      unprojVec.set(mouseNDC.x, mouseNDC.y, 0.5).unproject(camera);
      var dir = unprojVec.sub(camera.position).normalize();
      var worldPos = camera.position.clone().add(dir.multiplyScalar(11.5));
      var localPos = heroGroup.worldToLocal(worldPos);
      triggerBurst(localPos, Math.random() > 0.4 ? 0xf4c76b : 0xdf8b6d);
      onSkyClick(mouseNDC.x);
    }

    window.addEventListener("pointermove", onPointerMove, { passive: true });
    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("pointerup", onPointerUp);

    function resize() {
      var w = canvas.clientWidth || window.innerWidth;
      var h = Math.max(1, canvas.clientHeight || window.innerHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h, false);
    }
    window.addEventListener("resize", resize);

    // 6막별 카메라 목표 궤적
    var CAM_POS = [
      new THREE.Vector3(0, 0.2, 13.5),   // 0막: 첫 불씨 클로즈업
      new THREE.Vector3(0, 1.4, 18.0),   // 1막: 월별 성장 산맥 파노라마
      new THREE.Vector3(0, 4.4, 15.5),   // 2막: 창작 은하 내려다보기
      new THREE.Vector3(0, 0.8, 16.5),   // 3막: 별자리 관계망 정면
      new THREE.Vector3(0, 0.2, 14.2),   // 4막: 등불 회랑
      new THREE.Vector3(0, 0.8, 15.6),   // 5막: 3D 크리스마스 트리 정면
    ];
    var camTarget = new THREE.Vector3();

    var raf = 0;
    var disposed = false;
    var startTime = performance.now();

    function animate(now) {
      if (disposed) return;
      raf = requestAnimationFrame(animate);
      if (document.hidden) return;

      var t = (now - startTime) * 0.001;
      progress = lerp(progress, targetProgress, reducedMotion ? 0.25 : 0.075);

      var seg = Math.min(4, Math.floor(progress));
      var frac = smoothstep(progress - seg);
      var pA = actPos[seg], pB = actPos[seg + 1];
      var cA = actCol[seg], cB = actCol[seg + 1];

      // 1) 히어로 입자 위치·색상 보간 + 미세한 호흡
      var posArr = pGeo.attributes.position.array;
      var colArr = pGeo.attributes.color.array;
      var breathe = reducedMotion ? 0 : 0.08;
      for (var i = 0; i < PARTICLE_COUNT; i++) {
        var i3 = i * 3;
        var wobble = breathe ? Math.sin(t * 1.1 + i * 0.17) * breathe : 0;
        posArr[i3]     = lerp(pA[i3],     pB[i3],     frac);
        posArr[i3 + 1] = lerp(pA[i3 + 1], pB[i3 + 1], frac) + wobble;
        posArr[i3 + 2] = lerp(pA[i3 + 2], pB[i3 + 2], frac);

        colArr[i3]     = lerp(cA[i3],     cB[i3],     frac);
        colArr[i3 + 1] = lerp(cA[i3 + 1], cB[i3 + 1], frac);
        colArr[i3 + 2] = lerp(cA[i3 + 2], cB[i3 + 2], frac);
      }
      pGeo.attributes.position.needsUpdate = true;
      pGeo.attributes.color.needsUpdate = true;

      // 2) 막별 회전 (은하 가속·별자리 및 트리 드래그 포함)
      galaxySpinBoost *= 0.94;
      if (!reducedMotion) {
        if (progress > 4.2) {
          heroGroup.rotation.y = lerp(heroGroup.rotation.y, t * 0.14 + dragSpin, 0.08);
        } else if (progress >= 2.55 && progress <= 3.55) {
          heroGroup.rotation.y = lerp(heroGroup.rotation.y, t * 0.07 + dragSpin, 0.08);
        } else {
          dragSpin *= 0.95;
          heroGroup.rotation.y = lerp(
            heroGroup.rotation.y,
            Math.sin(t * 0.18) * 0.22 + (progress >= 1.5 && progress <= 2.55 ? t * 0.10 + galaxySpinBoost * 18 : 0),
            0.05
          );
        }
      } else {
        heroGroup.rotation.y = dragSpin;
      }

      // 2-b) 2막 월별 봉우리 비콘 페이드
      var act1Vis = clamp(1 - Math.abs(progress - 1.0) * 1.4, 0, 1);
      if (beaconLife > 0.02 && act1Vis > 0.02) {
        beaconLife *= 0.988;
        beaconMat.opacity = beaconLife * act1Vis * 0.85;
      } else {
        beaconMat.opacity = 0;
        monthBeacon.visible = false;
      }

      // 3) 3막 별자리 연결선 페이드 (progress 2.5~3.5 부근에서 환하게)
      var distAct3 = Math.abs(progress - 3.0);
      var act3Vis = clamp(1 - distAct3 * 1.35, 0, 1);
      lineMat.opacity = act3Vis * (personalFocusActive ? 0.1 : 0.3);
      personalLineMat.opacity = act3Vis * (personalFocusActive ? 0.92 : 0);

      // 4) 5막 크리스마스 트리 별·오너먼트 페이드
      var treeVis = clamp((progress - 4.25) / 0.55, 0, 1);
      treeExtras.visible = treeVis > 0.01;
      if (treeExtras.visible) {
        starMat.opacity = treeVis;
        haloMat.opacity = treeVis * (0.72 + Math.sin(t * 2.4) * 0.14 + (hoveredTopStar ? 0.22 : 0));
        treeLight.intensity = treeVis * (1.5 + snowFlurry * 1.1);
        topStar.rotation.y = t * (0.7 + snowFlurry * 2.2);
        topStar.scale.setScalar((hoveredTopStar ? 1.28 : 0.85) + treeVis * 0.2 + Math.sin(t * 2.2) * 0.05 + snowFlurry * 0.28);

        ornamentMeshes.forEach(function (m) {
          var isSel = selectedWishId && m.userData.wish.id === selectedWishId;
          var isHov = hoveredMesh === m;
          var wantScale = m.userData.baseScale * (isSel ? 1.48 : (isHov ? 1.32 : 1.0)) * treeVis;
          m.scale.setScalar(lerp(m.scale.x, wantScale, 0.18));
          m.position.y = m.userData.baseY + Math.sin(t * 1.8 + m.userData.phase) * 0.06;
          m.material.opacity = treeVis * 0.96;
        });

        if (selectedWishId && ornamentById[selectedWishId]) {
          var sm = ornamentById[selectedWishId];
          selRing.visible = true;
          selRing.position.copy(sm.position);
          selRing.lookAt(camera.position);
          selRing.scale.setScalar(1 + Math.sin(t * 3.5) * 0.12);
        } else {
          selRing.visible = false;
        }
      } else {
        treeLight.intensity = 0;
      }

      // 5) 황금 별가루 폭죽 업데이트
      if (burstLife > 0.01) {
        burstLife *= 0.955;
        burstMat.opacity = burstLife;
        for (var k = 0; k < BURST_N; k++) {
          burstPos[k * 3] += burstVel[k].x;
          burstPos[k * 3 + 1] += burstVel[k].y;
          burstPos[k * 3 + 2] += burstVel[k].z;
          burstVel[k].y -= 0.0012;
        }
        burstGeo.attributes.position.needsUpdate = true;
      } else {
        burstMat.opacity = 0;
      }

      // 6) 겨울 눈송이 천천히 낙하 (꼭대기 별 클릭 시 5초간 화이트 크리스마스 눈보라!)
      snowFlurry *= 0.992;
      if (snowFlurry < 0.005) snowFlurry = 0;
      snowMat.opacity = 0.52 + snowFlurry * 0.42;
      snowMat.size = (isMobile ? 0.24 : 0.22) * (1 + snowFlurry * 0.45);
      if (!reducedMotion) {
        var sArr = snowGeo.attributes.position.array;
        var flurryMult = 1 + snowFlurry * 3.2;
        for (var si = 0; si < SNOW_COUNT; si++) {
          var si3 = si * 3;
          sArr[si3 + 1] -= snowSpeed[si] * flurryMult;
          sArr[si3] += Math.sin(t * (0.6 + snowFlurry * 2.0) + si) * (0.004 + snowFlurry * 0.025);
          if (sArr[si3 + 1] < -12) {
            sArr[si3 + 1] = 12;
            sArr[si3] = (Math.random() - 0.5) * 34;
          }
        }
        snowGeo.attributes.position.needsUpdate = true;
      }

      // 6-b) 스크롤 속도에 맞춰 3D 통로를 휘리릭 날아가는 65명 멤버 이름 별빛
      whooshVel *= 0.90;
      if (memberSprites.length) {
        // 이름표는 첫 화면과 별자리 막에서만 또렷하게. 글 상자가 있는 막(파도·도구·말들·트리)에서는
        // 상자 뒤에서 잘린 이름이 어수선하게 보이므로 거의 지우고, 스크롤로 휘리릭 넘길 때만 스친다.
        var heroVis = clamp(1 - progress * 1.6, 0, 1);
        var starVis = clamp(1 - Math.abs(progress - 3.0) * 1.8, 0, 1);
        var whooshVis = clamp(Math.abs(whooshVel) * 9, 0, 0.55);
        var treeDim = Math.max(heroVis * 0.8, starVis, whooshVis, 0.08);
        for (var mi = 0; mi < memberSprites.length; mi++) {
          var msp = memberSprites[mi];
          var ud = msp.userData;
          var isHovM = (hoveredMember === msp);
          if (!reducedMotion && !isHovM) {
            msp.position.z += ud.drift + whooshVel * 22;
            if (msp.position.z > 13.5) msp.position.z -= 31.5;
            else if (msp.position.z < -18) msp.position.z += 31.5;
            msp.position.x = ud.baseX + Math.sin(t * 0.45 + ud.phase) * 0.45;
            msp.position.y = ud.baseY + Math.cos(t * 0.52 + ud.phase) * 0.35;
          }
          // 원근 깊이에 따라 부드럽게 나타났다가 카메라 옆을 스치며 사라짐
          var z = msp.position.z;
          var fadeIn = clamp((z + 18) / 7.5, 0, 1);
          var fadeOut = clamp((13.5 - z) / 5.0, 0, 1);
          var speedGlow = clamp(Math.abs(whooshVel) * 4.5, 0, 0.25);
          msp.material.opacity = fadeIn * fadeOut * (isHovM ? 1.0 : (0.68 + speedGlow)) * treeDim;
          var wantW = isHovM ? 4.35 : (3.4 + speedGlow * 1.4);
          var wantH = wantW * 0.25;
          msp.scale.x = lerp(msp.scale.x, wantW, 0.16);
          msp.scale.y = lerp(msp.scale.y, wantH, 0.16);
        }
      }

      // 7) 카메라 부드러운 이동 + 2막 산맥 패닝 + 4막 별자리·6막 트리 좌측 무대 정렬
      camTarget.lerpVectors(CAM_POS[seg], CAM_POS[seg + 1], frac);
      monthPanCurrent = lerp(monthPanCurrent, monthPanTarget * act1Vis, 0.06);
      // 데스크톱 4막(별자리)·6막(트리)에서는 오른쪽에 패널이 뜨므로 3D 조형을 왼쪽 열린 무대 중앙에 배치
      var shiftX = !isMobile ? (2.1 * treeVis + 2.2 * act3Vis) : 0;
      // 세로로 긴 화면(폰)은 가로 시야가 좁아 별자리·트리 양옆이 잘린다.
      // 조형 폭이 다 들어오도록 카메라를 뒤로 빼고, 위쪽 제목 상자를 피해 조형을 조금 아래에 둔다.
      var fitZ = camTarget.z;
      var lookUp = 0;
      if (camera.aspect < 1) {
        var hTan = Math.tan(camera.fov * Math.PI / 360) * camera.aspect;
        var needZ = Math.max(act3Vis * (8.2 / hTan), treeVis * (5.0 / hTan));
        fitZ = Math.min(36, Math.max(camTarget.z, needZ));
        lookUp = act3Vis * 2.2 + treeVis * 2.4;
      }
      // 폰에서는 손가락 위치로 카메라가 흔들리지 않게(터치하면 한쪽으로 쏠려 보인다)
      var px = isMobile ? 0 : pointerX, py = isMobile ? 0 : pointerY;
      camera.position.x = lerp(camera.position.x, camTarget.x + shiftX + monthPanCurrent + px * 0.85, 0.06);
      camera.position.y = lerp(camera.position.y, camTarget.y + lookUp + py * 0.55, 0.06);
      camera.position.z = lerp(camera.position.z, fitZ, 0.06);
      camera.lookAt(shiftX * 0.44 + monthPanCurrent * 0.65, 0.25 + lookUp, 0);

      renderer.render(scene, camera);
    }

    raf = requestAnimationFrame(animate);

    return {
      isWebGL: true,
      setProgress: function (p) {
        var next = clamp(p, 0, 5);
        var delta = next - targetProgress;
        if (Math.abs(delta) > 0.0002) {
          whooshVel = clamp(whooshVel + delta * 1.8, -0.42, 0.42);
        }
        targetProgress = next;
      },
      setWishes: setWishes,
      highlightOrnament: function (id) { selectedWishId = id || null; },
      burstAtWish: function (id, ornamentKey) {
        var mesh = id && ornamentById[id];
        var pal = ORNAMENT_PALETTE[ornamentKey] || ORNAMENT_PALETTE.gold;
        triggerBurst(mesh ? mesh.position : new THREE.Vector3(0, 1.5, 1.5), pal.hex);
      },
      focusMonth: focusMonth,
      setGalaxyBucket: setGalaxyBucket,
      setConstellationFocus: setConstellationFocus,
      emitEmpathySpark: emitEmpathySpark,
      setTreeMood: setTreeMood,
      triggerStarFlurry: function () {
        snowFlurry = 1.0;
        triggerBurst(topStar.position, 0xfff4c2);
      },
      destroy: function () {
        disposed = true;
        cancelAnimationFrame(raf);
        window.removeEventListener("resize", resize);
        window.removeEventListener("pointermove", onPointerMove);
        window.removeEventListener("pointerdown", onPointerDown);
        window.removeEventListener("pointerup", onPointerUp);
        pGeo.dispose(); pMat.dispose();
        lineGeo.dispose(); lineMat.dispose();
        personalLineGeo.dispose(); personalLineMat.dispose();
        beaconMat.dispose();
        snowGeo.dispose(); snowMat.dispose();
        burstGeo.dispose(); burstMat.dispose();
        starGeo.dispose(); starMat.dispose();
        haloMat.dispose();
        sphereGeo.dispose(); diamondGeo.dispose(); ringGeo.dispose(); selRingMat.dispose();
        memberSprites.forEach(function (sp) { if (sp.material) sp.material.dispose(); });
        memberTextures.forEach(function (tx) { if (tx) tx.dispose(); });
        glowTex.dispose(); snowTex.dispose();
        renderer.dispose();
      },
    };
  }

  window.ArchiveChronicleScene = {
    create: createScene,
    ORNAMENT_PALETTE: ORNAMENT_PALETTE,
  };
})();

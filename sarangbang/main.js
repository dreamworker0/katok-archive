import * as T from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { Crowd } from './crowd.js';
import { Person, HAIR, HAIRC, SKIN, TOP, TOPC, ACC } from './people.js';
import { buildWorld, SPOTS } from './world.js';
import { canvasTex, rng } from './kit.js';
import { setSound, isOn, state, renderSong, blip } from './sound.js';

/** 사랑방을 연다. 사람과 이야기는 로그인한 회원만 읽는 문서에서 받아 온다(entry.js).
 *  여기 적힌 코드는 공개된다 — 이름이나 말풍선 글을 적지 않는다. */
export function start({ people, talk: talks, search = {} }) {
const PEOPLE = {}, TALK = {};
for (const p of people) if (SPOTS[p.seat]) PEOPLE[p.seat] = { name: p.name, org: p.org || '', topics: p.topics || [], g: p.group, look: p.look };
// 빠진 사람이 있으면 그 사람의 말도 빼고, 아무도 없는 모임은 접는다.
for (const g of talks) if (Object.values(PEOPLE).some((p) => p.g === g.key)) TALK[g.key] = { label: g.label, lines: g.lines.filter((l) => PEOPLE[l.seat]).map((l) => [l.seat, l.text]) };
for (const id in PEOPLE) if (!TALK[PEOPLE[id].g]) delete PEOPLE[id];

const $ = (s) => document.querySelector(s), Q = new URLSearchParams(location.search), still = Q.has('still');
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const ren = new T.WebGLRenderer({ canvas: $('#c'), antialias: true, powerPreference: 'high-performance', preserveDrawingBuffer: still });
ren.shadowMap.enabled = true; ren.shadowMap.type = T.PCFSoftShadowMap; ren.toneMapping = T.ACESFilmicToneMapping; ren.toneMappingExposure = 1.02;
const scene = new T.Scene();
scene.background = canvasTex(32, 512, (q, w, h) => { const g = q.createLinearGradient(0, 0, 0, h); g.addColorStop(0, '#3b2a4d'); g.addColorStop(0.45, '#8a4f5e'); g.addColorStop(0.8, '#d98a62'); g.addColorStop(1, '#efb079'); q.fillStyle = g; q.fillRect(0, 0, w, h); });
const pm = new T.PMREMGenerator(ren); scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture; scene.environmentIntensity = 0.55;
const cam = new T.PerspectiveCamera(26, 1, 1, 220), ctl = new OrbitControls(cam, ren.domElement);
Object.assign(ctl, { enableDamping: true, dampingFactor: 0.07, minPolarAngle: 0.5, maxPolarAngle: 1.42, minAzimuthAngle: -0.25, maxAzimuthAngle: 1.75, minDistance: 5, maxDistance: 125, enablePan: false, rotateSpeed: 0.6 });
const world = buildWorld(scene);

// ── 사람들
let saved = {}; try { saved = JSON.parse(localStorage.getItem('sarangbang-look') || '{}'); } catch { }
const P = {}; for (const id in PEOPLE) { const info = { ...PEOPLE[id], look: { ...PEOPLE[id].look, ...saved[id] } }; P[id] = new Person(id, info, SPOTS[id]); scene.add(P[id].root); }
const all = Object.values(P); scene.updateMatrixWorld(true); const crowd = new Crowd(scene, all);

// ── 이야기 나누기: 모임마다 한 사람씩 돌아가며 말한다
const layer = $('#bubbles'), v = new T.Vector3(), R = rng(9);
const groups = Object.entries(TALK).map(([key, g], n) => {
  const ids = Object.keys(PEOPLE).filter((i) => PEOPLE[i].g === key), el = document.createElement('div'); el.className = 'bubble'; el.innerHTML = '<b></b><small></small><span></span>'; layer.append(el);
  const c = ids.reduce((a, i) => a.add(P[i].root.position), new T.Vector3()).multiplyScalar(1 / ids.length); ids.forEach((i) => { P[i].group = key; });
  return { key, ...g, ids, el, c, i: -1, wait: 0.4 + n * 0.5, left: 0, who: null };
});
// 이름 밑에 기관 이름을 적는다. 어디인지 모르는 사람은 이름만 둔다.
function named(e, p) { e.textContent = p.info.name; if (p.info.org) { const s = document.createElement('small'); s.textContent = p.info.org; e.append(s); } }
const tags = all.map((p) => { const e = document.createElement('div'); e.className = 'tag'; named(e, p); layer.append(e); return e; });
function talk(dt) {
  for (const g of groups) {
    if (g.who) { g.left -= dt; if (g.left <= 0) { g.last = g.who; g.who = null; g.wait = 0.35 + R() * 0.7; g.el.classList.remove('on'); } continue; }
    g.wait -= dt; if (g.wait > 0 || !g.lines.length) continue;
    g.i = (g.i + 1) % g.lines.length; const [id, text] = g.lines[g.i]; g.who = P[id]; g.who.gest = (R() * 3) | 0; g.vis = focus === g.key || (focus === 'all' && groups.filter((o) => o !== g && o.who && o.vis).length < (innerWidth < 700 ? 3 : 5)); g.left = 2.3 + text.length * 0.075; g.el.children[0].textContent = g.who.info.name; g.el.children[1].textContent = g.who.info.org; g.el.children[2].textContent = text; g.el.classList.add('on'); blip(id, focus === g.key);
    const h = g.who.headPos(new T.Vector3()); h.y += 0.3; for (const j of g.ids) if (P[j] !== g.who) { if (!P[j].spot.sing) P[j].lookAt(h); if (R() < 0.3) setTimeout(() => { P[j].joy = 1 + R(); if (R() < 0.45) pop(P[j]); }, 900 + R() * 900); }
    const o = P[g.ids.filter((j) => j !== id)[(R() * (g.ids.length - 1)) | 0]]; if (o && !g.who.spot.sing) { const q = o.headPos(new T.Vector3()); q.y += 0.3; g.who.lookAt(q); }
  }
}
// ── 말풍선 위 반응
const REACT = ['ㅋㅋㅋ', '♥', '오!', '짝짝', '좋아요', '^^', '♪'].map((s) => canvasTex(256, 128, (q) => { q.font = '900 62px "Pretendard","Malgun Gothic",sans-serif'; q.textAlign = 'center'; q.textBaseline = 'middle'; q.lineWidth = 16; q.lineJoin = 'round'; q.strokeStyle = '#fff6ea'; q.strokeText(s, 128, 66); q.fillStyle = s === '♥' ? '#e2503f' : '#b4502f'; q.fillText(s, 128, 66); }));
const pops = []; function pop(p, k = p.group === 'music' ? 6 : (R() * 6) | 0) { const m = new T.Sprite(new T.SpriteMaterial({ map: REACT[k], transparent: true, depthTest: false })); p.headPos(m.position); m.position.y += 0.95; m.position.x += (R() - 0.5) * 0.3; scene.add(m); pops.push({ m, t: 0 }); }
// ── 다 같이 건배
const CN = 420, conf = new T.InstancedMesh(new T.PlaneGeometry(0.13, 0.075), new T.MeshBasicMaterial({ side: T.DoubleSide }), CN), cs = [], dm = new T.Object3D(); conf.visible = false; conf.frustumCulled = false; scene.add(conf);
for (let i = 0; i < CN; i++) { conf.setColorAt(i, new T.Color(['#ff7a5c', '#ffc857', '#7fc8b8', '#fff0dc', '#f49ac1'][i % 5])); cs.push({}); }
let confT = 0; function cheer() { all.forEach((p, i) => setTimeout(() => { p.cheer = 3 + R() * 0.8; if (i % 3 === 0) pop(p); }, R() * 380)); confT = 5; conf.visible = true; cs.forEach((c) => { const a = R() * 6.3, r = R() * 11; Object.assign(c, { x: 3.5 + Math.sin(a) * r, y: 4.5 + R() * 5, z: Math.cos(a) * r + 3, s: 1 + R() * 1.1, p: R() * 6 }); }); blip('cheer', true); }

// ── 카메라
const VIEWS = { all: [new T.Vector3(3.9, -0.3, 4.3), 0.56, 0.96, 16.2, 9.7], table: [new T.Vector3(2.4, 0.95, 1.2), 0.62, 1.06, 3.5, 2.6], fire: [new T.Vector3(-3.5, 1.15, -3.2), 0.5, 1.12, 3.6, 2.6], board: [new T.Vector3(-5.2, 1.15, 2.8), 0.95, 1.14, 3.1, 2.4], bar: [new T.Vector3(5.1, 1.25, -3.5), 0.3, 1.13, 3.1, 2.3], dine: [new T.Vector3(10.1, 0.9, 4.6), 0.42, 1.04, 4.6, 3.0], books: [new T.Vector3(11.3, 1.1, -2.4), 0.3, 1.08, 3.7, 2.6], music: [new T.Vector3(-4.4, 1.0, 6.4), 0.5, 1.12, 3.1, 2.3], games: [new T.Vector3(1.2, 0.7, 6.2), 0.6, 1.04, 2.9, 2.2], camp: [new T.Vector3(6.4, 0.55, 12.3), 0.55, 1.08, 3.2, 2.4], snow: [new T.Vector3(12.6, 0.7, 10.9), 0.3, 1.12, 2.9, 2.0], yard: [new T.Vector3(-1.9, 0.75, 11.1), 0.42, 1.13, 2.9, 2.1] };
let foot = 0, focus = 'all', fly = null, lastTouch = -99, clock = 0, sel = null;
const fitDist = (w, h) => { if (cam.aspect < 0.8 && w > 10) w = 12.4; const t = Math.tan(cam.fov * Math.PI / 360); return Math.max(h / t / (1 - foot / innerHeight), w / (t * cam.aspect)); };
const orbit = (c, az, po, d) => new T.Vector3(Math.sin(az) * Math.sin(po), Math.cos(po), Math.cos(az) * Math.sin(po)).multiplyScalar(d).add(c);
function goTo(key, sec = 1.7) { focus = key; const [c, az, po, w, h] = VIEWS[key]; const d = fitDist(w, h); start(c, az, po, d, sec); document.querySelectorAll('nav button[data-v]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.v === key)); layer.classList.toggle('near', key !== 'all'); $('#note').hidden = key !== 'all'; }
function start(c, az, po, d, sec) { const s = new T.Spherical().setFromVector3(cam.position.clone().sub(ctl.target)); fly = { t: 0, sec: calm ? 0.01 : sec, c0: ctl.target.clone(), c1: c.clone(), a: [s.theta, s.phi, s.radius], b: [az, po, d] }; }
function moveCam(dt) {
  if (fly) { fly.t = Math.min(1, fly.t + dt / fly.sec); const e = fly.t < 0.5 ? 4 * fly.t ** 3 : 1 - (-2 * fly.t + 2) ** 3 / 2, L = T.MathUtils.lerp; ctl.target.lerpVectors(fly.c0, fly.c1, e); cam.position.copy(orbit(ctl.target, L(fly.a[0], fly.b[0], e), L(fly.a[1], fly.b[1], e), L(fly.a[2], fly.b[2], e))); if (fly.t === 1) { fly = null; swing = 0; } }
  else if (!calm && !still && clock - lastTouch > 9 && !sel) { swing += dt; const a = Math.cos(swing * 0.13) * 0.00055 * (dt * 60); cam.position.sub(ctl.target).applyAxisAngle(new T.Vector3(0, 1, 0), a).add(ctl.target); }
  ctl.update();
  clearWay();
}
// 한 사람을 가까이 볼 때 그 앞을 가리는 사람만 잠시 숨긴다.
// 카메라 앞쪽을 통째로 자르면(near) 축소했을 때 방과 바닥까지 잘려 나간다.
const ln = new T.Line3(), hd = new T.Vector3(), on = new T.Vector3(); let seen = 0;
function clearWay() {
  const near = sel && cam.position.distanceTo(ctl.target) < seen * 1.35; if (near) { sel.headPos(hd); hd.y -= 0.1; ln.set(cam.position, hd); }
  for (const p of all) {
    let gone = false; if (near && p !== sel) { p.headPos(v); v.y -= 0.1; ln.closestPointToPoint(v, true, on); gone = on.distanceTo(hd) > 0.55 && on.distanceTo(v) < 0.95; }
    if (gone !== !!p.gone) { p.gone = gone; world.seatShade(p.id, !gone); }
  }
}
let swing = 0; ctl.addEventListener('start', () => { fly = null; lastTouch = clock; }); ctl.addEventListener('end', () => { lastTouch = clock; });

// ── 화질: 느린 컴퓨터에서는 후처리를 끄고 해상도를 낮춘다
let comp = null, gtao, bloom, tilt, hq = false, dpr = 1;
const TILT = { uniforms: { tDiffuse: { value: null }, r: { value: new T.Vector2() }, amt: { value: 1 } }, vertexShader: 'varying vec2 u;void main(){u=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
  fragmentShader: 'uniform sampler2D tDiffuse;uniform vec2 r;uniform float amt;varying vec2 u;void main(){float d=smoothstep(.27,.62,abs(u.y-.49));float b=d*amt;vec4 s=vec4(0.);float w=0.;for(int i=0;i<22;i++){float f=float(i);float a=f*2.39996;float q=sqrt(f/22.);vec2 o=vec2(cos(a),sin(a))*q*b*r;float k=1.;s+=texture2D(tDiffuse,u+o)*k;w+=k;}s/=w;vec2 c=u-.5;s.rgb*=1.-dot(c,c)*.42;gl_FragColor=s;}' };
function quality(on) {
  hq = on; dpr = Math.min(devicePixelRatio || 1, on ? 2 : 1.25);
  if (on && !comp) { const rt = new T.WebGLRenderTarget(4, 4, { type: T.HalfFloatType, samples: 4 }); comp = new EffectComposer(ren, rt); comp.addPass(new RenderPass(scene, cam)); gtao = new GTAOPass(scene, cam, 4, 4); gtao.updateGtaoMaterial({ radius: 0.55, distanceExponent: 1.4, thickness: 1, scale: 1.25, samples: 16 }); gtao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 6, rings: 2, samples: 16 }); gtao.blendIntensity = 0.85; { const hide = gtao.overrideVisibility.bind(gtao), back = gtao.restoreVisibility.bind(gtao); let bg; gtao.overrideVisibility = () => { hide(); bg = scene.background; scene.background = null; scene.traverse((o) => { if (o.isSprite || o.material?.transparent) o.visible = false; }); }; gtao.restoreVisibility = () => { back(); scene.background = bg; }; } comp.addPass(gtao); bloom = new UnrealBloomPass(new T.Vector2(4, 4), 0.3, 0.55, 1.5); comp.addPass(bloom); comp.addPass(new OutputPass()); tilt = new ShaderPass(TILT); comp.addPass(tilt); }
  $('#hq').setAttribute('aria-pressed', on); size();
}
function size() { const w = innerWidth, h = innerHeight; ren.setPixelRatio(dpr); ren.setSize(w, h, false); cam.aspect = w / h; foot = $('footer').offsetHeight; cam.setViewOffset(w, h, 0, foot / 2, w, h); if (comp) { comp.setPixelRatio(dpr); comp.setSize(w, h); tilt.uniforms.r.value.set(0.0075 / cam.aspect, 0.0075); } }
addEventListener('resize', () => { size(); if (!sel) goTo(focus, 0.4); });

// ── 말풍선 자리: 겹치면 위로 비켜 놓는다
function place() {
  const w = innerWidth, h = innerHeight, small = w < 700, done = []; let shown = 0;
  const order = [...groups].sort((a, b) => (b.key === focus) - (a.key === focus) || a.c.y - b.c.y);
  for (const g of order) {
    if (!g.who || (focus === 'all' && !g.vis) || (focus !== 'all' && g.key !== focus) || (sel && g.who !== sel)) { g.el.style.opacity = 0; continue; }
    g.who.headPos(v); v.y += g.who.L.acc === 7 ? 1.02 : 0.86; v.project(cam); if (v.z > 1 || Math.abs(v.x) > 1.05 || Math.abs(v.y) > 1.1) { g.el.style.opacity = 0; continue; }
    const bw = g.el.offsetWidth, bh = g.el.offsetHeight, px = (v.x + 1) / 2 * w; let x = Math.max(8 + bw / 2, Math.min(w - 8 - bw / 2, px)), y = (1 - v.y) / 2 * h - 6;
    for (const o of done) if (Math.abs(x - o.x) < (bw + o.w) / 2 + 6 && y > o.y - o.h - 8 && y - bh < o.y + 8) y = o.y - o.h - 10;
    y = Math.max(bh + (small ? 112 : 12), y); if (done.some((o) => Math.abs(x - o.x) < (bw + o.w) / 2 && y > o.y - o.h && y - bh < o.y)) { g.el.style.opacity = 0; continue; } done.push({ x, y, w: bw, h: bh }); shown++; g.el.style.opacity = ''; g.el.style.setProperty('--tail', `${Math.max(16, Math.min(bw - 16, px - x + bw / 2))}px`); g.el.style.transform = `translate(${x - bw / 2}px,${y - bh}px)`;
  }
  all.forEach((p, i) => { const e = tags[i], on = !(sel && p !== sel) && (p === hover || p === sel || (focus !== 'all' && p.group === focus && !groups.some((g) => g.who === p))); e.classList.toggle('on', on); e.classList.toggle('me', p === hover || p === sel); if (!on) return; p.headPos(v); v.y += 0.84; v.project(cam); e.style.transform = `translate(-50%,-100%) translate(${(v.x + 1) / 2 * w}px,${(1 - v.y) / 2 * h}px)`; });
}
// ── 고르기·꾸미기
const ray = new T.Raycaster(), mp = new T.Vector2(); let hover = null, down = null;
const pick = (e) => { mp.set(e.clientX / innerWidth * 2 - 1, 1 - e.clientY / innerHeight * 2); ray.layers.enableAll(); ray.setFromCamera(mp, cam); return ray.intersectObjects(all.flatMap((p) => (p.gone ? [] : p.parts)), false)[0]?.object.userData.person || null; };
let mv = 0; ren.domElement.addEventListener('pointermove', (e) => { if (e.pointerType !== 'mouse' || e.buttons || performance.now() - mv < 70) return; mv = performance.now(); hover = pick(e); ren.domElement.style.cursor = hover ? 'pointer' : 'grab'; });
ren.domElement.addEventListener('pointerdown', (e) => { down = [e.clientX, e.clientY]; }); ren.domElement.addEventListener('pointerup', (e) => { if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 7) return; const p = pick(e); if (p) open(p); else if (sel) close(); });
const OPT = [['hair', '머리', HAIR], ['hc', '머리색', HAIRC], ['skin', '피부', SKIN], ['top', '옷', TOP], ['tc', '옷 색', TOPC], ['acc', '소품', ACC]];
// 눈사람이나 가로등이 앞을 막는 자리는 옆에서 본다
const SIDE = { s17: 0.65, s19: 1.2, s20: 0.55, s41: 0.15 };
// 주제를 누르면 본편에서 찾는다. 뒤로 오면 보던 사람이 다시 열리게 자리 번호를 주소에 남긴다.
function topicLink(s, p) {
  const q = search[s] ?? s; if (!q) return null;
  const a = document.createElement('a'); a.href = '/timeline?q=' + encodeURIComponent(q); a.textContent = s; a.style.cssText = 'color:inherit;text-decoration:none'; a.setAttribute('aria-label', `${s} 관련 글 찾기`); a.onclick = () => history.replaceState(null, '', '#' + p.id); return a;
}
function open(p) {
  if (sel && sel !== p) leave(sel); sel = p; p.setSolo(true); $('#note').hidden = true; document.querySelectorAll('nav button[data-v]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.v === p.group)); $('#find').hidden = true; p.joy = 2.2; pop(p, 1); lastTouch = clock; const el = $('#card'); el.hidden = false; named($('#card h2'), p); $('#card .where').textContent = TALK[p.group].label; $('#card ul').innerHTML = ''; let links = 0; p.info.topics.forEach((s) => { const li = document.createElement('li'), a = topicLink(s, p); if (a) { links++; li.append(a); } else li.textContent = s; $('#card ul').append(li); }); const tip = $('#card .tip'); if (tip) tip.hidden = !links;
  const o = $('#card .opts'); o.innerHTML = ''; for (const [k, name, list] of OPT) { const b = document.createElement('button'); b.type = 'button'; const show = () => { const x = list[p.L[k]]; b.innerHTML = `<small>${name}</small>` + (x[0] === '#' ? `<i style="background:${x}"></i>` : `<span>${x}</span>`); }; show(); b.onclick = () => { p.L[k] = (p.L[k] + 1) % list.length; p.dress(); p.changed = true; p.joy = 1.2; show(); saved[p.id] = { ...p.L }; try { localStorage.setItem('sarangbang-look', JSON.stringify(saved)); } catch { } }; o.append(b); }
  p.root.getWorldPosition(v);  const c = new T.Vector3(v.x, v.y + p.hip + 0.72, v.z), small = innerWidth < 700, az = SIDE[p.id] ?? T.MathUtils.clamp(((p.root.rotation.y + Math.PI) % (Math.PI * 2)) - Math.PI + 0.25, -0.2, 1.7), d = fitDist(1.35, small ? 1.75 : 1.25), a2 = orbit(new T.Vector3(), az, 1.26, 1); if (small) c.y -= 0.55; else c.add(new T.Vector3(a2.z, 0, -a2.x).normalize().multiplyScalar(0.55)); seen = d; start(c, az, 1.24, d, 1.2);
  let df = p.spot.yaw - az; df = Math.atan2(Math.sin(df), Math.cos(df)); p.turn = Math.abs(df) > 0.95 ? p.spot.yaw - df + Math.sign(df) * 0.55 : undefined;
}
// 고른 사람만 따로 그리다가, 놓아주면 다시 무리에 합친다
function leave(p) { p.turn = undefined; p.setSolo(false); if (p.changed) { p.changed = false; crowd.build(); } }
function close() { if (sel) leave(sel); sel = null; $('#card').hidden = true; goTo(focus, 1.1); }
$('#card .x').onclick = close; addEventListener('keydown', (e) => { if (e.key === 'Escape' && sel) close(); });
// 이름이나 기관으로 찾기
const found = [];
for (const k in TALK) { const h = document.createElement('h3'), d = document.createElement('div'); h.textContent = TALK[k].label; for (const p of all.filter((q) => q.group === k)) { const b = document.createElement('button'); b.type = 'button'; named(b, p); b.onclick = () => open(p); d.append(b); found.push({ b, h, d, words: bare(p.info.name + ' ' + p.info.org) }); } $('#find .list').append(h, d); }
function bare(s) { return s.normalize('NFC').toLowerCase().replace(/\s+/g, ''); }
const box = $('#find input'); function sift() {
  const q = bare(box.value); let n = 0; for (const f of found) { f.b.hidden = !f.words.includes(q); if (!f.b.hidden) n++; }
  for (const f of found) f.h.hidden = f.d.hidden = [...f.d.children].every((b) => b.hidden);
  $('#find h2').textContent = q ? `찾은 사람 ${n}명` : `함께하는 ${all.length}명`; $('#find .none').hidden = n > 0;
}
box.oninput = sift; box.onkeydown = (e) => { const hit = found.filter((f) => !f.b.hidden); if (e.key === 'Enter' && !e.isComposing && hit.length === 1) { box.blur(); hit[0].b.click(); } };
sift(); $('#who').onclick = () => { if (sel) close(); const f = $('#find'); f.hidden = !f.hidden; if (!f.hidden) { box.value = ''; sift(); f.scrollTop = 0; if (innerWidth >= 700) box.focus(); } }; $('#find .x').onclick = () => { $('#find').hidden = true; };
const nav = $('#views'); [['all', '전체 보기'], ...Object.entries(TALK).map(([k, g]) => [k, g.label])].forEach(([k, s]) => { const b = document.createElement('button'); b.type = 'button'; b.dataset.v = k; b.textContent = s; b.onclick = () => { if (sel) leave(sel); sel = null; $('#find').hidden = true; $('#card').hidden = true; lastTouch = clock; goTo(k); }; nav.append(b); });
$('#cheer').onclick = cheer; $('#hq').onclick = () => { auto = false; quality(!hq); }; 
// 브라우저는 손을 대기 전에 소리를 막으므로, 처음 누르거나 끌 때 음악을 시작한다. 끈 사람에게는 다시 틀지 않는다.
const music = (v) => { $('#snd').setAttribute('aria-pressed', setSound(v)); }, muted = () => { try { return localStorage.getItem('sarangbang-music') === 'off'; } catch { return false; } };
$('#snd').onclick = () => { music(!isOn()); try { localStorage.setItem('sarangbang-music', isOn() ? 'on' : 'off'); } catch { } };
const first = (e) => { if (e.target.closest?.('#snd')) return; for (const k of ['pointerup', 'keydown']) removeEventListener(k, first, true); if (!muted() && !isOn()) music(true); }; for (const k of ['pointerup', 'keydown']) addEventListener(k, first, true);


// ── 돌리기
let auto = true, ft = 0, fn = 0, frame = 0;
function step(dt) {
  clock += dt; talk(dt); if (sel) { sel.lookAt(cam.position); sel.tp = Math.max(-0.22, sel.tp); } all.forEach((p) => p.tick(clock, dt, groups.some((g) => g.who === p))); world.tick(clock, dt);
  for (let i = pops.length; i--;) { const p = pops[i]; p.t += dt; p.m.position.y += dt * 0.45; const s = Math.min(1, p.t * 6) * 0.62; p.m.scale.set(s, s / 2, 1); p.m.material.opacity = Math.min(1, (1.7 - p.t) * 2.5); if (p.t > 1.7) { p.m.removeFromParent(); p.m.material.dispose(); pops.splice(i, 1); } }
  if (conf.visible) { confT -= dt; cs.forEach((c, i) => { c.y -= c.s * dt; dm.position.set(c.x + Math.sin(clock * 2 + c.p) * 0.2, Math.max(0.04, c.y), c.z); dm.rotation.set(clock * 3 + c.p, clock * 2, c.p); dm.scale.setScalar(Math.min(1, confT)); dm.updateMatrix(); conf.setMatrixAt(i, dm.matrix); }); conf.instanceMatrix.needsUpdate = true; if (confT <= 0) conf.visible = false; }
  moveCam(dt);
}
const draw = () => { if (hq) comp.render(); else ren.render(scene, cam); place(); };
ren.shadowMap.autoUpdate = false;
let prev = 0; function loop(now) {
  requestAnimationFrame(loop); if (document.hidden) { prev = now; return; } const real = (now - prev) / 1000; if (!hq && real < 0.028) return; prev = now; const dt = Math.min(0.05, real || 0.016);
  step(dt); if (frame++ % (hq ? 1 : 3) === 0) ren.shadowMap.needsUpdate = true; draw();
  if (frame > 45) { ft += real; if (++fn >= 24) { const avg = ft / fn; ft = fn = 0; if (auto && hq && avg > 0.042) quality(false); else if (auto && !hq && avg > 0.06 && dpr > 0.85) { dpr = Math.max(0.85, dpr - 0.2); size(); } } }
}
const st = VIEWS.all; quality(still ? Q.get('still') !== 'low' : innerWidth > 700 && (navigator.hardwareConcurrency || 4) >= 8); { const d = fitDist(st[3], st[4]); ctl.target.copy(st[0]); cam.position.copy(orbit(st[0], still ? st[1] : st[1] - 0.45, still ? st[2] : st[2] - 0.2, still ? d : d * 1.35)); }
goTo('all', still ? 0.01 : 3.2); window.dioSpeed = (n) => { if (n) { auto = false; dpr = n; size(); } return { dpr, avg: ft / fn }; }; window.dioMusic = { state, renderSong };
if (still) { if (Q.has('dpr')) { dpr = +Q.get('dpr'); size(); } window.dio = { cam, ray, quick(sec) { for (let i = 0; i < sec * 20; i++) step(0.05); scene.updateMatrixWorld(); cam.updateMatrixWorld(); }, crowd, scene, gtao: () => gtao, bloom: () => bloom, goTo, cheer, P, open, groups, info: () => ren.info.render, seek(sec, fps = 20) { const n = Math.round(sec * fps); for (let i = 0; i < n; i++) step(1 / fps); ren.shadowMap.needsUpdate = true; draw(); return clock; } }; window.dio.seek(0.2); }
else requestAnimationFrame((t) => { prev = t; loop(t); });
document.body.classList.add('ready');
const back = P[location.hash.slice(1)]; if (back) { open(back); history.replaceState(null, '', location.pathname + location.search); }
}

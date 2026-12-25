// 캐릭터 — 머리·몸·양팔을 따로 움직이는 점토 인형.
import * as T from 'three';
import * as K from './kit.js';
const { Bag, M, cone, box, rng } = K;
// 사람이 많아 둥근 면을 덜 잘게 나눈다
const q = (n) => Math.max(6, Math.round(n * 0.68)), ball = (r, a = 20, b = 14) => K.ball(r, q(a), q(b)), cyl = (a, b, h, n = 20) => K.cyl(a, b, h, q(n)), lathe = (p, n = 28) => K.lathe(p, q(n));
const cap = (r, l, n = 12) => new T.CapsuleGeometry(r, l, 3, q(n)), ring = (r, t, a = Math.PI * 2, n = 26) => new T.TorusGeometry(r, t, 6, q(n), a);

export const HAIR = ['짧은 머리', '가르마', '단발', '곱슬', '올림머리', '삐죽', '바가지'];
export const HAIRC = ['#2b1d1a', '#4a2f22', '#6b4327', '#8a5a34', '#8d8784', '#c98f4e'];
export const SKIN = ['#ffd9bf', '#f7c7a3', '#e8ad83', '#c98a62'];
export const TOP = ['후드', '줄무늬 니트', '셔츠와 조끼', '앞치마'];
export const TOPC = ['#d9583f', '#3f7f86', '#e3a33b', '#6d8b4e', '#8a5f8f', '#38598c', '#e58a72'];
export const ACC = ['없음', '동그란 안경', '목도리', '비니', '헤드폰', '네모 안경', '귀마개', '산타 모자'];
const PANTS = ['#4b4a63', '#6a4c3a', '#3d5668', '#7a6a55'];
const S = 0.33;                                  // 목에서 머리 중심까지

function hair(b, L) {
  const c = HAIRC[L.hc], hat = L.acc === 3 || L.acc === 7, R = rng(L.hair * 31 + L.hc * 7 + 5);
  const shell = (th, tilt, r = 0.388) => b.add(new T.SphereGeometry(r, 36, 20, 0, Math.PI * 2, 0, th), c, 0, S, 0, { r: [-tilt, 0, 0], s: [1.06, 1, 1] });
  // 머리 겉면 한 점에 도톰한 머리칼 뭉치를 얹는다
  const tuft = (yaw, pit, s, roll = 0, r = 0.35) => {
    const x = Math.sin(yaw) * Math.cos(pit) * r * 1.06, y = Math.sin(pit) * r, z = Math.cos(yaw) * Math.cos(pit) * r;
    b.add(ball(1, 14, 10), c, x, S + y, z, { r: [-pit, yaw, roll], s });
  };
  if (L.hair !== 3) shell(1.6, 0.5);
  if (hat) { [-0.55, -0.2, 0.18, 0.52].forEach((a, i) => tuft(a, 0.5, [0.1, 0.055, 0.05], i % 2 ? 0.4 : -0.2)); if (L.hair === 2) [-1, 1].forEach((s) => tuft(s * 1.62, -0.25, [0.12, 0.23, 0.09])); return; }
  if (L.hair === 0) [-0.75, -0.42, -0.1, 0.24, 0.58].forEach((a, i) => tuft(a, 0.62 - Math.abs(a) * 0.12, [0.12, 0.085, 0.06], 0.5 - i * 0.06));
  if (L.hair === 1) { tuft(-0.36, 0.66, [0.24, 0.1, 0.075], 0.38); tuft(0.5, 0.64, [0.15, 0.095, 0.07], -0.55); tuft(-0.95, 0.36, [0.1, 0.1, 0.06], 0.6); tuft(0.95, 0.38, [0.09, 0.1, 0.06], -0.5); tuft(0.1, 1.05, [0.2, 0.12, 0.08], 0.2); }
  if (L.hair === 2) { [-1, 1].forEach((s) => { tuft(s * 1.62, -0.2, [0.14, 0.27, 0.1]); tuft(s * 2.35, -0.3, [0.18, 0.24, 0.1]); }); tuft(Math.PI, -0.35, [0.22, 0.22, 0.1]); [-0.6, -0.2, 0.2, 0.6].forEach((a) => tuft(a, 0.56, [0.13, 0.09, 0.055])); }
  if (L.hair === 3) for (let i = 0; i < 74; i++) { const y = 1 - (i / 73) * 1.45, a = i * 2.39996, q = Math.sqrt(Math.max(0, 1 - y * y)), z = Math.cos(a) * q; if (z > 0.3 && y < 0.55) continue; const s = 0.085 + R() * 0.035; b.add(ball(s, 10, 8), c, Math.sin(a) * q * 0.385, S + y * 0.365, z * 0.36); }
  if (L.hair === 4) { [-0.6, -0.2, 0.25, 0.65].forEach((a, i) => tuft(a, 0.62, [0.15, 0.08, 0.055], i < 2 ? 0.35 : -0.35)); b.add(ball(0.15, 18, 14), c, 0, S + 0.45, -0.12); b.add(ring(0.1, 0.03), '#e3a33b', 0, S + 0.35, -0.09, { r: [1.3, 0, 0] }); }
  if (L.hair === 5) for (let i = 0; i < 26; i++) { const y = 0.98 - (i / 25) * 0.72, a = i * 2.39996, q = Math.sqrt(1 - y * y), v = new T.Vector3(Math.sin(a) * q, y, Math.cos(a) * q); if (v.z > 0.72 && y < 0.6) continue; const e = new T.Euler().setFromQuaternion(new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 1, 0), v.clone().add(new T.Vector3(0.18, 0.3, 0.12)).normalize()), 'YXZ'); b.add(cone(0.085, 0.24, 9), c, v.x * 0.41, S + v.y * 0.4, v.z * 0.39, { r: [e.x, e.y, e.z] }); }
  if (L.hair === 6) for (let i = -4; i <= 4; i++) tuft(i * 0.2, 0.5, [0.062, 0.115, 0.045], 0, 0.362);
}
function acc(b, L) {
  const c2 = TOPC[(L.tc + 3) % TOPC.length], a = L.acc;
  if (a === 1 || a === 5) { [-1, 1].forEach((s) => a === 1 ? b.add(ring(0.095, 0.013), '#3a2a26', s * 0.138, S - 0.01, 0.358, { r: [0, s * 0.28, 0] })
    : [[0, 0.07, 0.19, 0.018], [0, -0.07, 0.19, 0.018], [-0.09, 0, 0.018, 0.15], [0.09, 0, 0.018, 0.15]].forEach((q) => b.add(box(q[2], q[3], 0.02, 0.008), '#33405c', s * 0.138 + q[0], S - 0.01 + q[1], 0.368)));
    b.add(cyl(0.01, 0.01, 0.07, 6), '#3a2a26', 0, S + 0.01, 0.385, { r: [0, 0, 1.57] }); [-1, 1].forEach((s) => b.add(cyl(0.009, 0.009, 0.36, 6), '#3a2a26', s * 0.312, S, 0.165, { r: [1.57, -s * 0.42, 0] })); }
  if (a === 3) { b.add(new T.SphereGeometry(0.415, 32, 16, 0, 6.29, 0, 1.45), c2, 0, S + 0.02, -0.01, { r: [-0.3, 0, 0], s: [1.05, 1.06, 1] }); b.add(ring(0.392, 0.055), new T.Color(c2).offsetHSL(0, 0, 0.12), 0, S + 0.075, 0.0, { r: [1.27, 0, 0], s: [1.05, 1, 1.2] }); b.add(ball(0.095), '#fff3e0', 0, S + 0.47, -0.13); }
  if (a === 7) { b.add(new T.SphereGeometry(0.41, 32, 14, 0, 6.29, 0, 1.4), '#cf3a34', 0, S + 0.03, -0.01, { r: [-0.3, 0, 0], s: [1.05, 1.05, 1] }); b.add(cone(0.35, 0.56), '#cf3a34', 0.07, S + 0.5, -0.12, { r: [-0.3, 0, -0.32] }); b.add(ball(0.09), '#fff6ea', 0.17, S + 0.78, -0.21); b.add(ring(0.395, 0.066), '#fff6ea', 0, S + 0.08, 0, { r: [1.27, 0, 0], s: [1.05, 1, 1.2] }); }
  if (a === 4) { b.add(ring(0.42, 0.03, Math.PI), '#3a3f55', 0, S + 0.03, 0, {}); [-1, 1].forEach((s) => { b.add(cyl(0.12, 0.12, 0.09), c2, s * 0.41, S - 0.02, 0, { r: [0, 0, 1.57] }); b.add(cyl(0.085, 0.085, 0.1), '#fff0dc', s * 0.425, S - 0.02, 0, { r: [0, 0, 1.57] }); }); }
  if (a === 6) { b.add(ring(0.415, 0.022, Math.PI), '#e9d8c4', 0, S + 0.03, 0); [-1, 1].forEach((s) => b.add(ball(0.125), '#f4a9a0', s * 0.41, S - 0.03, 0, { s: [0.6, 1, 1] })); }
}

export class Person {
  constructor(id, info, spot) {
    Object.assign(this, { id, info, spot, L: { ...info.look } });
    this.root = new T.Group(); this.root.position.set(spot.x, spot.y || 0, spot.z); this.root.rotation.y = spot.yaw; this.root.scale.setScalar(1.17);
    this.body = new T.Group(); this.torso = new T.Group(); this.head = new T.Group(); this.arms = [new T.Group(), new T.Group()];
    this.hip = spot.pose === 'stand' ? 0.3 : spot.pose === 'floor' ? 0.09 : 0.02;
    this.torso.position.y = this.hip; this.head.position.y = 0.5;
    this.arms.forEach((a, i) => a.position.set(i ? 0.2 : -0.2, 0.41, 0));
    this.root.add(this.body); this.body.add(this.torso); this.torso.add(this.head, ...this.arms);
    this.seed = rng(id.split('').reduce((a, c) => a * 31 + c.charCodeAt(0), 7));
    this.ph = this.seed() * 9; this.yaw = this.pit = this.talk = this.joy = this.hop = 0; this.blink = 1 + this.seed() * 4; this.gest = 0; this.cheer = 0;
    this.dress();
  }
  dress() {
    const L = this.L, sk = SKIN[L.skin], tc = TOPC[L.tc], c2 = TOPC[(L.tc + 3) % TOPC.length], cream = '#fff0dc', pant = PANTS[(L.tc + L.hc) % 4];
    this.parts?.forEach((m) => { m.geometry.dispose(); m.removeFromParent(); }); this.parts = [];
    const put = (b, to, mat = M.clay) => { const m = b.mesh(mat); m.userData.person = this; m.layers.set(this.solo ? 0 : 1); to.add(m); this.parts.push(m); return m; };
    // 다리
    let b = new Bag(); const shoe = L.tc % 2 ? '#5a3a2c' : '#fff0dc';
    for (const s of [-1, 1]) {
      if (this.spot.pose === 'stand') { b.add(cap(0.095, 0.16), pant, s * 0.12, 0.2, 0); b.add(ball(0.11), shoe, s * 0.125, 0.07, 0.05, { s: [0.95, 0.66, 1.4] }); }
      else if (this.spot.pose === 'floor') { b.add(cap(0.1, 0.24), pant, s * 0.2, 0.1, 0.17, { r: [1.5, s * 0.75, 0] }); b.add(cap(0.09, 0.2), pant, s * 0.12, 0.09, 0.33, { r: [1.5, -s * 1.15, 0] }); b.add(ball(0.1), shoe, -s * 0.05, 0.09, 0.4, { s: [1.2, 0.7, 0.9] }); }
      else { b.add(cap(0.1, 0.2), pant, s * 0.13, 0.07, 0.16, { r: [1.5, s * 0.08, 0] }); b.add(cap(0.085, 0.16), pant, s * 0.145, -0.08, 0.31); b.add(ball(0.105), shoe, s * 0.145, -0.24, 0.36, { s: [0.95, 0.66, 1.4] }); }
    }
    put(b, this.body);
    // 몸통
    b = new Bag();
    b.add(lathe([[0, -0.03], [0.17, -0.03], [0.245, 0.03], [0.262, 0.13], [0.24, 0.28], [0.2, 0.4], [0.14, 0.49], [0.07, 0.52], [0, 0.52]], 32), L.top === 2 ? cream : tc, 0, 0, 0, { s: [1, 1, 0.86] });
    if (L.top === 0) { b.add(ring(0.165, 0.062), new T.Color(tc).multiplyScalar(0.86), 0, 0.46, -0.03, { r: [1.35, 0, 0], s: [1.08, 1, 1] }); [-1, 1].forEach((s) => { b.add(cap(0.011, 0.1, 6), cream, s * 0.06, 0.34, 0.185, { r: [-0.25, 0, 0] }); }); b.add(box(0.24, 0.12, 0.05, 0.025), new T.Color(tc).multiplyScalar(0.86), 0, 0.13, 0.205); }
    if (L.top === 1) { [[0.1, 0.264], [0.2, 0.254], [0.3, 0.234]].forEach(([y, r], i) => b.add(cyl(r + 0.004, r + 0.007, 0.045, 32), i === 1 ? cream : c2, 0, y, 0, { s: [1, 1, 0.87] })); b.add(ring(0.13, 0.045), cream, 0, 0.48, 0, { r: [1.57, 0, 0] }); }
    if (L.top === 2) { b.add(new T.LatheGeometry([[0.25, 0], [0.272, 0.1], [0.252, 0.27], [0.215, 0.395], [0.165, 0.45]].map((p) => new T.Vector2(...p)), 32, 0.32, Math.PI * 2 - 0.64), tc, 0, 0, 0, { s: [1, 1, 0.88] }); b.add(ring(0.262, 0.018, Math.PI * 2 - 0.6), tc, 0, 0.02, 0, { r: [1.57, 0, 0.3 + 1.57], s: [1, 0.88, 1] }); [-1, 1].forEach((s) => b.add(box(0.12, 0.05, 0.03, 0.012), '#ffffff', s * 0.065, 0.47, 0.125, { r: [0.5, 0, s * -0.5] })); [0.12, 0.22, 0.32].forEach((y) => b.add(ball(0.014, 8, 6), '#a5673f', 0, y, 0.228 - (y - 0.12) * 0.13)); }
    if (L.top === 3) { b.add(new T.LatheGeometry([[0.262, -0.02], [0.276, 0.1], [0.256, 0.27], [0.23, 0.33]].map((p) => new T.Vector2(...p)), 24, -1.05, 2.1), '#fff0dc', 0, 0, 0, { s: [1, 1, 0.88] }); b.add(box(0.15, 0.09, 0.03, 0.02), '#e58a72', 0, 0.12, 0.228); b.add(ring(0.15, 0.018), '#fff0dc', 0, 0.45, 0.02, { r: [1.2, 0, 0] }); }
    if (L.acc === 2) { b.add(ring(0.165, 0.07), c2, 0, 0.5, 0, { r: [1.57, 0, 0] }); b.add(box(0.13, 0.27, 0.055, 0.025), c2, 0.1, 0.36, 0.2, { r: [-0.2, 0.2, 0.08] }); b.add(box(0.135, 0.04, 0.06, 0.015), cream, 0.105, 0.27, 0.225, { r: [-0.2, 0.2, 0.08] }); }
    put(b, this.torso);
    // 팔
    this.arms.forEach((a, i) => { const q = new Bag(), sc = L.top === 2 ? cream : tc; q.add(ball(0.088), sc, 0, 0, 0); q.add(cap(0.076, 0.2), sc, 0, -0.14, 0); q.add(ring(0.066, 0.022), L.top === 1 ? c2 : new T.Color(sc).multiplyScalar(0.85), 0, -0.27, 0, { r: [1.57, 0, 0] }); q.add(ball(0.078), sk, 0, -0.335, 0); q.add(ball(0.032, 10, 8), sk, i ? -0.055 : 0.055, -0.315, 0.035); put(q, a); });
    // 머리
    b = new Bag(); b.add(ball(0.36, 40, 28), sk, 0, S, 0, { s: [1.06, 0.98, 0.98] }); b.add(cyl(0.1, 0.12, 0.12, 16), sk, 0, 0, 0);
    [-1, 1].forEach((s) => { b.add(ball(0.075, 16, 12), sk, s * 0.378, S - 0.03, -0.01, { s: [0.55, 1, 0.8] }); b.add(ball(0.06, 16, 10), '#f58f7c', s * 0.232, S - 0.105, 0.262, { r: [0.25, s * 0.72, 0], s: [1.05, 0.66, 0.28] }); b.add(cap(0.0135, 0.06, 8), HAIRC[L.hc === 4 ? 1 : L.hc], s * 0.138, S + 0.112, 0.322, { r: [-0.25, s * 0.35, 1.57 - s * 0.1] }); });
    b.add(ball(0.027, 12, 10), new T.Color(sk).multiplyScalar(0.9), 0, S - 0.055, 0.352); hair(b, L); acc(b, L); put(b, this.head);
    // 눈과 입 — 표정이 바뀐다
    b = new Bag(); [-1, 1].forEach((s) => { b.add(ball(0.04, 16, 12), '#2a1a18', s * 0.138, 0, 0.329, { s: [0.92, 1.32, 0.5], r: [0, s * 0.35, 0] }); b.add(ball(0.013, 8, 6), '#ffffff', s * 0.138 + 0.012, 0.02, 0.35); });
    this.eyes = put(b, this.head, M.gloss); this.eyes.position.y = S - 0.01; this.eyes.castShadow = false;
    b = new Bag(); [-1, 1].forEach((s) => b.add(ring(0.045, 0.0125, Math.PI, 14), '#2a1a18', s * 0.138, S - 0.03, 0.34, { r: [0, s * 0.35, 0] }));
    this.happy = put(b, this.head, M.gloss); this.happy.castShadow = false;
    b = new Bag().add(ring(0.052, 0.011, Math.PI * 0.86, 14), '#7a2f28', 0, S - 0.105, 0.343, { r: [0.12, 0, Math.PI + 0.22] }); this.smile = put(b, this.head); this.smile.castShadow = false;
    b = new Bag().add(ball(0.056, 18, 12), '#7a2228', 0, 0, 0, { s: [1.1, 0.95, 0.34] }).add(ball(0.034, 12, 8), '#f07f78', 0, -0.024, 0.01, { s: [1.1, 0.6, 0.4] }); this.mouth = put(b, this.head); this.mouth.position.set(0, S - 0.135, 0.328); this.mouth.castShadow = false;
    // 손에 든 컵
    if (this.spot.mug || this.mugOn) { b = new Bag(); b.add(cyl(0.062, 0.055, 0.12, 20), c2, 0, 0, 0); b.add(cyl(0.052, 0.052, 0.01, 20), '#6b3a22', 0, 0.058, 0); b.add(ring(0.035, 0.011), c2, 0.075, 0, 0); b.add(ball(0.02, 8, 6), '#fff6ea', 0.015, 0.068, 0.01); this.mug = put(b, this.arms[1], M.gloss); this.mug.position.set(-0.02, -0.38, 0.08); }
  }
  lookAt(p) { const v = this.root.worldToLocal(p.clone()); this.ty = T.MathUtils.clamp(Math.atan2(v.x, v.z), -1.05, 1.05); this.tp = T.MathUtils.clamp(-(v.y - 0.95 - this.hip) * 0.35 / Math.max(0.6, Math.hypot(v.x, v.z)), -0.3, 0.35); }
  setSolo(v) { this.solo = v; this.parts.forEach((m) => m.layers.set(v ? 0 : 1)); }
  headPos(v) { return this.head.getWorldPosition(v); }
  tick(t, dt, speaking) {
    const k = 1 - Math.exp(-dt * 6), p = this.ph, sp = this.spot, m = T.MathUtils;
    this.talk += ((speaking ? 1 : 0) - this.talk) * k; this.joy = Math.max(0, this.joy - dt); this.cheer = Math.max(0, this.cheer - dt);
    const happy = this.joy > 0 || this.cheer > 0, ch = Math.min(1, this.cheer * 2);
    const ry = this.turn ?? sp.yaw; this.root.rotation.y += (ry - this.root.rotation.y) * k * 0.6;
    this.yaw += ((this.ty || 0) - this.yaw) * k * 0.7; this.pit += ((this.tp || 0) - this.pit) * k * 0.7;
    const nod = Math.sin(t * 5.2 + p) * 0.055 * (this.talk + (happy ? 0.9 : 0)) + Math.max(0, Math.sin(t * 0.9 + p * 3) - 0.86) * Math.sin(t * 9) * 0.8;
    this.head.rotation.set(this.pit + nod, this.yaw * 0.78, Math.sin(t * 0.8 + p) * 0.05 + Math.sin(t * 2.6 + p) * 0.05 * this.talk);
    this.torso.rotation.set((sp.lean || 0) + 0.02 * Math.sin(t * 1.3 + p), this.yaw * 0.24, Math.sin(t * 1.1 + p) * 0.018 + Math.sin(t * 3.1 + p) * 0.03 * this.talk + (sp.sway ? Math.sin(t * 1.745) * 0.09 : 0));
    const br = 1 + Math.sin(t * 1.9 + p) * 0.011; this.torso.scale.set(1, br, 1);
    const hop = happy ? Math.abs(Math.sin(t * (this.cheer > 0 ? 7.5 : 9) + p)) * (this.cheer > 0 ? 0.17 : 0.035) : 0; this.hop += (hop - this.hop) * Math.min(1, dt * 22); this.body.position.y = this.hop;
    // 팔 — 자세별 쉬는 각도에서, 말할 때 손짓을 더한다
    const base = sp.arms === 'type' ? [-1.12, -1.12] : sp.arms === 'mug' ? [-0.75, -1.3] : sp.arms === 'point' ? [-0.25, -1.75] : sp.arms === 'throw' ? [-0.5, -2.5 + Math.sin(t * 2.6 + p) * 0.6] : sp.arms === 'sing' ? [-0.95 + Math.sin(t * 1.7 + p) * 0.2, -0.95 - Math.sin(t * 1.7 + p) * 0.2] : sp.pose === 'stand' ? [-0.12, -0.12] : [-0.72, -0.72];
    const out = sp.arms === 'type' ? 0.02 : sp.arms === 'point' ? 0.35 : sp.pose === 'stand' ? 0.24 : 0.08;
    this.arms.forEach((a, i) => {
      const sd = i ? 1 : -1, g = this.talk * (i === (this.gest & 1) || this.gest > 1 ? 1 : 0.25), type = sp.arms === 'type' && !speaking ? Math.sin(t * 11 + i * 2.2 + p) * 0.05 * (Math.sin(t * 0.7 + p) > -0.2 ? 1 : 0) : 0;
      let x = base[i] + type - g * (0.62 + Math.sin(t * 4.3 + p + i) * 0.34), z = sd * (out + g * (0.28 + Math.sin(t * 3.4 + p) * 0.16));
      if (sp.mug && i === 1 && !speaking) x -= m.smoothstep(Math.sin(t * 0.45 + p), 0.8, 0.97) * 0.62;
      x = m.lerp(x, -2.75 + Math.sin(t * 9 + p) * 0.18, ch); z = m.lerp(z, sd * (0.82 + Math.sin(t * 9 + p) * 0.12), ch); a.scale.y = 1 + 0.34 * ch;
      a.rotation.x += (x - a.rotation.x) * k; a.rotation.z += (z - a.rotation.z) * k; if (a.rotation.x < -Math.PI) a.rotation.x = -Math.PI;
    });
    this.blink -= dt; const closed = this.blink < 0.11; if (this.blink < 0) this.blink = 1.8 + this.seed() * 3.6;
    this.happy.visible = happy; this.eyes.visible = !happy; this.eyes.scale.y = closed ? 0.12 : 1;
    const open = this.talk * (0.35 + 0.65 * Math.abs(Math.sin(t * 9.5 + p) * Math.sin(t * 5.3 + p * 2))) + (this.cheer > 0 ? 0.9 : this.joy > 0 ? 0.6 : 0) + (sp.sing ? 0.35 + 0.35 * Math.sin(t * 3.49 + p * 0.3) : 0);
    this.mouth.visible = open > 0.16; this.smile.visible = !this.mouth.visible; this.mouth.scale.set(0.8 + open * 0.3, Math.min(1.25, 0.3 + open), 1);
  }
}

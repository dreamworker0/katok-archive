// 도형 모으기 — 여러 도형을 색만 칠해 한 덩어리로 합친다(그리기 호출을 줄인다).
import * as T from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

const _c = new T.Color();
export class Bag {
  constructor() { this.list = []; }
  // o: r=[회전], s=[크기], ao=바닥 그늘 높이, k=밝기
  add(geo, color, x = 0, y = 0, z = 0, o = {}) {
    let g = geo.clone();
    if (!g.index) { const n = g.attributes.position.count; g.setIndex([...Array(n).keys()]); }
    for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
    const r = o.r || [0, 0, 0], s = o.s === undefined ? [1, 1, 1] : (Array.isArray(o.s) ? o.s : [o.s, o.s, o.s]);
    g.applyMatrix4(new T.Matrix4().compose(new T.Vector3(x, y, z),
      new T.Quaternion().setFromEuler(new T.Euler(r[0], r[1], r[2], 'YXZ')), new T.Vector3(...s)));
    const n = g.attributes.position.count, a = new Float32Array(n * 3), p = g.attributes.position;
    _c.set(color).multiplyScalar(o.k || 1);
    for (let i = 0; i < n; i++) {
      let f = 1;
      if (o.ao) { const t = Math.min(1, Math.max(0, p.getY(i) / o.ao)); f = 0.55 + 0.45 * t * (2 - t); }
      a[i * 3] = _c.r * f; a[i * 3 + 1] = _c.g * f; a[i * 3 + 2] = _c.b * f;
    }
    g.setAttribute('color', new T.BufferAttribute(a, 3));
    this.list.push(g);
    return this;
  }
  mesh(mat, cast = true, receive = true) {
    if (!this.list.length) return new T.Group();
    const g = mergeGeometries(this.list, false); this.list.forEach((x) => x.dispose()); this.list = [];
    const m = new T.Mesh(g, mat); m.castShadow = cast; m.receiveShadow = receive; return m;
  }
}
export const box = (w, h, d, r = 0.05, s = 3) => new RoundedBoxGeometry(w, h, d, s, Math.min(r, w / 2.01, h / 2.01, d / 2.01));
export const ball = (r, a = 24, b = 16) => new T.SphereGeometry(r, a, b);
export const cyl = (a, b, h, n = 28) => new T.CylinderGeometry(a, b, h, n);
export const cap = (r, l, n = 14) => new T.CapsuleGeometry(r, l, 6, n);
export const ring = (r, t, a = Math.PI * 2, n = 32) => new T.TorusGeometry(r, t, 10, n, a);
export const lathe = (pts, n = 28) => new T.LatheGeometry(pts.map((p) => new T.Vector2(p[0], p[1])), n);
export const cone = (r, h, n = 24) => new T.ConeGeometry(r, h, n);

export const M = {
  clay: new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.82, envMapIntensity: 0.55 }),
  gloss: new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.28, envMapIntensity: 0.9 }),
  metal: new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.32, metalness: 0.75, envMapIntensity: 1.2 }),
  glow: new T.MeshBasicMaterial({ vertexColors: true }),
};
export function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
export function canvasTex(w, h, draw, repeat) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
  const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 8;
  if (repeat) { t.wrapS = t.wrapT = T.RepeatWrapping; t.repeat.set(...repeat); }
  return t;
}

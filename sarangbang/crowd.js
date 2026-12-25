// 많은 사람을 두 번의 그리기로 — 모든 사람의 모든 부위를 한 덩어리로 묶고, 부위마다 뼈 하나를 준다.
import * as T from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { M } from './kit.js';
export class Crowd {
  constructor(scene, people) { this.scene = scene; this.people = people; this.build(); }
  build() {
    this.meshes?.forEach((m) => { m.removeFromParent(); m.geometry.dispose(); }); this.skel?.dispose();
    const parts = this.people.flatMap((p) => p.parts), I = new T.Matrix4(), by = new Map();
    parts.forEach((m, i) => { const g = m.geometry.clone(), n = g.attributes.position.count, si = new Uint16Array(n * 4), sw = new Uint8Array(n * 4); for (let k = 0; k < n; k++) { si[k * 4] = i; sw[k * 4] = 255; } g.setAttribute('skinIndex', new T.BufferAttribute(si, 4)); g.setAttribute('skinWeight', new T.BufferAttribute(sw, 4, true)); if (!by.has(m.material)) by.set(m.material, []); by.get(m.material).push(g); });
    const sk = this.skel = new T.Skeleton(parts, parts.map(() => I));
    sk.update = () => { const a = sk.boneMatrices; parts.forEach((m, i) => { if (m.visible && !m.userData.person.solo && !m.userData.person.gone) m.matrixWorld.toArray(a, i * 16); else a.fill(0, i * 16, i * 16 + 16); }); if (sk.boneTexture) sk.boneTexture.needsUpdate = true; };
    this.meshes = [...by].map(([mat, list]) => { const m = new T.SkinnedMesh(mergeGeometries(list), mat); list.forEach((g) => g.dispose()); m.bind(sk, I); m.frustumCulled = false; m.boundingSphere = new T.Sphere(new T.Vector3(3.5, 0, 3), 22); m.castShadow = mat === M.clay; m.receiveShadow = true; this.scene.add(m); return m; });
  }
  get tris() { return this.meshes.reduce((a, m) => a + m.geometry.index.count / 3, 0); }
}

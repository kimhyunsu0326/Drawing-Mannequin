import * as THREE from 'three';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { PALETTE, uid, deepCopy } from './util.js';

export const PROP_KINDS = [
  ['tetra', '사면체'], ['cube', '육면체'], ['octa', '팔면체'], ['dodeca', '십이면체'],
  ['icosa', '이십면체'], ['sphere', '구'], ['frustum', '원뿔대'],
];
export const PROP_LABEL = Object.fromEntries([...PROP_KINDS, ['group', '합친 소품']]);

function polyFromGeometry(geo) {
  for (const k of Object.keys(geo.attributes)) if (k !== 'position') geo.deleteAttribute(k);
  const m = mergeVertices(geo, 1e-4);
  const p = m.attributes.position;
  const verts = [];
  for (let i = 0; i < p.count; i++) verts.push([p.getX(i), p.getY(i), p.getZ(i)].map((v) => Math.round(v * 1e5) / 1e5));
  const idx = m.index.array;
  const tris = [];
  for (let i = 0; i < idx.length; i += 3) tris.push([idx[i], idx[i + 1], idx[i + 2]]);
  return { verts, tris };
}

export function newPropData(kind) {
  const s = 0.4;
  const base = { id: uid('prop'), kind, color: 7, pos: [0, 0, 0], quat: [0, 0, 0, 1], scale: 1 };
  let geo;
  switch (kind) {
    case 'tetra': geo = new THREE.TetrahedronGeometry(s * 0.6); break;
    case 'cube': geo = new THREE.BoxGeometry(s, s, s); break;
    case 'octa': geo = new THREE.OctahedronGeometry(s * 0.6); break;
    case 'dodeca': geo = new THREE.DodecahedronGeometry(s * 0.6); break;
    case 'icosa': geo = new THREE.IcosahedronGeometry(s * 0.6); break;
    case 'sphere': return { ...base, diameter: s };
    case 'frustum': return { ...base, top: s * 0.5, bottom: s, length: s * 1.2 };
  }
  return { ...base, ...polyFromGeometry(geo) };
}

export function isPoly(kind) { return ['tetra', 'cube', 'octa', 'dodeca', 'icosa'].includes(kind); }

export class Prop {
  constructor(data) {
    this.data = deepCopy(data);
    if (!this.data.id) this.data.id = uid('prop');
    this.group = new THREE.Group();
    this.group.userData.prop = this;
    this.children = [];
    this.materials = [];
    this.build();
    this.applyTransform();
  }

  get id() { return this.data.id; }
  get kind() { return this.data.kind; }

  applyTransform() {
    const d = this.data;
    this.group.position.fromArray(d.pos);
    this.group.quaternion.fromArray(d.quat);
    this.group.scale.setScalar(d.scale || 1);
  }

  syncTransform() {
    const d = this.data;
    d.pos = this.group.position.toArray().map((v) => Math.round(v * 1e5) / 1e5);
    d.quat = this.group.quaternion.toArray().map((v) => Math.round(v * 1e6) / 1e6);
    d.scale = Math.round(this.group.scale.x * 1e5) / 1e5;
    for (const c of this.children) c.syncTransform();
  }

  build() {
    for (const c of [...this.group.children]) {
      this.group.remove(c);
      if (c.isMesh) c.geometry.dispose();
    }
    for (const m of this.materials) m.dispose();
    this.materials = [];
    this.children = [];
    const d = this.data;
    if (d.kind === 'group') {
      for (const cd of d.children) {
        const c = new Prop(cd);
        c.parentProp = this;
        this.children.push(c);
        this.group.add(c.group);
      }
      return;
    }
    const mat = new THREE.MeshStandardMaterial({ color: PALETTE[d.color].hex, roughness: 0.6, metalness: 0, flatShading: isPoly(d.kind), side: THREE.DoubleSide });
    this.materials.push(mat);
    let geo;
    if (d.kind === 'sphere') geo = new THREE.SphereGeometry(d.diameter / 2, 48, 32);
    else if (d.kind === 'frustum') geo = new THREE.CylinderGeometry(d.top / 2, d.bottom / 2, d.length, 48, 1);
    else {
      const pos = [];
      for (const t of d.tris) for (const i of t) pos.push(...d.verts[i]);
      geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      geo.computeVertexNormals();
    }
    const mesh = new THREE.Mesh(geo, mat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.userData.prop = this;
    this.mesh = mesh;
    this.group.add(mesh);
  }

  topProp() { let p = this; while (p.parentProp) p = p.parentProp; return p; }

  meshes() {
    if (this.data.kind === 'group') return this.children.flatMap((c) => c.meshes());
    return this.mesh ? [this.mesh] : [];
  }

  setColor(i) {
    if (this.data.kind === 'group') {
      for (const c of this.children) c.setColor(i);
      this.data.children = this.children.map((c) => c.data);
    } else {
      this.data.color = i;
      for (const m of this.materials) m.color.set(PALETTE[i].hex);
    }
  }

  serialize() {
    this.syncTransform();
    const d = deepCopy(this.data);
    if (d.kind === 'group') d.children = this.children.map((c) => c.serialize());
    return d;
  }

  /** 모양 편집 손잡이 목록 (로컬 좌표) */
  handles() {
    const d = this.data;
    const H = [];
    if (isPoly(d.kind)) {
      d.verts.forEach((v, i) => H.push({ type: 'plane', local: new THREE.Vector3(...v), index: i }));
    } else if (d.kind === 'sphere') {
      H.push({ type: 'axis', local: new THREE.Vector3(d.diameter / 2, 0, 0), origin: new THREE.Vector3(), dir: new THREE.Vector3(1, 0, 0), role: 'radius' });
    } else if (d.kind === 'frustum') {
      const L = d.length / 2;
      H.push({ type: 'axis', local: new THREE.Vector3(0, L, 0), origin: new THREE.Vector3(), dir: new THREE.Vector3(0, 1, 0), role: 'topCenter' });
      H.push({ type: 'axis', local: new THREE.Vector3(0, -L, 0), origin: new THREE.Vector3(), dir: new THREE.Vector3(0, 1, 0), role: 'bottomCenter' });
      H.push({ type: 'axis', local: new THREE.Vector3(d.top / 2, L, 0), origin: new THREE.Vector3(0, L, 0), dir: new THREE.Vector3(1, 0, 0), role: 'topRim' });
      H.push({ type: 'axis', local: new THREE.Vector3(d.bottom / 2, -L, 0), origin: new THREE.Vector3(0, -L, 0), dir: new THREE.Vector3(1, 0, 0), role: 'bottomRim' });
    }
    return H;
  }

  /** 손잡이를 로컬 좌표 p로 옮겼을 때 */
  dragHandle(h, p) {
    const d = this.data;
    const MIN = 0.02;
    if (h.type === 'plane') {
      d.verts[h.index] = [p.x, p.y, p.z].map((v) => Math.round(v * 1e5) / 1e5);
    } else if (h.role === 'radius') {
      d.diameter = Math.max(MIN, Math.abs(p.x) * 2);
    } else if (h.role === 'topRim') {
      d.top = Math.max(0, Math.abs(p.x) * 2);
    } else if (h.role === 'bottomRim') {
      d.bottom = Math.max(0, Math.abs(p.x) * 2);
    } else if (h.role === 'topCenter' || h.role === 'bottomCenter') {
      const L = d.length / 2;
      let top = L, bot = -L;
      if (h.role === 'topCenter') top = Math.max(bot + MIN, p.y);
      else bot = Math.min(top - MIN, p.y);
      const newLen = top - bot;
      const mid = (top + bot) / 2;
      // 반대쪽 원은 제자리에 두고 중심을 옮긴다
      const shift = new THREE.Vector3(0, mid, 0).multiplyScalar(this.group.scale.x).applyQuaternion(this.group.quaternion);
      this.group.position.add(shift);
      d.length = newLen;
    }
    this.build();
    this.syncTransform();
  }

  dispose() {
    for (const m of this.meshes()) m.geometry.dispose();
    for (const m of this.materials) m.dispose();
    for (const c of this.children) c.dispose();
  }
}

/** 여러 소품을 하나로 합친다 */
export function mergeProps(props) {
  const center = new THREE.Vector3();
  for (const p of props) center.add(p.group.getWorldPosition(new THREE.Vector3()));
  center.divideScalar(props.length);
  const children = props.map((p) => {
    p.syncTransform();
    const d = p.serialize();
    d.pos = new THREE.Vector3().fromArray(d.pos).sub(center).toArray();
    return d;
  });
  return { id: uid('prop'), kind: 'group', color: 7, pos: center.toArray(), quat: [0, 0, 0, 1], scale: 1, children };
}

/** 합친 소품을 다시 나눈다 (월드 기준 변환 계산) */
export function splitGroup(group) {
  group.group.updateMatrixWorld(true);
  const out = [];
  for (const c of group.children) {
    const d = c.serialize();
    const p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
    c.group.matrixWorld.decompose(p, q, s);
    d.pos = p.toArray();
    d.quat = q.toArray();
    d.scale = s.x;
    d.id = uid('prop');
    out.push(d);
  }
  return out;
}

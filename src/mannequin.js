import * as THREE from 'three';
import { SPECS, SPEC_MAP, defaultParams, computeDims, jointOffsets, tipOffsets, scaledLimits, IDEAL, REGIONS } from './skeleton.js';
import { tubeGeometry, deformedSphere, eggHead, SPHERE_GEO } from './geometry.js';
import { PALETTE, uid, deepCopy, clamp } from './util.js';

const DEG = Math.PI / 180;
const _e = new THREE.Euler();

/** 범위를 벗어나면 원형 거리로 더 가까운 한계값으로 */
function cclamp(v, lo, hi) {
  if (v >= lo && v <= hi) return v;
  const d = (a, b) => { let x = Math.abs(a - b) % (2 * Math.PI); return x > Math.PI ? 2 * Math.PI - x : x; };
  return d(v, lo) <= d(v, hi) ? lo : hi;
}

export class Mannequin {
  constructor(opt = {}) {
    this.id = opt.id || uid('fig');
    this.params = opt.params ? deepCopy(opt.params) : defaultParams(opt.gender || 'm');
    this.rootOffset = new THREE.Vector3();
    this.group = new THREE.Group();
    this.group.userData.figure = this;
    this.joints = {};
    this.meshes = [];
    this.pins = {}; // { handL: {pos:[], quat:[]}, ... }
    this.material = new THREE.MeshStandardMaterial({ color: PALETTE[this.params.color].hex, roughness: 0.68, metalness: 0.0 });
    this.material2 = new THREE.MeshStandardMaterial({ color: PALETTE[this.params.color].hex, roughness: 0.68, metalness: 0.0, side: THREE.DoubleSide });
    this._createJoints();
    this.rebuild();
    this.resetPose();
  }

  _createJoints() {
    for (const s of SPECS) {
      const o = new THREE.Object3D();
      o.name = s.name;
      o.rotation.order = 'XYZ';
      o.userData.spec = s;
      o.userData.figure = this;
      this.joints[s.name] = o;
      if (s.parent) this.joints[s.parent].add(o);
      else this.group.add(o);
    }
  }

  get root() { return this.joints.root; }

  setColor(i) {
    this.params.color = i;
    this.material.color.set(PALETTE[i].hex);
    this.material2.color.set(PALETTE[i].hex);
  }

  /** 체형 수치가 바뀌면 관절 위치와 형태를 다시 만든다 */
  rebuild() {
    const d = computeDims(this.params);
    const off = jointOffsets(d);
    for (const s of SPECS) this.joints[s.name].position.fromArray(off[s.name]);
    this.restRootY = off.root[1];
    this.root.position.set(0, this.restRootY, 0).add(this.rootOffset);
    for (const m of this.meshes) {
      m.parent && m.parent.remove(m);
      if (m.userData.own) m.geometry.dispose();
    }
    this.meshes = [];
    for (const seg of buildSegments(d, this.params, off)) {
      let mesh;
      if (seg.type === 'tube') {
        mesh = new THREE.Mesh(tubeGeometry(seg.a, seg.b, seg.front || [0, 0, 1], seg.prof, seg.opt), this.material);
        mesh.userData.own = true;
      } else if (seg.type === 'shape') {
        mesh = new THREE.Mesh(seg.geo, seg.double ? this.material2 : this.material);
        mesh.userData.own = !!seg.own;
        if (seg.c) mesh.position.fromArray(seg.c);
        if (seg.s) mesh.scale.fromArray(seg.s);
        if (seg.rot) mesh.rotation.set(seg.rot[0], seg.rot[1], seg.rot[2]);
      } else {
        mesh = new THREE.Mesh(SPHERE_GEO, this.material);
        mesh.position.fromArray(seg.c);
        mesh.scale.fromArray(seg.r);
        if (seg.rot) mesh.rotation.set(seg.rot[0], seg.rot[1], seg.rot[2]);
      }
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.userData.figure = this;
      mesh.userData.joint = seg.joint;
      this.joints[seg.joint].add(mesh);
      this.meshes.push(mesh);
    }
    this.group.updateMatrixWorld(true);
  }

  actualHeight() {
    this.group.updateMatrixWorld(true);
    const box = new THREE.Box3();
    const tmp = new THREE.Box3();
    for (const m of this.meshes) {
      if (!m.geometry.boundingBox) m.geometry.computeBoundingBox();
      tmp.copy(m.geometry.boundingBox).applyMatrix4(m.matrixWorld);
      box.union(tmp);
    }
    return box.max.y - box.min.y;
  }

  limits(name) { return scaledLimits(SPEC_MAP[name], this.params.flex); }

  clampJoint(name) {
    const j = this.joints[name];
    const lim = this.limits(name);
    if (!lim) return;
    _e.setFromQuaternion(j.quaternion, 'XYZ');
    const x = cclamp(_e.x, lim.x[0] * DEG, lim.x[1] * DEG);
    const y = cclamp(_e.y, lim.y[0] * DEG, lim.y[1] * DEG);
    const z = cclamp(_e.z, lim.z[0] * DEG, lim.z[1] * DEG);
    if (x !== _e.x || y !== _e.y || z !== _e.z) {
      _e.set(x, y, z, 'XYZ');
      j.quaternion.setFromEuler(_e);
    }
  }

  clampAll() { for (const s of SPECS) this.clampJoint(s.name); this.group.updateMatrixWorld(true); }

  getEulerDeg(name) {
    _e.setFromQuaternion(this.joints[name].quaternion, 'XYZ');
    return [_e.x / DEG, _e.y / DEG, _e.z / DEG];
  }

  setEulerDeg(name, xyz) {
    _e.set(xyz[0] * DEG, xyz[1] * DEG, xyz[2] * DEG, 'XYZ');
    this.joints[name].quaternion.setFromEuler(_e);
    this.clampJoint(name);
    this.group.updateMatrixWorld(true);
  }

  resetPose() {
    for (const s of SPECS) this.joints[s.name].quaternion.identity();
    const set = (n, x, y, z) => this.setEulerDeg(n, [x, y, z]);
    set('shoulderL', 0, 0, 9); set('shoulderR', 0, 0, -9);
    set('elbowL', -10, 0, 0); set('elbowR', -10, 0, 0);
    for (const f of ['index', 'middle', 'ring', 'pinky']) {
      set(f + '1L', 0, 0, -10); set(f + '1R', 0, 0, 10);
      set(f + '2L', 0, 0, -12); set(f + '2R', 0, 0, 12);
    }
    this.group.updateMatrixWorld(true);
  }

  tPose() {
    for (const s of SPECS) if (s.name !== 'root') this.joints[s.name].quaternion.identity();
    this.setEulerDeg('shoulderL', [0, 0, 88]);
    this.setEulerDeg('shoulderR', [0, 0, -88]);
    this.group.updateMatrixWorld(true);
  }

  /** 왼쪽 → 오른쪽 (또는 반대) 포즈 대칭 복사 */
  mirrorPose(from) {
    const to = from === 'L' ? 'R' : 'L';
    for (const s of SPECS) {
      if (s.side !== from) continue;
      const q = this.joints[s.name].quaternion;
      const other = this.joints[s.name.slice(0, -1) + to];
      other.quaternion.set(q.x, -q.y, -q.z, q.w);
      this.clampJoint(other.name);
    }
    this.group.updateMatrixWorld(true);
  }

  getPose() {
    const joints = {};
    for (const s of SPECS) {
      const q = this.joints[s.name].quaternion;
      joints[s.name] = [q.x, q.y, q.z, q.w].map((v) => Math.round(v * 1e5) / 1e5);
    }
    return { joints };
  }

  setPose(pose, keepRoot = false) {
    for (const s of SPECS) {
      if (keepRoot && s.name === 'root') continue;
      const q = pose.joints[s.name];
      if (q) this.joints[s.name].quaternion.fromArray(q);
    }
    this.clampAll();
  }

  /** 체형 초기화: 현재 성별의 이상적인 비율 */
  resetBody(gender = this.params.gender) {
    const keepColor = this.params.color, keepFlex = this.params.flex, keepStyle = this.params.style;
    this.params = defaultParams(gender);
    this.params.color = keepColor;
    this.params.flex = keepFlex;
    this.params.style = keepStyle || 'seg';
    this.rebuild();
  }

  setRootOffsetFromPosition() {
    this.rootOffset.copy(this.root.position).sub(new THREE.Vector3(0, this.restRootY, 0));
  }

  center(target = new THREE.Vector3()) {
    this.group.updateMatrixWorld(true);
    return this.joints.back1.getWorldPosition(target);
  }

  serialize() {
    return {
      id: this.id,
      params: deepCopy(this.params),
      rootOffset: this.rootOffset.toArray(),
      pose: this.getPose(),
      pins: deepCopy(this.pins),
    };
  }

  static deserialize(data) {
    const f = new Mannequin({ id: data.id, params: data.params });
    f.rootOffset.fromArray(data.rootOffset || [0, 0, 0]);
    f.rebuild();
    if (data.pose) f.setPose(data.pose);
    f.pins = deepCopy(data.pins || {});
    f.group.updateMatrixWorld(true);
    return f;
  }

  dispose() {
    for (const m of this.meshes) if (m.userData.own) m.geometry.dispose();
    this.material.dispose();
    this.material2.dispose();
  }
}

/* ------------------------------------------------------------------ */
/* 형태(메쉬) 정의                                                       */
/* ------------------------------------------------------------------ */

function densityFactor(r, mw, fw) {
  const boneK = 0.65 + r.build / 128;
  const mK = r.muscle / 40;
  const fK = r.fat / 17;
  return Math.max(0.35, boneK * (1 + 0.4 * (mK - 1) * mw + 0.45 * (fK - 1) * fw));
}

function scaleProf(prof, k) {
  return prof.map(([t, w, f, b]) => [t, w * k, f * k, b * k]);
}

// 물방울 형태: 아래는 둥글고 위쪽은 흉곽에 완만하게 이어짐
const DROP_GEO = deformedSphere((v) => {
  if (v.y > 0) { const t = v.y; v.y = t * 1.6; v.z *= Math.pow(1 - t, 1.3); v.x *= 1 - 0.12 * t; }
  else { v.z *= 1 + 0.08 * v.y; }
});

export function buildSegments(d, params, off) {
  const { B, Hh, hs, fs, female } = d;
  const P = params.parts;
  const F = params.fine;
  const R = params.density.regions;
  const G = params.density.global;
  const SEG = (params.style || 'seg') === 'seg';
  const segs = [];
  const tips = tipOffsets(d);
  const k = (region, mw = 1, fw = 1) => densityFactor(region ? R[region] : G, mw, fw);
  const fem = (m, f) => (female ? f : m);
  const dist = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  const rOf = (pr) => Math.max(pr[1], (pr[2] + pr[3]) / 2);

  // 파츠 끝 처리 방식
  const end = (kind, L, r) => {
    switch (kind) {
      case 'joint': return SEG ? { e: 0, c: 0.6 } : { e: r / L, c: 1 }; // 관절 구체와 만나는 끝
      case 'seam': return SEG ? { e: 0.3 * r / L, c: 0.16 } : { e: 0.6 * r / L, c: 0.62 }; // 몸통 큰 경계
      case 'blend': return { e: 0.6 * r / L, c: 0.62 }; // 늘 매끄럽게 겹침
      case 'into': return { e: 0.45 * r / L, c: 0.6 }; // 큰 파츠 안으로 묻힘
      case 'flat': return { e: 0.02, c: 0.35 };
      case 'round': return { e: 0.02, c: 0.9 };
      case 'tip': return { e: 0, c: 1 };
      default: return { e: 0.05, c: 0.6 };
    }
  };
  const tube = (joint, a, b, prof, scale, k0, k1, o = {}) => {
    const p = scaleProf(prof, scale);
    const L = Math.max(1e-5, dist(a, b));
    const r0 = rOf(p[0]), r1 = rOf(p[p.length - 1]);
    const e0 = end(k0, L, r0), e1 = end(k1, L, r1);
    segs.push({ type: 'tube', joint, a, b, prof: p, front: o.front || [0, 0, 1], opt: { ext0: e0.e, cap0: e0.c, ext1: e1.e, cap1: e1.c, rings: o.rings, segs: o.segs } });
    return { r0, r1 };
  };
  const ell = (joint, c, r, rot) => segs.push({ type: 'ellipsoid', joint, c, r, rot });
  const ball = (joint, r) => ell(joint, [0, 0, 0], [r, r, r]);
  const jball = (joint, rA, rB) => ball(joint, SEG ? 0.84 * Math.min(rA, rB) : (rA + rB) / 2);
  const shape = (joint, geo, c, s, rot, own = false, double = false) => segs.push({ type: 'shape', joint, geo, c, s, rot, own, double });

  /* ---------- 골반 ---------- */
  const ww = fem(1, 0.84) * F.obliques;
  const hipW = P.hip * fem(1, 1.13);
  const gl = F.glutes * fem(1, 1.12);
  const kh = B * k('hips', 0.6, 1.1);
  const kb = B * k('belly', 0.5, 0.9);
  const fa = (k('belly', 0.4, 1.8) / k('belly', 0.5, 0.9)) * F.abs;
  const lw = (0.7 + 0.3 * F.lats) * fem(1, 0.9);
  {
    const top = kb / kh;
    tube('root', [0, -0.5 * B, 0.01 * B], [0, off.waist1[1], off.waist1[2]], [
      [0, 0.32, 0.24, 0.26],
      [0.25, 0.68 * hipW, 0.36, 0.42 * gl],
      [0.45, 0.70 * hipW, 0.38, 0.44 * gl],
      [0.72, 0.56 + 0.05 * hipW + 0.06 * ww, 0.38 * fa * top, 0.40],
      [1, 0.60 * ww * top, 0.40 * fa * top, 0.36 * top],
    ], kh, 'round', 'seam');
    // 엉덩이: 허벅지 위쪽 뒤를 덮는 볼륨
    const gk = kh * gl;
    for (const sx of [1, -1]) ell('root', [sx * 0.2 * B * hipW, -0.27 * B, -0.17 * B], [0.25 * gk, 0.3 * gk, 0.23 * gk]);
  }

  /* ---------- 배 ---------- */
  tube('waist1', [0, 0, 0], off.waist2, [[0, 0.60 * ww, 0.40 * fa, 0.36], [1, 0.58 * ww, 0.41 * fa, 0.35]], kb, 'seam', 'blend');
  tube('waist2', [0, 0, 0], off.back1, [[0, 0.58 * ww, 0.41 * fa, 0.35], [1, 0.62 * ww, 0.43 * fa, 0.36]], kb, 'blend', 'blend');
  tube('back1', [0, 0, 0], off.back2, [[0, 0.62 * ww, 0.43 * fa, 0.36], [1, 0.66 * lw, 0.46, 0.39]], kb, 'blend', 'seam');

  /* ---------- 가슴, 어깨, 승모근 ---------- */
  const kc = B * k('chest', 1, 0.6);
  const pe = F.pecs, la = F.lats, tr = F.traps;
  const sw = P.shoulder * fem(1, 0.88);
  {
    const cb = kb / kc;
    tube('back2', [0, 0, 0], off.back3, [
      [0, 0.66 * lw * cb, 0.45 * cb * pe, 0.39 * cb * la],
      [0.55, 0.76 * lw, fem(0.53, 0.49) * pe, 0.44 * la],
      [1, 0.78 * lw, fem(0.52, 0.48) * pe, 0.45 * la],
    ], kc, 'seam', 'blend');
    tube('back3', [0, 0, 0], off.neck1, [
      [0, 0.78 * lw, fem(0.52, 0.48) * pe, 0.45 * la],
      [0.4, 0.80 * sw, 0.46 * pe, 0.45 * tr],
      [0.62, 0.74 * sw, 0.38, 0.43 * tr],
      [0.82, 0.52 * tr, 0.30, 0.36 * tr],
      [1, 0.32 * tr, 0.24, 0.27],
    ], kc, 'blend', 'round');
    if (female) {
      const fK = R.chest.fat / 17;
      const rb = 0.25 * B * F.breast * (0.85 + 0.2 * fK);
      for (const sx of [1, -1]) shape('back2', DROP_GEO, [sx * 0.27 * B, 0.15 * B, 0.31 * B], [rb, rb, rb * 0.9], [0.1, sx * 0.3, 0]);
    }
  }

  /* ---------- 목, 머리, 턱 ---------- */
  {
    const kn = B * k('neck', 0.8, 0.6) * F.neckT * fem(1.12, 0.92);
    tube('neck1', [0, -0.12 * B, -0.01 * B], off.neck2, [[0, 0.27, 0.26, 0.28], [1, 0.25, 0.24, 0.26]], kn, 'into', 'blend');
    tube('neck2', [0, 0, 0], [off.head[0], off.head[1] + 0.06 * B, off.head[2]], [[0, 0.25, 0.24, 0.26], [1, 0.23, 0.22, 0.24]], kn, 'blend', 'into');
    const eg = eggHead({
      center: [0, 0.42 * Hh, -0.01 * Hh],
      radii: [0.34 * Hh * fem(1, 0.95), 0.52 * Hh, 0.42 * Hh],
      jawOrigin: off.jaw,
      jawWidth: F.jaw,
      cheek: F.cheek,
    });
    shape('head', eg.head, null, null, null, true, true);
    shape('jaw', eg.jaw, null, null, null, true, true);
    // 턱을 벌렸을 때 속이 비어 보이지 않도록 안쪽을 채움
    ell('head', [0, 0.21 * Hh, 0.0], [0.22 * Hh, 0.13 * Hh, 0.28 * Hh]);
    const jo = off.jaw;
    ell('jaw', [0 - jo[0], 0.12 * Hh - jo[1], 0.05 * Hh - jo[2]], [0.17 * Hh, 0.1 * Hh, 0.2 * Hh]);
  }

  /* ---------- 팔 ---------- */
  for (const side of ['L', 'R']) {
    const s = (n) => n + side;
    const sx = side === 'L' ? 1 : -1;
    tube(s('clav'), [0, 0, 0], off[s('shoulder')], [[0, 0.12, 0.12, 0.12], [1, 0.14, 0.14, 0.14]], kc, 'into', 'into');
    const ku = B * k('upperArm', 1, 0.9) * fem(1.18, 0.98);
    const dk = ku * F.deltoid * fem(1, 0.85);
    ell(s('shoulder'), [sx * 0.025 * B, -0.12 * B, 0], [0.205 * dk, 0.3 * dk, 0.235 * dk]);
    ball(s('shoulder'), 0.17 * ku);
    const bi = F.biceps, tri = F.triceps;
    const ua = tube(s('shoulder'), [0, -0.02 * B, 0], off[s('elbow')], [
      [0, 0.19, 0.20 * bi, 0.21 * tri],
      [0.35, 0.19, 0.22 * bi, 0.21 * tri],
      [0.75, 0.16, 0.18 * bi, 0.16 * tri],
      [1, 0.135, 0.14, 0.14],
    ], ku, 'into', 'joint');
    const kf = B * k('forearm', 1, 0.7) * fem(1.15, 1.0);
    const fm = F.forearmM;
    const fo = tube(s('elbow'), [0, 0, 0], off[s('wrist')], [
      [0, 0.14, 0.145, 0.15],
      [0.22, 0.165 * fm, 0.155 * fm, 0.165 * fm],
      [0.6, 0.12, 0.13, 0.13],
      [1, 0.085, 0.125, 0.125],
    ], kf, 'joint', 'joint');
    jball(s('elbow'), ua.r1, fo.r0);

    // 손 (hs 단위)
    const kH = hs * k(null, 0.3, 0.3) * fem(1, 0.92);
    const ht = F.handT;
    const wk = SEG ? 0.9 : 1;
    ell(s('wrist'), [0, -0.01 * hs, 0], [0.08 * kH * ht * wk, 0.09 * kH * wk, 0.12 * kH * wk]);
    tube(s('wrist'), [0, -0.02 * hs, 0], [0, -0.43 * hs, 0], [
      [0, 0.07 * ht, 0.125, 0.125],
      [0.35, 0.085 * ht, 0.19, 0.18],
      [0.8, 0.08 * ht, 0.215, 0.2],
      [1, 0.075 * ht, 0.21, 0.19],
    ], kH, 'into', 'flat', { rings: 16 });
    const radii = {
      thumb: [0.068, 0.058, 0.052, 0.046],
      index: [0.047, 0.043, 0.038, 0.034],
      middle: [0.049, 0.044, 0.039, 0.035],
      ring: [0.046, 0.042, 0.037, 0.033],
      pinky: [0.04, 0.036, 0.032, 0.029],
    };
    for (const [f, rs] of Object.entries(radii)) {
      let prevR = null;
      for (let i = 1; i <= 3; i++) {
        const j = s(f + i);
        const endP = i < 3 ? off[s(f + (i + 1))] : tips[j];
        const r0 = rs[i - 1] * ht, r1 = rs[i] * ht;
        const t = tube(j, [0, 0, 0], endP, [[0, r0 * 0.9, r0, r0], [1, r1 * 0.9, r1, r1]], kH, i === 1 ? 'into' : 'joint', i < 3 ? 'joint' : 'tip', { rings: 12, segs: 14 });
        if (i === 1) ball(j, t.r0 * (SEG ? 0.95 : 1));
        else jball(j, prevR, t.r0);
        prevR = t.r1;
      }
    }
  }

  /* ---------- 다리 ---------- */
  for (const side of ['L', 'R']) {
    const s = (n) => n + side;
    const sx = side === 'L' ? 1 : -1;
    const kt = B * k('thigh', 1, 1.1) * fem(1.12, 1.1);
    const q = F.quads, h = F.hams, ad = F.adductor;
    ball(s('hip'), 0.27 * kt);
    const th = tube(s('hip'), [0, 0.05 * B, 0], off[s('knee')], [
      [0, 0.35 * ad, 0.37 * q, 0.37 * h],
      [0.2, 0.35 * ad, 0.38 * q, 0.36 * h],
      [0.65, 0.27, 0.30 * q, 0.26 * h],
      [1, 0.19, 0.205, 0.195],
    ], kt, 'into', 'joint');
    const ks = B * k('calf', 1, 0.9) * fem(1.25, 1.12);
    const ca = F.calves, sh = F.shinT;
    const sn = tube(s('knee'), [0, 0, 0], off[s('ankle')], [
      [0, 0.17, 0.18 * sh, 0.18],
      [0.18, 0.205, 0.17 * sh, 0.24 * ca],
      [0.42, 0.18, 0.155 * sh, 0.2 * ca],
      [0.8, 0.12, 0.115, 0.11],
      [1, 0.12, 0.105, 0.10],
    ], ks, 'joint', 'joint');
    jball(s('knee'), th.r1, sn.r0);

    // 발 (fs 단위)
    const kF = fs * k(null, 0.2, 0.3) * fem(1, 0.92);
    const ft = F.footT;
    const ak = SEG ? 0.9 : 1;
    ell(s('ankle'), [0, -0.04 * fs, 0], [0.12 * kF * ak, 0.13 * kF * ak, 0.12 * kF * ak]);
    tube(s('ankle'), [0, -0.22 * fs, -0.24 * fs], [sx * 0.03 * fs, -0.29 * fs, 0.58 * fs], [
      [0, 0.12, 0.12 * ft, 0.15],
      [0.3, 0.14, 0.21 * ft, 0.13],
      [0.7, 0.18, 0.14 * ft, 0.095],
      [1, 0.2, 0.085 * ft, 0.085],
    ], kF, 'round', 'flat', { front: [0, 1, 0] });
    // 발볼: 발가락 뿌리를 따라 비스듬히 이어지는 부분
    ell(s('ankle'), [sx * 0.045 * fs, -0.3 * fs, 0.57 * fs], [0.215 * kF, 0.075 * kF * ft, 0.095 * kF], [0, sx * 0.45, 0]);
    const toeR = [[0.072, 0.064, 0.056], [0.044, 0.04, 0.036, 0.032], [0.042, 0.038, 0.034, 0.03], [0.04, 0.036, 0.032, 0.029], [0.037, 0.033, 0.03, 0.027]];
    const toeJ = [[s('btoe1'), s('btoe2')], [s('toe2a'), s('toe2b'), s('toe2c')], [s('toe3a'), s('toe3b'), s('toe3c')], [s('toe4a'), s('toe4b'), s('toe4c')], [s('toe5a'), s('toe5b'), s('toe5c')]];
    toeJ.forEach((chain, ti) => {
      let prevR = null;
      chain.forEach((j, i) => {
        const last = i === chain.length - 1;
        const endP = last ? tips[j] : off[chain[i + 1]];
        const r0 = toeR[ti][i] * ft, r1 = toeR[ti][i + 1] * ft;
        const t = tube(j, [0, 0, 0], endP, [[0, r0, r0 * 0.9, r0 * 0.9], [1, r1, r1 * 0.85, r1 * 0.85]], kF, i === 0 ? 'into' : 'joint', last ? 'tip' : 'joint', { front: [0, 1, 0], rings: 10, segs: 12 });
        if (i > 0) jball(j, prevR, t.r0);
        prevR = t.r1;
      });
    });
  }
  return segs;
}

export { IDEAL, REGIONS };

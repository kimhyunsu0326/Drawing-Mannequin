import * as THREE from 'three';
import { SPECS, SPEC_MAP, defaultParams, computeDims, jointOffsets, tipOffsets, scaledLimits, IDEAL, REGIONS } from './skeleton.js';
import { tubeGeometry, SPHERE_GEO } from './geometry.js';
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
    this.material = new THREE.MeshStandardMaterial({ color: PALETTE[this.params.color].hex, roughness: 0.55, metalness: 0.0 });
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
      if (m.geometry !== SPHERE_GEO) m.geometry.dispose();
    }
    this.meshes = [];
    for (const seg of buildSegments(d, this.params, off)) {
      let mesh;
      if (seg.type === 'tube') {
        mesh = new THREE.Mesh(tubeGeometry(seg.a, seg.b, seg.front || [0, 0, 1], seg.prof, seg.opt), this.material);
      } else {
        mesh = new THREE.Mesh(SPHERE_GEO, this.material);
        mesh.position.fromArray(seg.c);
        mesh.scale.fromArray(seg.r);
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
    const keepColor = this.params.color, keepFlex = this.params.flex;
    this.params = defaultParams(gender);
    this.params.color = keepColor;
    this.params.flex = keepFlex;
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
    for (const m of this.meshes) if (m.geometry !== SPHERE_GEO) m.geometry.dispose();
    this.material.dispose();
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

export function buildSegments(d, params, off) {
  const { B, Hh, hs, fs, female } = d;
  const P = params.parts;
  const F = params.fine;
  const R = params.density.regions;
  const G = params.density.global;
  const segs = [];
  const tips = tipOffsets(d);
  const k = (region, mw = 1, fw = 1) => densityFactor(region ? R[region] : G, mw, fw);
  const fem = (m, f) => (female ? f : m);
  const tube = (joint, a, b, prof, scale, front, opt) => segs.push({ type: 'tube', joint, a, b, prof: scaleProf(prof, scale), front, opt });
  const ell = (joint, c, r) => segs.push({ type: 'ellipsoid', joint, c, r });
  const ball = (joint, r) => ell(joint, [0, 0, 0], [r, r, r]);

  // 골반
  {
    const kk = B * k('hips', 0.6, 1.1);
    const hw = P.hip * fem(1, 1.1);
    const gl = F.glutes * fem(1, 1.08);
    tube('root', [0, -0.42 * B, -0.02 * B], [0, 0.30 * B, 0], [
      [0, 0.52 * hw, 0.30, 0.36 * gl],
      [0.35, 0.74 * hw, 0.37, 0.48 * gl],
      [0.7, 0.70 * hw, 0.37, 0.42 * gl],
      [1, 0.62 * fem(1, 0.95), 0.36, 0.34],
    ], kk, [0, 0, 1], { ext0: 0, ext1: 0.15, p: 4 });
  }
  // 허리/배
  {
    const kb = B * k('belly', 0.5, 0.9);
    const fa = (k('belly', 0.4, 1.8) / k('belly', 0.5, 0.9)) * F.abs;
    const ww = fem(1, 0.86) * F.obliques;
    tube('waist1', [0, -0.04 * B, 0], off.waist2, [[0, 0.60 * ww, 0.35 * fa, 0.33], [1, 0.58 * ww, 0.37 * fa, 0.32]], kb, [0, 0, 1], { ext0: 0.2, ext1: 0.2, p: 6 });
    tube('waist2', [0, 0, 0], off.back1, [[0, 0.58 * ww, 0.37 * fa, 0.32], [1, 0.62 * ww, 0.40 * fa, 0.34]], kb, [0, 0, 1], { ext0: 0.2, ext1: 0.2, p: 6 });
    const lw = 0.7 + 0.3 * F.lats;
    tube('back1', [0, 0, 0], off.back2, [[0, 0.63 * ww, 0.41 * fa, 0.35], [1, 0.71 * fem(1, 0.9) * lw, 0.44, 0.38]], kb, [0, 0, 1], { ext0: 0.2, ext1: 0.2, p: 6 });
  }
  // 가슴
  {
    const kc = B * k('chest', 1, 0.6);
    const pe = F.pecs * fem(1, 0.95);
    const la = F.lats;
    const lw = (0.5 + 0.5 * F.lats) * fem(1, 0.9);
    tube('back2', [0, 0, 0], off.back3, [
      [0, 0.72 * lw, 0.45 * pe, 0.38 * la],
      [0.6, 0.78 * lw, 0.47 * pe, 0.41 * la],
      [1, 0.80 * lw, 0.45 * pe, 0.41 * la],
    ], kc, [0, 0, 1], { ext0: 0.2, ext1: 0.2, p: 6 });
    const sw = P.shoulder * fem(1, 0.9);
    const tr = F.traps;
    tube('back3', [0, 0, 0], off.neck1, [
      [0, 0.80 * sw, 0.45 * pe, 0.41 * la],
      [0.55, 0.78 * sw, 0.40 * pe, 0.40 * tr],
      [1, 0.48 * tr, 0.28, 0.30 * tr],
    ], kc, [0, 0, 1], { ext0: 0.2, ext1: 0.05, p: 5 });
    if (female) {
      const fK = R.chest.fat / 17;
      const rb = 0.24 * B * F.breast * (0.8 + 0.25 * fK);
      for (const sx of [1, -1]) ell('back2', [sx * 0.34 * B, 0.28 * B, 0.38 * B], [rb, rb * 0.95, rb * 0.85]);
    }
  }
  // 목, 머리, 턱
  {
    const kn = B * k('neck', 0.8, 0.6) * F.neckT * fem(1, 0.88);
    tube('neck1', [0, -0.06 * B, 0], off.neck2, [[0, 0.27, 0.25, 0.28], [1, 0.24, 0.23, 0.25]], kn, [0, 0, 1], { ext0: 0.2, ext1: 0.2, p: 4 });
    tube('neck2', [0, 0, 0], off.head, [[0, 0.24, 0.23, 0.25], [1, 0.23, 0.22, 0.23]], kn, [0, 0, 1], { ext0: 0.3, ext1: 0.6, p: 4 });
    ell('head', [0, 0.40 * Hh, 0.05 * Hh], [0.37 * Hh * F.cheek * fem(1, 0.95), 0.50 * Hh, 0.47 * Hh]);
    ell('jaw', [0, -0.20 * Hh, 0.12 * Hh], [0.28 * Hh * F.jaw * fem(1, 0.9), 0.17 * Hh, 0.26 * Hh]);
  }
  // 팔
  for (const side of ['L', 'R']) {
    const s = (n) => n + side;
    const kc = B * k('chest', 1, 0.6);
    tube(s('clav'), [0, 0, 0], off[s('shoulder')], [[0, 0.13, 0.14, 0.14], [1, 0.15, 0.16, 0.16]], kc, [0, 0, 1], { ext0: 0.1, ext1: 0.1 });
    const ku = B * k('upperArm', 1, 0.9) * fem(1.08, 0.95);
    ball(s('shoulder'), 0.25 * ku * F.deltoid);
    const bi = F.biceps, tri = F.triceps;
    tube(s('shoulder'), [0, 0, 0], off[s('elbow')], [
      [0, 0.22, 0.22 * bi, 0.23 * tri],
      [0.35, 0.21, 0.23 * bi, 0.24 * tri],
      [0.75, 0.18, 0.20 * bi, 0.19 * tri],
      [1, 0.15, 0.15, 0.15],
    ], ku, [0, 0, 1], { ext0: 0.05, ext1: 0.1 });
    const kf = B * k('forearm', 1, 0.7) * fem(1.1, 0.97);
    const fm = F.forearmM;
    ball(s('elbow'), 0.15 * kf);
    tube(s('elbow'), [0, 0, 0], off[s('wrist')], [
      [0, 0.16, 0.16, 0.16],
      [0.25, 0.18 * fm, 0.17 * fm, 0.18 * fm],
      [1, 0.10, 0.13, 0.13],
    ], kf, [0, 0, 1], { ext0: 0.05, ext1: 0.1 });
    // 손
    const kh = hs * k(null, 0.3, 0.3) * fem(1, 0.92);
    const ht = F.handT;
    ball(s('wrist'), 0.10 * kh);
    tube(s('wrist'), [0, -0.02 * hs, 0], [0, -0.43 * hs, 0], [
      [0, 0.08 * ht, 0.17, 0.16],
      [0.5, 0.09 * ht, 0.21, 0.20],
      [1, 0.08 * ht, 0.21, 0.19],
    ], kh, [0, 0, 1], { ext0: 0.1, ext1: 0.08, rings: 12, segs: 16 });
    const fr = { thumb: [0.075, 0.065, 0.058], index: [0.052, 0.047, 0.043], middle: [0.055, 0.05, 0.045], ring: [0.05, 0.046, 0.042], pinky: [0.044, 0.04, 0.037] };
    for (const [f, rs] of Object.entries(fr)) {
      for (let i = 1; i <= 3; i++) {
        const j = s(f + i);
        const end = i < 3 ? off[s(f + (i + 1))] : tips[j];
        const r = rs[i - 1] * ht;
        ball(j, r * 1.02 * kh);
        tube(j, [0, 0, 0], end, [[0, r, r * 0.95, r], [1, r * 0.88, r * 0.84, r * 0.88]], kh, [0, 0, 1], { ext0: 0.05, ext1: 0.1, rings: 8, segs: 10, p: 2.5 });
      }
    }
  }
  // 다리
  for (const side of ['L', 'R']) {
    const s = (n) => n + side;
    const kt = B * k('thigh', 1, 1.1) * fem(1.12, 1.02);
    const q = F.quads, h = F.hams, ad = F.adductor;
    ball(s('hip'), 0.30 * kt);
    tube(s('hip'), [0, 0.06 * B, 0], off[s('knee')], [
      [0, 0.37 * ad, 0.40 * q, 0.40 * h],
      [0.25, 0.36 * ad, 0.40 * q, 0.38 * h],
      [0.7, 0.27, 0.30 * q, 0.26 * h],
      [1, 0.20, 0.21, 0.20],
    ], kt, [0, 0, 1], { ext0: 0.1, ext1: 0.05 });
    const ks = B * k('calf', 1, 0.9) * fem(1.2, 1.1);
    const ca = F.calves, sh = F.shinT;
    ball(s('knee'), 0.19 * ks);
    tube(s('knee'), [0, 0, 0], off[s('ankle')], [
      [0, 0.18, 0.19 * sh, 0.19],
      [0.22, 0.19, 0.18 * sh, 0.25 * ca],
      [0.5, 0.16, 0.16 * sh, 0.20 * ca],
      [1, 0.11, 0.12, 0.11],
    ], ks, [0, 0, 1], { ext0: 0.05, ext1: 0.08 });
    // 발
    const kf = fs * k(null, 0.2, 0.3) * fem(1, 0.92);
    const ft = F.footT;
    const sx = side === 'L' ? 1 : -1;
    ball(s('ankle'), 0.12 * kf);
    tube(s('ankle'), [0, -0.22 * fs, -0.24 * fs], [sx * 0.03 * fs, -0.30 * fs, 0.58 * fs], [
      [0, 0.13, 0.13 * ft, 0.13],
      [0.25, 0.14, 0.20 * ft, 0.10],
      [0.75, 0.19, 0.13 * ft, 0.08],
      [1, 0.21, 0.08 * ft, 0.08],
    ], kf, [0, 1, 0], { ext0: 0.05, ext1: 0.1, rings: 14 });
    const toeR = [[0.075, 0.07], [0.045, 0.04, 0.036], [0.042, 0.037, 0.033], [0.038, 0.034, 0.03], [0.035, 0.031, 0.028]];
    const toeJ = [[s('btoe1'), s('btoe2')], [s('toe2a'), s('toe2b'), s('toe2c')], [s('toe3a'), s('toe3b'), s('toe3c')], [s('toe4a'), s('toe4b'), s('toe4c')], [s('toe5a'), s('toe5b'), s('toe5c')]];
    toeJ.forEach((chain, ti) => {
      chain.forEach((j, i) => {
        const end = i < chain.length - 1 ? off[chain[i + 1]] : tips[j];
        const r = toeR[ti][i] * ft;
        ball(j, r * 1.02 * kf);
        tube(j, [0, 0, 0], end, [[0, r, r, r], [1, r * 0.9, r * 0.85, r * 0.9]], kf, [0, 1, 0], { ext0: 0.05, ext1: 0.15, rings: 6, segs: 10, p: 2.5 });
      });
    });
  }
  return segs;
}

export { IDEAL, REGIONS };

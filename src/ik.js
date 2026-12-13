import * as THREE from 'three';
import { SPEC_MAP } from './skeleton.js';

const _jw = new THREE.Vector3();
const _ew = new THREE.Vector3();
const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _wq = new THREE.Quaternion();
const _pq = new THREE.Quaternion();

/** 드래그한 관절에서 위로 올라가며 IK 사슬을 만든다 */
export function buildChain(jointName, maxLen = 6) {
  const chain = [];
  let n = jointName;
  while (n && n !== 'root' && chain.length < maxLen) {
    chain.push(n);
    const s = SPEC_MAP[n];
    if (s.ikTop && n !== jointName) break;
    n = s.parent;
  }
  return chain;
}

/**
 * CCD IK: chain[0]에 붙어 있는 effLocal 점을 target(월드)으로 이동
 */
export function solveCCD(fig, chain, effLocal, target, iterations = 14) {
  const J = fig.joints;
  const eff = J[chain[0]];
  fig.group.updateMatrixWorld(true);
  for (let it = 0; it < iterations; it++) {
    for (const name of chain) {
      const j = J[name];
      j.getWorldPosition(_jw);
      _ew.copy(effLocal);
      eff.localToWorld(_ew);
      _v1.subVectors(_ew, _jw);
      _v2.subVectors(target, _jw);
      if (_v1.lengthSq() < 1e-10 || _v2.lengthSq() < 1e-10) continue;
      _v1.normalize(); _v2.normalize();
      _q.setFromUnitVectors(_v1, _v2);
      // 한 번에 너무 크게 돌지 않도록 감쇠
      const ang = 2 * Math.acos(Math.min(1, Math.abs(_q.w)));
      if (ang > 0.35) _q.slerp(new THREE.Quaternion(), 1 - 0.35 / ang);
      j.getWorldQuaternion(_wq);
      j.parent.getWorldQuaternion(_pq);
      _wq.premultiply(_q);
      j.quaternion.copy(_pq.invert().multiply(_wq));
      fig.clampJoint(name);
      j.updateMatrixWorld(true);
    }
    _ew.copy(effLocal);
    eff.localToWorld(_ew);
    if (_ew.distanceToSquared(target) < 1e-7) break;
  }
}

/** 고정 핀 정의: 끝 관절, IK 사슬, 끝 관절의 부모 */
export const PIN_DEFS = {
  handL: { end: 'wristL', chain: ['elbowL', 'shoulderL', 'clavL'], label: '왼손' },
  handR: { end: 'wristR', chain: ['elbowR', 'shoulderR', 'clavR'], label: '오른손' },
  footL: { end: 'ankleL', chain: ['kneeL', 'hipL'], label: '왼발' },
  footR: { end: 'ankleR', chain: ['kneeR', 'hipR'], label: '오른발' },
};

export function recordPin(fig, key) {
  const def = PIN_DEFS[key];
  fig.group.updateMatrixWorld(true);
  const e = fig.joints[def.end];
  const p = e.getWorldPosition(new THREE.Vector3());
  const q = e.getWorldQuaternion(new THREE.Quaternion());
  fig.pins[key] = { pos: p.toArray(), quat: q.toArray() };
}

export function recordAllPins(fig) {
  for (const k of Object.keys(fig.pins)) if (fig.pins[k]) recordPin(fig, k);
}

/** 고정된 손발을 원래 자리로 되돌린다 (skip: 지금 드래그 중인 사슬의 관절) */
export function solvePins(fig, skip = []) {
  for (const [key, pin] of Object.entries(fig.pins)) {
    if (!pin) continue;
    const def = PIN_DEFS[key];
    if (skip.includes(def.end) || def.chain.some((c) => skip.includes(c))) continue;
    const end = fig.joints[def.end];
    const target = new THREE.Vector3().fromArray(pin.pos);
    solveCCD(fig, def.chain, end.position.clone(), target, 20);
    // 끝 관절의 월드 방향 유지
    const wq = new THREE.Quaternion().fromArray(pin.quat);
    end.parent.getWorldQuaternion(_pq);
    end.quaternion.copy(_pq.invert().multiply(wq));
    fig.clampJoint(def.end);
    end.updateMatrixWorld(true);
  }
}

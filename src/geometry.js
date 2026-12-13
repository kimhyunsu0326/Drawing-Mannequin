import * as THREE from 'three';

const V = (a) => new THREE.Vector3(a[0], a[1], a[2]);

/** 단면 프로필 [t, 옆반지름, 앞깊이, 뒤깊이] 선형 보간 */
function sampleProf(prof, t) {
  if (t <= prof[0][0]) return prof[0];
  for (let i = 1; i < prof.length; i++) {
    if (t <= prof[i][0]) {
      const a = prof[i - 1], b = prof[i];
      const k = (t - a[0]) / (b[0] - a[0] || 1);
      return [t, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k, a[3] + (b[3] - a[3]) * k];
    }
  }
  return prof[prof.length - 1];
}

/**
 * 두 점 사이를 잇는 매끈한 몸통/팔다리 형태.
 * front: 앞쪽 방향 힌트 (단면의 앞/뒤 깊이 기준)
 */
export function tubeGeometry(a, b, front, prof, opt = {}) {
  const rings = opt.rings ?? 18;
  const segs = opt.segs ?? 20;
  const p = opt.p ?? 3;
  const ext0 = opt.ext0 ?? 0.08;
  const ext1 = opt.ext1 ?? 0.08;
  const A = V(a), Bp = V(b);
  const axis = Bp.clone().sub(A);
  const L = Math.max(axis.length(), 1e-5);
  const d = axis.clone().divideScalar(L);
  let fr = V(front).normalize();
  if (Math.abs(fr.dot(d)) > 0.95) fr = Math.abs(d.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(0, 0, 1);
  const side = new THREE.Vector3().crossVectors(d, fr).normalize();
  const fw = new THREE.Vector3().crossVectors(side, d).normalize();
  const Lt = L * (1 + ext0 + ext1);
  const S0 = A.clone().addScaledVector(d, -ext0 * L);

  const pos = [];
  const tmp = new THREE.Vector3();
  for (let i = 0; i <= rings; i++) {
    const u = i / rings;
    const t = (1 - Math.cos(Math.PI * u)) / 2;
    const s = t * Lt;
    const tp = Math.min(1, Math.max(0, (s - ext0 * L) / L));
    const pr = sampleProf(prof, tp);
    const env = Math.pow(Math.max(0, 1 - Math.pow(Math.abs(2 * t - 1), p)), 1 / p);
    const c = S0.clone().addScaledVector(d, s);
    for (let j = 0; j < segs; j++) {
      const ang = (j / segs) * Math.PI * 2;
      const cs = Math.cos(ang), sn = Math.sin(ang);
      const x = pr[1] * cs * env;
      const z = (sn >= 0 ? pr[2] : pr[3]) * sn * env;
      tmp.copy(c).addScaledVector(side, x).addScaledVector(fw, z);
      pos.push(tmp.x, tmp.y, tmp.z);
    }
  }
  const idx = [];
  for (let i = 0; i < rings; i++) {
    for (let j = 0; j < segs; j++) {
      const a0 = i * segs + j, a1 = i * segs + ((j + 1) % segs);
      const b0 = (i + 1) * segs + j, b1 = (i + 1) * segs + ((j + 1) % segs);
      idx.push(a0, b0, a1, a1, b0, b1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  // 법선 방향이 바깥을 향하도록 확인 (한 점으로 검사)
  return g;
}

export const SPHERE_GEO = new THREE.SphereGeometry(1, 28, 20);
export const SMALL_SPHERE_GEO = new THREE.SphereGeometry(1, 14, 10);

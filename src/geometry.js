import * as THREE from 'three';

const V = (a) => new THREE.Vector3(a[0], a[1], a[2]);

/** 단면 프로필 [t, 옆반지름, 앞깊이, 뒤깊이] 선형 보간 */
function sampleProf(prof, t) {
  if (t <= prof[0][0]) return prof[0];
  for (let i = 1; i < prof.length; i++) {
    if (t <= prof[i][0]) {
      const a = prof[i - 1], b = prof[i];
      const k = (t - a[0]) / (b[0] - a[0] || 1);
      const s = k * k * (3 - 2 * k); // 부드러운 보간
      return [t, a[1] + (b[1] - a[1]) * s, a[2] + (b[2] - a[2]) * s, a[3] + (b[3] - a[3]) * s];
    }
  }
  return prof[prof.length - 1];
}

/**
 * 두 점 사이를 잇는 매끈한 몸통/팔다리 형태.
 * front: 앞쪽 방향 힌트 (단면의 앞/뒤 깊이 기준)
 * ext0/ext1: 양 끝을 길이 대비 얼마나 더 늘릴지
 * cap0/cap1: 끝을 둥글리는 길이 (끝 반지름 대비, 1이면 반구)
 */
export function tubeGeometry(a, b, front, prof, opt = {}) {
  const rings = opt.rings ?? 24;
  const segs = opt.segs ?? 24;
  const ext0 = opt.ext0 ?? 0.05;
  const ext1 = opt.ext1 ?? 0.05;
  const cap0 = opt.cap0 ?? 0.6;
  const cap1 = opt.cap1 ?? 0.6;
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
  const rEnd = (pr) => Math.max(pr[1], (pr[2] + pr[3]) / 2);
  const c0 = Math.min(Lt * 0.48, cap0 * rEnd(prof[0]));
  const c1 = Math.min(Lt * 0.48, cap1 * rEnd(prof[prof.length - 1]));

  const pos = [];
  const tmp = new THREE.Vector3();
  const rowCount = rings + 1;
  for (let i = 0; i <= rings; i++) {
    const u = i / rings;
    // 양 끝에 링을 촘촘하게
    const t = (1 - Math.cos(Math.PI * u)) / 2;
    const s = t * Lt;
    const tp = Math.min(1, Math.max(0, (s - ext0 * L) / L));
    const pr = sampleProf(prof, tp);
    let env = 1;
    if (s < c0) { const q = 1 - s / c0; env = Math.sqrt(Math.max(0, 1 - q * q)); }
    const se = Lt - s;
    if (se < c1) { const q = 1 - se / c1; env = Math.min(env, Math.sqrt(Math.max(0, 1 - q * q))); }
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
  for (let i = 0; i < rowCount - 1; i++) {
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
  return g;
}

/** 단위 구를 변형 함수로 바꾼 형태 (물방울, 근육 등) */
export function deformedSphere(fn, ws = 32, hs = 24) {
  const g = new THREE.SphereGeometry(1, ws, hs);
  const p = g.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    fn(v);
    p.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  return g;
}

/**
 * 달걀형 머리를 머리 부분과 턱 부분으로 나눈다.
 * 턱 = 아래쪽(위도 기준) 앞쪽(경도 기준) 영역. 격자를 따라 나누어 경계선이 깔끔하다.
 * center/radii: 머리 관절 기준, jawOrigin: 턱 관절 위치(머리 관절 기준)
 */
export function eggHead({ center, radii, jawOrigin, jawWidth = 1, cheek = 1, jawLat = -0.32, jawLon = 100 }) {
  const W = 56, H = 40;
  const grid = [];
  for (let i = 0; i <= H; i++) {
    const th = (i / H) * Math.PI; // 0 = 위, PI = 아래
    const yu = Math.cos(th);
    const ru = Math.sin(th);
    const row = [];
    for (let j = 0; j <= W; j++) {
      const ph = (j / W) * Math.PI * 2; // 0 = 앞
      const xu = ru * Math.sin(ph);
      const zu = ru * Math.cos(ph);
      // 아래로 갈수록 좁아지는 달걀형, 턱 쪽은 더 좁게
      const low = Math.max(0, -yu);
      const sx = (1 - 0.30 * Math.pow(low, 1.3)) * (1 + (jawWidth - 1) * smooth(0.1, 0.7, low)) * (1 + (cheek - 1) * bump(yu, -0.1, 0.35));
      const sz = 1 - 0.10 * Math.pow(low, 1.5) - 0.06 * Math.max(0, -zu) * low;
      const zFwd = 0.06 * low * Math.max(0, zu); // 얼굴 아래쪽은 살짝 앞으로
      row.push([center[0] + xu * radii[0] * sx, center[1] + yu * radii[1], center[2] + zu * radii[2] * sz + zFwd * radii[2]]);
    }
    grid.push(row);
  }
  const latOK = (i) => Math.cos(((i + 0.5) / H) * Math.PI) < jawLat;
  const lonOK = (j) => {
    let a = (((j + 0.5) / W) * 360) % 360;
    if (a > 180) a -= 360;
    return Math.abs(a) <= jawLon;
  };
  const head = [], jaw = [];
  for (let i = 0; i < H; i++) {
    for (let j = 0; j < W; j++) {
      const q = [grid[i][j], grid[i + 1][j], grid[i][j + 1], grid[i][j + 1], grid[i + 1][j], grid[i + 1][j + 1]];
      (latOK(i) && lonOK(j) ? jaw : head).push(q);
    }
  }
  const build = (quads, off) => {
    const pos = [];
    for (const q of quads) for (const p of q) pos.push(p[0] - off[0], p[1] - off[1], p[2] - off[2]);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    return mergeNormals(g);
  };
  return { head: build(head, [0, 0, 0]), jaw: build(jaw, jawOrigin) };
}

function smooth(a, b, x) { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); }
function bump(x, c, w) { const t = (x - c) / w; return Math.max(0, 1 - t * t); }

/** 같은 위치 꼭짓점의 법선을 합쳐서 매끄럽게 */
function mergeNormals(g) {
  const p = g.attributes.position;
  g.computeVertexNormals();
  const n = g.attributes.normal;
  const map = new Map();
  const key = (i) => `${Math.round(p.getX(i) * 1e5)},${Math.round(p.getY(i) * 1e5)},${Math.round(p.getZ(i) * 1e5)}`;
  for (let i = 0; i < p.count; i++) {
    const k = key(i);
    const acc = map.get(k) || [0, 0, 0];
    acc[0] += n.getX(i); acc[1] += n.getY(i); acc[2] += n.getZ(i);
    map.set(k, acc);
  }
  for (let i = 0; i < p.count; i++) {
    const a = map.get(key(i));
    const l = Math.hypot(a[0], a[1], a[2]) || 1;
    n.setXYZ(i, a[0] / l, a[1] / l, a[2] / l);
  }
  return g;
}

export const SPHERE_GEO = new THREE.SphereGeometry(1, 28, 20);
export const SMALL_SPHERE_GEO = new THREE.SphereGeometry(1, 14, 10);

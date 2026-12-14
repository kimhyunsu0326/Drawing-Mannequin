// 인체 골격 정의: 관절 목록, 가동 범위, 체형 기본값, 관절 위치 계산
// 좌표계: Y 위쪽, 인형은 +Z 방향을 바라봄, 인형의 왼쪽 = +X

export const IDEAL = {
  m: { height: 178, heads: 8.0, muscle: 40, build: 45, fat: 15 },
  f: { height: 165, heads: 7.5, muscle: 33, build: 44, fat: 23 },
};

export const PART_KEYS = [
  ['head', '머리 크기'], ['neck', '목 길이'], ['torso', '몸통 길이'], ['shoulder', '어깨 너비'],
  ['hip', '골반 너비'], ['upperArm', '위팔 길이'], ['forearm', '아래팔 길이'], ['hand', '손 크기'],
  ['thigh', '허벅지 길이'], ['shin', '종아리 길이'], ['foot', '발 크기'],
];

export const REGIONS = [
  ['neck', '목'], ['chest', '가슴'], ['belly', '배'], ['upperArm', '위팔'],
  ['forearm', '아래팔'], ['thigh', '허벅지'], ['calf', '종아리'], ['hips', '엉덩이'],
];

export const FINE_KEYS = [
  ['deltoid', '삼각근(어깨)'], ['biceps', '이두근'], ['triceps', '삼두근'], ['forearmM', '전완근'],
  ['pecs', '대흉근(가슴)'], ['abs', '복근(배 앞)'], ['obliques', '옆구리'], ['lats', '광배근(등 너비)'],
  ['traps', '승모근'], ['neckT', '목 굵기'], ['glutes', '둔근(엉덩이)'], ['quads', '허벅지 앞'],
  ['hams', '허벅지 뒤'], ['adductor', '허벅지 안쪽'], ['calves', '종아리 근육'], ['shinT', '정강이'],
  ['jaw', '턱'], ['cheek', '광대'], ['handT', '손 두께'], ['footT', '발 두께'], ['breast', '가슴(여성)'],
];

export const DENSITY_KEYS = [['muscle', '근육량'], ['build', '체격'], ['fat', '지방량']];

function mir(lim, side) {
  if (side !== 'R') return lim;
  return { x: lim.x, y: [-lim.y[1], -lim.y[0]], z: [-lim.z[1], -lim.z[0]] };
}

/** 관절 정의 목록 (부모가 자식보다 먼저 나옴) */
export const SPECS = (() => {
  const S = [];
  const J = (name, parent, label, lim, opt = {}) => S.push({ name, parent, label, lim, ...opt });
  const spineLim = { x: [-15, 30], y: [-12, 12], z: [-12, 12] };
  const backLim = { x: [-10, 15], y: [-12, 12], z: [-8, 8] };
  J('root', null, '골반(중심)', null, { group: 'torso' });
  J('waist1', 'root', '허리 1', spineLim, { ikTop: true, group: 'torso' });
  J('waist2', 'waist1', '허리 2', spineLim, { group: 'torso' });
  J('back1', 'waist2', '등 1', backLim, { group: 'torso' });
  J('back2', 'back1', '등 2', backLim, { group: 'torso' });
  J('back3', 'back2', '등 3', backLim, { group: 'torso' });
  J('neck1', 'back3', '목 1', { x: [-30, 30], y: [-35, 35], z: [-20, 20] }, { group: 'head' });
  J('neck2', 'neck1', '목 2', { x: [-25, 25], y: [-40, 40], z: [-15, 15] }, { group: 'head' });
  J('head', 'neck2', '머리', { x: [-20, 20], y: [-15, 15], z: [-10, 10] }, { group: 'head' });
  J('jaw', 'head', '턱', { x: [0, 25], y: [-5, 5], z: [-3, 3] }, { group: 'head' });

  for (const side of ['L', 'R']) {
    const sl = side === 'L' ? '왼쪽' : '오른쪽';
    J('clav' + side, 'back3', sl + ' 쇄골', mir({ x: [-10, 10], y: [-25, 25], z: [-10, 30] }, side), { side, ikTop: true, group: 'arm' });
    J('shoulder' + side, 'clav' + side, sl + ' 어깨', mir({ x: [-180, 60], y: [-90, 90], z: [-30, 180] }, side), { side, group: 'arm' });
    J('elbow' + side, 'shoulder' + side, sl + ' 팔꿈치', mir({ x: [-150, 5], y: [-80, 80], z: [-5, 5] }, side), { side, group: 'arm' });
    J('wrist' + side, 'elbow' + side, sl + ' 손목', mir({ x: [-20, 35], y: [-10, 10], z: [-80, 70] }, side), { side, ikTop: true, group: 'hand' });
    J('thumb1' + side, 'wrist' + side, sl + ' 엄지 1', mir({ x: [-40, 40], y: [-40, 40], z: [-40, 30] }, side), { side, group: 'hand' });
    J('thumb2' + side, 'thumb1' + side, sl + ' 엄지 2', mir({ x: [-60, 10], y: [-10, 10], z: [-30, 10] }, side), { side, group: 'hand' });
    J('thumb3' + side, 'thumb2' + side, sl + ' 엄지 3', mir({ x: [-80, 10], y: [-5, 5], z: [-10, 10] }, side), { side, group: 'hand' });
    for (const [f, fl] of [['index', '검지'], ['middle', '중지'], ['ring', '약지'], ['pinky', '소지']]) {
      J(f + '1' + side, 'wrist' + side, `${sl} ${fl} 1`, mir({ x: [-15, 15], y: [-5, 5], z: [-90, 20] }, side), { side, group: 'hand' });
      J(f + '2' + side, f + '1' + side, `${sl} ${fl} 2`, mir({ x: [-3, 3], y: [-3, 3], z: [-110, 0] }, side), { side, group: 'hand' });
      J(f + '3' + side, f + '2' + side, `${sl} ${fl} 3`, mir({ x: [-3, 3], y: [-3, 3], z: [-80, 5] }, side), { side, group: 'hand' });
    }
    J('hip' + side, 'root', sl + ' 고관절', mir({ x: [-125, 30], y: [-40, 45], z: [-25, 45] }, side), { side, ikTop: true, group: 'leg' });
    J('knee' + side, 'hip' + side, sl + ' 무릎', mir({ x: [0, 150], y: [-10, 10], z: [-3, 3] }, side), { side, group: 'leg' });
    J('ankle' + side, 'knee' + side, sl + ' 발목', mir({ x: [-20, 50], y: [-15, 15], z: [-20, 30] }, side), { side, ikTop: true, group: 'foot' });
    J('btoe1' + side, 'ankle' + side, sl + ' 엄지발가락 1', mir({ x: [-60, 40], y: [-5, 5], z: [-10, 10] }, side), { side, group: 'foot' });
    J('btoe2' + side, 'btoe1' + side, sl + ' 엄지발가락 2', mir({ x: [-5, 60], y: [-3, 3], z: [-3, 3] }, side), { side, group: 'foot' });
    const toeNames = ['둘째', '셋째', '넷째', '새끼'];
    for (let i = 0; i < 4; i++) {
      const t = 'toe' + (i + 2);
      J(t + 'a' + side, 'ankle' + side, `${sl} ${toeNames[i]}발가락 1`, mir({ x: [-50, 40], y: [-5, 5], z: [-10, 10] }, side), { side, group: 'foot' });
      J(t + 'b' + side, t + 'a' + side, `${sl} ${toeNames[i]}발가락 2`, mir({ x: [-5, 60], y: [-3, 3], z: [-3, 3] }, side), { side, group: 'foot' });
      J(t + 'c' + side, t + 'b' + side, `${sl} ${toeNames[i]}발가락 3`, mir({ x: [-5, 50], y: [-3, 3], z: [-3, 3] }, side), { side, group: 'foot' });
    }
  }
  return S;
})();

export const SPEC_MAP = Object.fromEntries(SPECS.map((s) => [s.name, s]));

/** 유연성(0~100)에 따른 가동 범위 (도 단위) */
export function scaledLimits(spec, flex) {
  if (!spec.lim) return null;
  const k = 0.5 + flex / 100; // 0 → 0.5배, 50 → 1배, 100 → 1.5배
  const f = (r) => [Math.max(-179, r[0] * k), Math.min(179, r[1] * k)];
  return { x: f(spec.lim.x), y: f(spec.lim.y), z: f(spec.lim.z) };
}

export function defaultParams(gender) {
  const id = IDEAL[gender];
  const g = { muscle: id.muscle, build: id.build, fat: id.fat };
  return {
    gender,
    height: id.height,
    heads: id.heads,
    parts: Object.fromEntries(PART_KEYS.map(([k]) => [k, 1])),
    density: {
      linked: true,
      global: { ...g },
      regions: Object.fromEntries(REGIONS.map(([k]) => [k, { ...g }])),
    },
    fine: Object.fromEntries(FINE_KEYS.map(([k]) => [k, 1])),
    flex: 50,
    color: 7,
    style: 'seg',
  };
}

/** 체형 수치 → 단위 길이 */
export function computeDims(p) {
  const h = p.height / 100;
  const H = h / p.heads; // 머리 하나 길이
  const B = (h - H) / 7; // 몸 단위 (8등신 기준 머리 길이와 같음)
  const P = p.parts;
  return {
    H, B,
    Hh: H * P.head,
    hs: B * P.hand,
    fs: B * P.foot,
    female: p.gender === 'f',
    P,
  };
}

/** 각 관절의 부모 기준 위치 (미터) */
export function jointOffsets(d) {
  const { B, Hh, hs, fs, female, P } = d;
  const T = B * P.torso;
  const o = {};
  const ankleH = 0.38 * fs;
  const thighL = 1.95 * B * P.thigh;
  const shinL = 1.70 * B * P.shin;
  const hipDrop = 0.15 * T;
  const rootY = ankleH + shinL + thighL + hipDrop;
  o.root = [0, rootY, 0];
  o.waist1 = [0, 0.25 * T, -0.02 * B];
  o.waist2 = [0, 0.38 * T, 0];
  o.back1 = [0, 0.42 * T, 0];
  o.back2 = [0, 0.42 * T, 0];
  o.back3 = [0, 0.42 * T, 0];
  o.neck1 = [0, 0.53 * T, -0.06 * B];
  o.neck2 = [0, 0.24 * B * P.neck, 0.02 * B];
  o.head = [0, 0.20 * B * P.neck, 0.02 * B];
  o.jaw = [0, 0.26 * Hh, -0.02 * Hh];
  const shHalf = (female ? 0.76 : 0.87) * B * P.shoulder;
  const hipHalf = (female ? 0.47 : 0.42) * B * P.hip;
  for (const side of ['L', 'R']) {
    const sx = side === 'L' ? 1 : -1;
    o['clav' + side] = [sx * 0.10 * B, 0.38 * T, 0.10 * B];
    o['shoulder' + side] = [sx * (shHalf - 0.10 * B), 0.0, -0.13 * B];
    o['elbow' + side] = [0, -(female ? 1.42 : 1.47) * B * P.upperArm, 0];
    o['wrist' + side] = [0, -1.24 * B * P.forearm, 0];
    // 엄지
    o['thumb1' + side] = [sx * -0.04 * hs, -0.08 * hs, 0.09 * hs];
    o['thumb2' + side] = [sx * -0.03 * hs, -0.17 * hs, 0.09 * hs];
    o['thumb3' + side] = [0, -0.10 * hs, 0.06 * hs];
    const fingers = {
      index: { base: [0, -0.44, 0.125], len: [0.19, 0.115, 0.08] },
      middle: { base: [0, -0.46, 0.042], len: [0.21, 0.13, 0.085] },
      ring: { base: [0, -0.45, -0.042], len: [0.195, 0.12, 0.08] },
      pinky: { base: [0, -0.41, -0.12], len: [0.15, 0.09, 0.07] },
    };
    for (const [f, v] of Object.entries(fingers)) {
      o[f + '1' + side] = [v.base[0] * hs, v.base[1] * hs, v.base[2] * hs];
      o[f + '2' + side] = [0, -v.len[0] * hs, 0];
      o[f + '3' + side] = [0, -v.len[1] * hs, 0];
    }
    o['hip' + side] = [sx * hipHalf, -hipDrop, 0];
    o['knee' + side] = [0, -thighL, 0.02 * B];
    o['ankle' + side] = [0, -shinL, -0.04 * B];
    const toe = (l) => [0, -0.1 * l * fs, l * fs];
    o['btoe1' + side] = [sx * -0.13 * fs, -0.30 * fs, 0.66 * fs];
    o['btoe2' + side] = toe(0.17);
    const toes = [
      { x: -0.02, y: -0.31, z: 0.64, l: [0.11, 0.06] },
      { x: 0.07, y: -0.32, z: 0.60, l: [0.10, 0.05] },
      { x: 0.15, y: -0.33, z: 0.55, l: [0.09, 0.05] },
      { x: 0.22, y: -0.34, z: 0.49, l: [0.08, 0.04] },
    ];
    toes.forEach((t, i) => {
      const n = 'toe' + (i + 2);
      o[n + 'a' + side] = [sx * t.x * fs, t.y * fs, t.z * fs];
      o[n + 'b' + side] = toe(t.l[0]);
      o[n + 'c' + side] = toe(t.l[1]);
    });
  }
  return o;
}

/** 끝 마디(손가락·발가락 끝)의 길이 벡터 */
export function tipOffsets(d) {
  const { hs, fs } = d;
  const t = {};
  const toe = (l) => [0, -0.1 * l * fs, l * fs];
  for (const side of ['L', 'R']) {
    t['thumb3' + side] = [0, -0.08 * hs, 0.05 * hs];
    t['index3' + side] = [0, -0.08 * hs, 0];
    t['middle3' + side] = [0, -0.09 * hs, 0];
    t['ring3' + side] = [0, -0.08 * hs, 0];
    t['pinky3' + side] = [0, -0.07 * hs, 0];
    t['btoe2' + side] = toe(0.13);
    t['toe2c' + side] = toe(0.05);
    t['toe3c' + side] = toe(0.045);
    t['toe4c' + side] = toe(0.04);
    t['toe5c' + side] = toe(0.035);
  }
  return t;
}

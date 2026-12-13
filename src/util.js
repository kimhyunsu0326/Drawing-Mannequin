export const PALETTE = [
  { name: '빨강', hex: '#e53935' },
  { name: '주황', hex: '#fb8c00' },
  { name: '노랑', hex: '#fdd835' },
  { name: '초록', hex: '#43a047' },
  { name: '파랑', hex: '#1e88e5' },
  { name: '남색', hex: '#283593' },
  { name: '보라', hex: '#8e24aa' },
  { name: '흰색', hex: '#f2f2f2' },
  { name: '검정', hex: '#262626' },
];

let _uidCounter = 0;
export function uid(prefix = 'id') {
  _uidCounter++;
  return prefix + '_' + Date.now().toString(36) + '_' + _uidCounter.toString(36) + Math.floor(Math.random() * 1e6).toString(36);
}

export const deepCopy = (o) => JSON.parse(JSON.stringify(o));
export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const round = (v, d = 1) => Math.round(v * 10 ** d) / 10 ** d;

/** 작은 DOM 생성 도우미 */
export function el(tag, attrs = {}, children = []) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') e.className = v;
    else if (k === 'text') e.textContent = v;
    else if (k === 'html') e.innerHTML = v;
    else if (k.startsWith('on') && typeof v === 'function') e.addEventListener(k.slice(2), v);
    else if (k === 'style' && typeof v === 'object') Object.assign(e.style, v);
    else e.setAttribute(k, v === true ? '' : v);
  }
  for (const c of [].concat(children)) {
    if (c === null || c === undefined || c === false) continue;
    e.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
  }
  return e;
}

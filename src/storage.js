import { Capacitor } from '@capacitor/core';
import { Filesystem, Directory, Encoding } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { uid } from './util.js';

const KEY = 'drawing-mannequin-library-v1';

export class Library {
  constructor() {
    this.data = { poses: [], props: [], scenes: [] };
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) Object.assign(this.data, JSON.parse(raw));
    } catch (e) { /* 저장소를 쓸 수 없으면 빈 상태로 시작 */ }
  }

  save() {
    try {
      localStorage.setItem(KEY, JSON.stringify(this.data));
      return true;
    } catch (e) {
      return false;
    }
  }

  add(kind, name, payload, thumb) {
    const item = { id: uid('lib'), name, date: Date.now(), data: payload };
    if (thumb) item.thumb = thumb;
    this.data[kind].unshift(item);
    return this.save();
  }

  remove(kind, id) {
    this.data[kind] = this.data[kind].filter((i) => i.id !== id);
    this.save();
  }

  rename(kind, id, name) {
    const it = this.data[kind].find((i) => i.id === id);
    if (it) { it.name = name; this.save(); }
  }

  exportJSON() {
    return JSON.stringify({ app: 'drawing-mannequin', version: 1, ...this.data }, null, 1);
  }

  importJSON(text) {
    const obj = JSON.parse(text);
    let n = 0;
    for (const kind of ['poses', 'props', 'scenes']) {
      for (const it of obj[kind] || []) {
        if (!it || !it.data) continue;
        this.data[kind].push({ ...it, id: uid('lib') });
        n++;
      }
    }
    this.save();
    return n;
  }
}

const isNative = () => Capacitor.isNativePlatform && Capacitor.isNativePlatform();

/** 파일 저장: PC는 다운로드, 안드로이드는 문서 폴더 (실패 시 공유) */
export async function saveFile(name, content, mime, isDataUrl = false) {
  if (isNative()) {
    const data = isDataUrl ? content.split(',')[1] : content;
    const opts = { path: 'DrawingMannequin/' + name, data, recursive: true };
    if (!isDataUrl) opts.encoding = Encoding.UTF8;
    try {
      await Filesystem.writeFile({ ...opts, directory: Directory.Documents });
      return '문서/DrawingMannequin 폴더에 저장했어요';
    } catch (e) {
      const r = await Filesystem.writeFile({ ...opts, directory: Directory.Cache });
      await Share.share({ title: name, url: r.uri });
      return '공유 화면에서 저장할 곳을 골라주세요';
    }
  }
  const a = document.createElement('a');
  a.download = name;
  if (isDataUrl) a.href = content;
  else a.href = URL.createObjectURL(new Blob([content], { type: mime }));
  document.body.appendChild(a);
  a.click();
  a.remove();
  if (!isDataUrl) setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  return '파일을 저장했어요';
}

export function openFile(accept = '.json,application/json') {
  return new Promise((resolve) => {
    const inp = document.createElement('input');
    inp.type = 'file';
    inp.accept = accept;
    inp.onchange = () => {
      const f = inp.files && inp.files[0];
      if (!f) return resolve(null);
      const rd = new FileReader();
      rd.onload = () => resolve(String(rd.result));
      rd.onerror = () => resolve(null);
      rd.readAsText(f);
    };
    inp.click();
  });
}

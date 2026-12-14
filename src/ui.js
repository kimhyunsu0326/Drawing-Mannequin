import * as THREE from 'three';
import { el, PALETTE, round, clamp, deepCopy } from './util.js';
import { PART_KEYS, REGIONS, FINE_KEYS, DENSITY_KEYS, SPEC_MAP, defaultParams, IDEAL } from './skeleton.js';
import { PIN_DEFS } from './ik.js';
import { PROP_KINDS, PROP_LABEL, isPoly } from './props.js';
import { saveFile, openFile } from './storage.js';

const $ = (id) => document.getElementById(id);

export class UI {
  constructor(app, lib) {
    this.app = app;
    this.lib = lib;
    this.leftTab = 'add';
    this.mobTab = null;
    this.openState = {};
    this.live = [];
    this.jointSliders = null;

    app.on('selection', () => this.renderRight());
    app.on('mode', () => { this.renderTop(); this.renderManipFloat(); this.renderHint(); this.updateJoy(); this.updateGizmoButtons(); });
    app.on('history', () => this.renderHist());
    app.on('pose', () => this.refreshJoint());
    app.on('settings', () => { if (this.leftTab === 'scene') this.renderLeft(); });
    app.on('prop', () => this.refreshLive());
    app.on('figure', () => this.refreshLive());

    this.checkMobile();
    window.addEventListener('resize', () => this.checkMobile());
    this.renderTop();
    this.renderManipFloat();
    this.renderHist();
    this.renderLeft();
    this.renderRight();
    this.renderHint();
    this.renderNav();
    this.initJoy();
  }

  /* ---------------- 공통 위젯 ---------------- */
  toast(msg) {
    const t = $('toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(this._tt);
    this._tt = setTimeout(() => t.classList.remove('show'), 2200);
  }

  modal(msg, { input = null, ok = '확인', cancel = '취소', danger = false } = {}) {
    return new Promise((resolve) => {
      const box = $('modalBox');
      box.innerHTML = '';
      const inp = input !== null ? el('input', { type: 'text', value: input, maxlength: 40 }) : null;
      const close = (v) => { $('modal').classList.add('hidden'); resolve(v); };
      box.append(
        el('div', { class: 'msg', text: msg }),
        inp,
        el('div', { class: 'btns' }, [
          cancel ? el('button', { class: 'btn', text: cancel, onclick: () => close(input !== null ? null : false) }) : null,
          el('button', { class: 'btn ' + (danger ? 'on' : 'dark'), text: ok, onclick: () => close(inp ? inp.value.trim() || input : true) }),
        ]),
      );
      $('modal').classList.remove('hidden');
      if (inp) { inp.focus(); inp.select(); inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') close(inp.value.trim() || input); }); }
    });
  }

  sec(key, title, children, defOpen = true, cls = 'sec') {
    const open = this.openState[key] ?? defOpen;
    const d = el('details', { class: cls, open: open ? true : null }, [el('summary', { text: title }), el('div', { class: 'sec-body' }, children)]);
    d.addEventListener('toggle', () => { this.openState[key] = d.open; });
    return d;
  }

  /** 슬라이더 + 숫자 입력 */
  slider(label, o) {
    const { min, max, step = 1, get, set, commit, dec = 0 } = o;
    const range = el('input', { type: 'range', min, max, step });
    const num = el('input', { type: 'number', min, max, step });
    const show = (v) => { range.value = v; num.value = round(v, dec); };
    show(get());
    range.addEventListener('input', () => { set(+range.value); num.value = round(+range.value, dec); this.refreshLive(range); });
    range.addEventListener('change', () => commit && commit());
    num.addEventListener('change', () => {
      let v = clamp(+num.value || 0, +min, +max);
      v = round(v, dec);
      set(v); show(v); this.refreshLive(num); commit && commit();
    });
    const row = el('div', { class: 'row' }, [el('label', { text: label }), range, num]);
    const ref = { row, range, num, get, refresh: () => { if (document.activeElement !== range && document.activeElement !== num) show(get()); } };
    this.live.push(ref);
    return row;
  }

  refreshLive(except) {
    for (const r of this.live) if (r.range !== except && r.num !== except) r.refresh();
    if (this._heightLabel) this._heightLabel();
  }

  btns(list) {
    return el('div', { class: 'btns' }, list.filter(Boolean).map((b) => el('button', {
      class: 'btn ' + (b.cls || '') + (b.on ? ' on' : ''), text: b.label, disabled: b.disabled ? true : null, onclick: b.onClick,
    })));
  }

  palette(cur, onPick) {
    return el('div', { class: 'palette' }, PALETTE.map((p, i) => el('button', {
      class: 'swatch' + (i === cur ? ' on' : ''), title: p.name, style: { background: p.hex }, onclick: () => onPick(i),
    })));
  }

  toggle(label, on, onChange) {
    const t = el('div', { class: 'toggle' + (on ? ' on' : '') }, [el('div', { class: 'box' }), el('span', { text: label })]);
    t.addEventListener('click', () => onChange(!t.classList.contains('on')));
    return t;
  }

  /* ---------------- 모바일 ---------------- */
  checkMobile() {
    const m = window.innerWidth < 820;
    if (m !== this.isMobile) {
      this.isMobile = m;
      document.body.classList.toggle('mobile', m);
      this.applyMobTab();
      this.app.resize();
    }
    this.updateJoy();
  }

  renderNav() {
    const nav = $('mobNav');
    nav.innerHTML = '';
    for (const [k, label] of [['add', '추가'], ['scene', '장면'], ['library', '저장소'], ['props', '속성']]) {
      nav.append(el('button', { class: this.mobTab === k ? 'on' : '', text: label, onclick: () => { this.mobTab = this.mobTab === k ? null : k; this.applyMobTab(); this.renderNav(); } }));
    }
  }

  applyMobTab() {
    const L = $('left'), R = $('right');
    L.classList.remove('open'); R.classList.remove('open');
    document.body.classList.toggle('sheet-open', !!this.mobTab && this.isMobile);
    if (!this.isMobile || !this.mobTab) return;
    if (this.mobTab === 'props') R.classList.add('open');
    else { L.classList.add('open'); this.leftTab = this.mobTab; this.renderLeft(); }
  }

  /* ---------------- 상단 바 ---------------- */
  renderTop() {
    const a = this.app;
    const m = $('modeSeg');
    m.innerHTML = '';
    m.append(
      el('button', { class: a.mode === 'edit' ? 'on' : '', text: '편집', onclick: () => a.setMode('edit') }),
      el('button', { class: a.mode === 'camera' ? 'on' : '', text: '카메라', onclick: () => a.setMode('camera') }),
    );
    const s = $('subSeg');
    s.innerHTML = '';
    s.style.display = a.mode === 'edit' ? 'none' : '';
    if (a.mode === 'edit') {
      // 기즈모/드래그 전환은 3D 화면 위 버튼에서
    } else {
      s.append(
        el('button', { class: a.camCtl.mode === 'orbit' ? 'on' : '', text: '피사체 고정', onclick: () => a.setCamMode('orbit') }),
        el('button', { class: a.camCtl.mode === 'free' ? 'on' : '', text: '자유 이동', onclick: () => a.setCamMode('free') }),
      );
    }
  }

  renderManipFloat() {
    const a = this.app;
    const box = $('manipFloat');
    box.innerHTML = '';
    box.classList.toggle('hidden', a.mode !== 'edit');
    box.append(
      el('button', { class: a.manip === 'gizmo' ? 'on' : '', text: '기즈모', onclick: () => { a.setManip('gizmo'); this.toast('기즈모: 부위를 누르면 회전 기즈모가 나타나요'); } }),
      el('button', { class: a.manip === 'drag' ? 'on' : '', text: '드래그', onclick: () => { a.setManip('drag'); this.toast('드래그: 부위를 끌면 관절이 따라와요'); } }),
    );
  }

  renderHist() {
    const a = this.app;
    const h = $('histSeg');
    h.innerHTML = '';
    h.append(
      el('button', { text: '실행취소', disabled: a.canUndo() ? null : true, onclick: () => a.undo() }),
      el('button', { text: '다시실행', disabled: a.canRedo() ? null : true, onclick: () => a.redo() }),
      el('button', { text: '이미지 저장', onclick: () => this.saveImage() }),
    );
  }

  renderHint() {
    const a = this.app;
    let t;
    const touch = this.isTouch();
    if (a.mode === 'camera') {
      if (a.camCtl.mode === 'orbit') t = touch ? '끌어서 선택한 피사체 주위를 회전 · 두 손가락으로 확대/축소' : '드래그: 선택한 피사체 주위 회전 · 휠: 확대/축소';
      else t = touch ? '끌어서 시선 회전 · 조이스틱으로 이동' : '드래그: 시선 회전 · WASD 이동 · Q/E 아래/위 · Shift 빠르게';
    } else if (a.manip === 'gizmo') {
      t = '인형의 부위를 누르면 그 관절의 회전 기즈모가 나타나요';
    } else {
      t = '인형의 부위를 끌면 관절들이 자연스럽게 따라와요 · 골반을 끌면 몸 전체 이동 · 기즈모는 나타나지 않아요';
    }
    $('hint').textContent = t;
  }

  isTouch() { return window.matchMedia && window.matchMedia('(pointer: coarse)').matches; }

  /* ---------------- 조이스틱 ---------------- */
  initJoy() {
    const pad = $('joyPad'), knob = $('joyKnob');
    const cam = this.app.camCtl;
    let id = null;
    const move = (e) => {
      const r = pad.getBoundingClientRect();
      let dx = e.clientX - (r.left + r.width / 2), dy = e.clientY - (r.top + r.height / 2);
      const max = r.width / 2 - 20;
      const d = Math.hypot(dx, dy);
      if (d > max) { dx *= max / d; dy *= max / d; }
      knob.style.transform = `translate(${dx}px, ${dy}px)`;
      cam.joy.x = dx / max;
      cam.joy.y = -dy / max;
    };
    pad.addEventListener('pointerdown', (e) => { id = e.pointerId; pad.setPointerCapture(id); move(e); });
    pad.addEventListener('pointermove', (e) => { if (e.pointerId === id) move(e); });
    const end = () => { id = null; knob.style.transform = ''; cam.joy.x = 0; cam.joy.y = 0; };
    pad.addEventListener('pointerup', end);
    pad.addEventListener('pointercancel', end);
    for (const [bid, v] of [['joyUp', 1], ['joyDown', -1]]) {
      const b = $(bid);
      b.addEventListener('pointerdown', (e) => { b.setPointerCapture(e.pointerId); cam.joy.up = v; b.classList.add('on'); });
      const stop = () => { cam.joy.up = 0; b.classList.remove('on'); };
      b.addEventListener('pointerup', stop);
      b.addEventListener('pointercancel', stop);
    }
  }

  updateJoy() {
    const a = this.app;
    const show = a.mode === 'camera' && a.camCtl.mode === 'free' && (this.isTouch() || this.isMobile);
    $('joy').classList.toggle('hidden', !show);
  }

  updateGizmoButtons() { this.renderRight(); }

  /* ---------------- 왼쪽 패널 ---------------- */
  renderLeft() {
    const tabs = $('leftTabs');
    tabs.innerHTML = '';
    for (const [k, label] of [['add', '추가'], ['scene', '장면'], ['library', '저장소']]) {
      tabs.append(el('button', { class: this.leftTab === k ? 'on' : '', text: label, onclick: () => { this.leftTab = k; this.renderLeft(); } }));
    }
    const body = $('leftBody');
    body.innerHTML = '';
    this.live = this.live.filter((r) => document.body.contains(r.row) && !body.contains(r.row));
    if (this.leftTab === 'add') body.append(...this.addPanel());
    else if (this.leftTab === 'scene') body.append(...this.scenePanel());
    else body.append(...this.libraryPanel());
  }

  addPanel() {
    const a = this.app;
    const done = () => { if (this.isMobile) { this.mobTab = null; this.applyMobTab(); this.renderNav(); } };
    return [
      this.sec('add-fig', '인형', [
        this.btns([
          { label: '남자 인형', cls: 'grid2 dark', onClick: () => { a.addFigure('m'); done(); } },
          { label: '여자 인형', cls: 'grid2 dark', onClick: () => { a.addFigure('f'); done(); } },
        ]),
        el('div', { class: 'note', text: '추가한 인형마다 체형과 포즈를 따로 조절할 수 있어요.' }),
      ]),
      this.sec('add-prop', '소품', [
        this.btns(PROP_KINDS.map(([k, label]) => ({ label, cls: 'grid2', onClick: () => { a.addProp(k); done(); } }))),
        el('div', { class: 'note', text: '소품을 누른 뒤 "모양 편집"을 켜면 꼭짓점이나 지름, 길이를 바꿀 수 있어요.' }),
      ]),
    ];
  }

  scenePanel() {
    const a = this.app;
    const S = a.settings;
    const bg = S.bg, L = S.light;
    const out = [];
    const bgBody = [
      this.btns([['grid', '그리드'], ['gray', '회색'], ['white', '흰색'], ['black', '검은색']].map(([k, label]) => ({
        label, on: bg.mode === k, onClick: () => { bg.mode = k; a.applyBackground(); a.commit(); this.renderLeft(); },
      }))),
    ];
    if (bg.mode === 'grid' || bg.mode === 'gray') {
      bgBody.push(this.slider('배경 밝기', { min: 0, max: 100, get: () => bg.gray, set: (v) => { bg.gray = v; a.applyBackground(); }, commit: () => a.commit() }));
    }
    if (bg.mode === 'grid') {
      bgBody.push(el('div', { class: 'note', text: '그리드 선 색상' }), this.palette(bg.grid, (i) => { bg.grid = i; a.applyBackground(); a.commit(); this.renderLeft(); }));
    }
    out.push(this.sec('bg', '배경', bgBody));
    const la = () => a.applyLight();
    out.push(this.sec('light', '조명과 그림자', [
      this.slider('빛 방향(°)', { min: 0, max: 360, get: () => L.az, set: (v) => { L.az = v; la(); }, commit: () => a.commit() }),
      this.slider('빛 높이(°)', { min: 5, max: 90, get: () => L.el, set: (v) => { L.el = v; la(); }, commit: () => a.commit() }),
      this.slider('빛 세기', { min: 0, max: 6, step: 0.1, dec: 1, get: () => L.intensity, set: (v) => { L.intensity = v; la(); }, commit: () => a.commit() }),
      this.slider('주변광', { min: 0, max: 2, step: 0.05, dec: 2, get: () => L.ambient, set: (v) => { L.ambient = v; la(); }, commit: () => a.commit() }),
      this.toggle('그림자', L.shadow, (v) => { L.shadow = v; la(); a.commit(); this.renderLeft(); }),
      this.slider('그림자 번짐', { min: 0, max: 10, step: 0.5, dec: 1, get: () => L.soft, set: (v) => { L.soft = v; la(); }, commit: () => a.commit() }),
    ]));
    out.push(this.sec('cam', '카메라', [
      this.slider('화각(°)', { min: 15, max: 100, get: () => a.camera.fov, set: (v) => { a.camera.fov = v; a.camera.updateProjectionMatrix(); } }),
      el('div', { class: 'note', text: '화각이 작을수록 원근감이 약해지고(망원), 클수록 강해져요(광각).' }),
      this.btns([{ label: '카메라 초기화', onClick: () => { a.camCtl.reset(); a.camera.fov = 45; a.camera.updateProjectionMatrix(); this.renderLeft(); this.renderTop(); } }]),
    ]));
    out.push(this.sec('scene', '장면', [
      this.btns([
        { label: '현재 장면 저장', cls: 'dark wide', onClick: () => this.saveScene() },
      ]),
      this.btns([
        { label: '새 장면 (모두 지우기)', cls: 'danger wide', onClick: async () => {
          if (await this.modal('지금 장면의 인형과 소품을 모두 지울까요? (실행취소로 되돌릴 수 있어요)', { ok: '지우기', danger: true })) a.newScene();
        } },
      ]),
    ]));
    return out;
  }

  libraryPanel() {
    const a = this.app, lib = this.lib;
    const fmt = (t) => { const d = new Date(t); return `${d.getFullYear()}.${d.getMonth() + 1}.${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
    const list = (kind, onLoad) => {
      const items = lib.data[kind];
      if (!items.length) return [el('div', { class: 'empty', text: '저장된 항목이 없어요.' })];
      return items.map((it) => el('div', { class: 'lib-item' }, [
        it.thumb ? el('img', { src: it.thumb, alt: '' }) : null,
        el('div', { class: 'info' }, [
          el('div', { class: 'name', text: it.name }),
          el('div', { class: 'date', text: fmt(it.date) }),
          this.btns([
            { label: '불러오기', cls: 'dark', onClick: () => onLoad(it) },
            { label: '이름 변경', onClick: async () => { const n = await this.modal('새 이름', { input: it.name }); if (n) { lib.rename(kind, it.id, n); this.renderLeft(); } } },
            { label: '삭제', cls: 'danger', onClick: async () => {
              if (await this.modal(`"${it.name}"을(를) 삭제할까요? 삭제하면 되돌릴 수 없어요.`, { ok: '삭제', danger: true })) { lib.remove(kind, it.id); this.renderLeft(); this.toast('삭제했어요'); }
            } },
          ]),
        ]),
      ]));
    };
    return [
      this.sec('lib-pose', `포즈 (${lib.data.poses.length})`, list('poses', (it) => {
        const f = a.sel.figure;
        if (!f) return this.toast('포즈를 적용할 인형을 먼저 선택해주세요');
        f.setPose(it.data, true);
        a.commit();
        a.emit('pose');
        this.toast('포즈를 적용했어요');
      })),
      this.sec('lib-prop', `소품 (${lib.data.props.length})`, list('props', (it) => { a.addPropFromData(it.data); this.toast('소품을 추가했어요'); })),
      this.sec('lib-scene', `장면 (${lib.data.scenes.length})`, list('scenes', async (it) => {
        if (!(await this.modal(`"${it.name}" 장면을 불러올까요? 지금 장면은 바뀌어요. (실행취소로 되돌릴 수 있어요)`, { ok: '불러오기' }))) return;
        a.load(it.data, { camera: true });
        a.commit();
        this.toast('장면을 불러왔어요');
      })),
      this.sec('lib-file', '파일', [
        el('div', { class: 'note', text: '저장한 포즈·소품·장면 전체를 파일로 백업하거나, 백업 파일에서 가져올 수 있어요.' }),
        this.btns([
          { label: '파일로 내보내기', cls: 'grid2', onClick: async () => {
            const msg = await saveFile(`데생인형-저장소-${Date.now()}.json`, lib.exportJSON(), 'application/json');
            this.toast(msg);
          } },
          { label: '파일에서 가져오기', cls: 'grid2', onClick: async () => {
            const txt = await openFile();
            if (!txt) return;
            try { const n = lib.importJSON(txt); this.toast(`${n}개 항목을 가져왔어요`); this.renderLeft(); } catch (e) { this.toast('파일을 읽을 수 없어요'); }
          } },
        ]),
      ], false),
    ];
  }

  async saveScene() {
    const name = await this.modal('장면 이름', { input: `장면 ${this.lib.data.scenes.length + 1}` });
    if (!name) return;
    const thumb = await this.app.snapshot(200, 'image/jpeg', 0.7);
    const ok = this.lib.add('scenes', name, this.app.serialize(true), thumb);
    this.toast(ok ? '장면을 저장했어요' : '저장 공간이 부족해요');
    if (this.leftTab === 'library') this.renderLeft();
  }

  async saveImage() {
    const url = await this.app.snapshot();
    const d = new Date();
    const name = `데생인형-${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}-${String(d.getHours()).padStart(2, '0')}${String(d.getMinutes()).padStart(2, '0')}${String(d.getSeconds()).padStart(2, '0')}.png`;
    this.toast(await saveFile(name, url, 'image/png', true));
  }

  /* ---------------- 오른쪽 패널 (속성) ---------------- */
  renderRight() {
    const body = $('rightBody');
    const scroll = body.scrollTop;
    body.innerHTML = '';
    this.live = this.live.filter((r) => !body.contains(r.row) && document.body.contains(r.row));
    this.jointSliders = null;
    this._heightLabel = null;
    const a = this.app;
    if (a.sel.figure) body.append(...this.figurePanel(a.sel.figure));
    else if (a.sel.props.length) body.append(...this.propPanel(a.sel.props));
    else body.append(el('div', { class: 'note big-note', html: '인형이나 소품을 눌러 선택하세요.<br><br><b>편집 모드</b>에서 부위를 누르면 관절을 조절할 수 있고, <b>카메라 모드</b>에서는 화면을 끌어 시점을 바꿀 수 있어요.<br><br>단축키: Ctrl+Z 실행취소 · Ctrl+Y 다시실행 · Delete 삭제 · Esc 선택 해제 · T/R/S 이동/회전/크기' }));
    body.scrollTop = scroll;
  }

  figurePanel(fig) {
    const a = this.app;
    const p = fig.params;
    const out = [];
    const edit = (fn) => a.editFigure(fig, fn);
    const commit = () => a.commit();
    out.push(el('div', { class: 'title-line', text: `${p.gender === 'm' ? '남자' : '여자'} 인형` }));

    // 선택한 관절
    const jn = a.sel.joint;
    if (jn) {
      const spec = SPEC_MAP[jn];
      const body = [];
      if (jn === 'root') {
        body.push(this.btns([
          { label: '이동', on: a.rootGizmo === 'translate', onClick: () => a.setRootGizmo('translate') },
          { label: '회전', on: a.rootGizmo === 'rotate', onClick: () => a.setRootGizmo('rotate') },
          { label: '바닥에 세우기', onClick: () => { fig.rootOffset.y = 0; fig.rebuild(); a.commit(); a.emit('pose'); a.updateGizmo(); } },
        ]));
        if (a.manip === 'drag') body.push(el('div', { class: 'note', text: '드래그 모드에서는 골반을 끌어 몸 전체를 옮길 수 있어요. 회전은 기즈모 모드에서 해요.' }));
      } else {
        const lim = fig.limits(jn);
        const refs = [];
        ['x', 'y', 'z'].forEach((ax, i) => {
          const r = this.slider(['앞뒤 굽힘(X)', '비틀기(Y)', '옆 굽힘(Z)'][i], {
            min: Math.floor(lim[ax][0]), max: Math.ceil(lim[ax][1]), step: 1,
            get: () => Math.round(fig.getEulerDeg(jn)[i]),
            set: (v) => { const e = fig.getEulerDeg(jn); e[i] = v; fig.setEulerDeg(jn, e); a.emit('pose'); },
            commit,
          });
          refs.push(this.live[this.live.length - 1]);
          if (lim[ax][1] - lim[ax][0] < 1) r.style.display = 'none';
          body.push(r);
        });
        this.jointSliders = refs;
        body.push(this.btns([
          { label: '이 관절 초기화', onClick: () => { fig.joints[jn].quaternion.identity(); fig.group.updateMatrixWorld(true); a.commit(); a.emit('pose'); } },
          { label: '선택 해제', onClick: () => a.selectFigure(fig, null) },
        ]));
      }
      out.push(this.sec('joint', `선택한 관절: ${spec.label}`, body));
    } else {
      out.push(el('div', { class: 'note', text: a.mode === 'edit' && a.manip === 'gizmo' ? '인형의 부위를 누르면 그 관절이 선택돼요.' : '' }));
    }

    // 기본
    out.push(this.sec('f-basic', '기본', [
      this.btns([
        { label: '남자', on: p.gender === 'm', onClick: () => this.setGender(fig, 'm') },
        { label: '여자', on: p.gender === 'f', onClick: () => this.setGender(fig, 'f') },
      ]),
      el('div', { class: 'note', text: '관절 표현' }),
      this.btns([
        { label: '파츠형', on: (p.style || 'seg') === 'seg', onClick: () => { a.editFigure(fig, (pp) => { pp.style = 'seg'; }, true); this.renderRight(); } },
        { label: '매끈형', on: p.style === 'smooth', onClick: () => { a.editFigure(fig, (pp) => { pp.style = 'smooth'; }, true); this.renderRight(); } },
      ]),
      el('div', { class: 'note', text: '인형 색상' }),
      this.palette(p.color, (i) => { fig.setColor(i); a.commit(); this.renderRight(); }),
      this.slider('유연성', { min: 0, max: 100, get: () => p.flex, set: (v) => { p.flex = v; fig.clampAll(); if (this.jointSliders) this.renderRightSoon(); }, commit }),
      el('div', { class: 'note', text: '유연성이 높을수록 관절이 더 많이 꺾여요. (기본 50)' }),
    ]));

    // 신체 비율
    const hLabel = el('div', { class: 'note' });
    this._heightLabel = () => { hLabel.textContent = `실제 키(포즈 반영): 약 ${Math.round(fig.actualHeight() * 100)}cm`; };
    this._heightLabel();
    out.push(this.sec('f-prop', '신체 비율', [
      this.slider('키(cm)', { min: 30, max: 300, get: () => p.height, set: (v) => edit((pp) => { pp.height = v; }), commit }),
      this.slider('등신', { min: 2, max: 9, step: 0.1, dec: 1, get: () => p.heads, set: (v) => edit((pp) => { pp.heads = v; for (const [k] of PART_KEYS) pp.parts[k] = 1; }), commit }),
      hLabel,
      el('div', { class: 'note', text: '등신을 바꾸면 아래 개별 비율이 한꺼번에 기본값으로 맞춰져요.' }),
      this.sec('f-parts', '개별 비율 (%)', PART_KEYS.map(([k, label]) => this.slider(label, {
        min: 50, max: 150, get: () => Math.round(p.parts[k] * 100), set: (v) => edit((pp) => { pp.parts[k] = v / 100; }), commit,
      })), false, 'sub'),
    ]));

    // 신체 밀도
    const D = p.density;
    const setLinked = (obj, key, v) => {
      obj[key] = v;
      if (!D.linked) return;
      const others = DENSITY_KEYS.map(([k]) => k).filter((k) => k !== key);
      const rest = others.reduce((s, k) => s + obj[k], 0);
      const remain = Math.max(0, 100 - v);
      for (const k of others) obj[k] = round(rest > 0 ? (obj[k] / rest) * remain : remain / others.length, 1);
    };
    const densBody = [
      this.toggle('세 수치 합계 100%로 연동', D.linked, (v) => { D.linked = v; if (v) { setLinked(D.global, 'muscle', D.global.muscle); for (const [r] of REGIONS) D.regions[r] = { ...D.global }; edit(() => {}); } commit(); this.renderRight(); }),
      el('div', { class: 'group-label', text: '전체' }),
      ...DENSITY_KEYS.map(([k, label]) => this.slider(label + '(%)', {
        min: 0, max: 100, step: 0.5, dec: 1, get: () => D.global[k],
        set: (v) => edit(() => { setLinked(D.global, k, v); for (const [r] of REGIONS) D.regions[r] = { ...D.global }; }), commit,
      })),
      el('div', { class: 'note', text: '전체 값을 바꾸면 부위별 값이 모두 같은 값으로 맞춰지고, 그다음 부위별로 따로 조절할 수 있어요.' }),
      this.sec('f-regions', '부위별 세부 조정', REGIONS.flatMap(([r, rl]) => [
        el('div', { class: 'group-label', text: rl }),
        ...DENSITY_KEYS.map(([k, label]) => this.slider(label, {
          min: 0, max: 100, step: 0.5, dec: 1, get: () => D.regions[r][k],
          set: (v) => edit(() => setLinked(D.regions[r], k, v)), commit,
        })),
      ]), false, 'sub'),
      this.sec('f-fine', '극세 조정 (모든 부위, %)', [
        ...FINE_KEYS.filter(([k]) => k !== 'breast' || p.gender === 'f').map(([k, label]) => this.slider(label, {
          min: 50, max: 200, get: () => Math.round(p.fine[k] * 100), set: (v) => edit((pp) => { pp.fine[k] = v / 100; }), commit,
        })),
        this.btns([{ label: '극세 조정 초기화', onClick: () => { edit((pp) => { for (const [k] of FINE_KEYS) pp.fine[k] = 1; }); commit(); this.renderRight(); } }]),
      ], false, 'sub'),
    ];
    out.push(this.sec('f-dens', '신체 밀도', densBody, false));

    // 포즈
    out.push(this.sec('f-pose', '포즈', [
      this.btns([
        { label: '기본 자세', cls: 'grid2', onClick: () => { fig.resetPose(); a.commit(); a.emit('pose'); } },
        { label: 'T 포즈', cls: 'grid2', onClick: () => { fig.tPose(); a.commit(); a.emit('pose'); } },
        { label: '왼쪽 → 오른쪽 대칭', cls: 'grid2', onClick: () => { fig.mirrorPose('L'); a.commit(); a.emit('pose'); } },
        { label: '오른쪽 → 왼쪽 대칭', cls: 'grid2', onClick: () => { fig.mirrorPose('R'); a.commit(); a.emit('pose'); } },
      ]),
      el('div', { class: 'group-label', text: '고정 (드래그 모드)' }),
      ...Object.entries(PIN_DEFS).map(([k, d]) => this.toggle(d.label + ' 고정', !!fig.pins[k], (v) => a.setPin(fig, k, v))),
      el('div', { class: 'note', text: '고정한 손발은 다른 부위를 끌어도 제자리에 남아요.' }),
      this.btns([{ label: '이 포즈 저장', cls: 'dark wide', onClick: async () => {
        const n = await this.modal('포즈 이름', { input: `포즈 ${this.lib.data.poses.length + 1}` });
        if (!n) return;
        this.toast(this.lib.add('poses', n, fig.getPose()) ? '포즈를 저장했어요' : '저장 공간이 부족해요');
        if (this.leftTab === 'library') this.renderLeft();
      } }]),
    ]));

    out.push(this.sec('f-manage', '관리', [
      this.btns([
        { label: '체형 초기화', cls: 'grid2', onClick: async () => {
          if (!(await this.modal('체형을 이상적인 비율로 초기화할까요? (실행취소로 되돌릴 수 있어요)', { ok: '초기화' }))) return;
          fig.resetBody(); fig.clampAll(); a.commit(); a.emit('figure'); this.renderRight();
        } },
        { label: '복제', cls: 'grid2', onClick: () => a.duplicateFigure(fig) },
        { label: '인형 삭제', cls: 'grid2 danger', onClick: () => a.deleteSelection() },
      ]),
    ]));
    return out;
  }

  renderRightSoon() {
    clearTimeout(this._rr);
    this._rr = setTimeout(() => this.renderRight(), 300);
  }

  setGender(fig, g) {
    if (fig.params.gender === g) return;
    this.app.editFigure(fig, (pp) => {
      const np = defaultParams(g);
      np.color = pp.color;
      np.flex = pp.flex;
      np.style = pp.style || 'seg';
      Object.assign(pp, np);
    }, true);
    this.renderRight();
  }

  refreshJoint() {
    if (this.jointSliders) for (const r of this.jointSliders) r.refresh();
    if (this._heightLabel) this._heightLabel();
  }

  propPanel(list) {
    const a = this.app;
    const out = [];
    const commit = () => a.commit();
    if (list.length > 1) {
      out.push(el('div', { class: 'title-line', text: `소품 ${list.length}개 선택됨` }));
      out.push(this.sec('p-multi', '여러 소품', [
        el('div', { class: 'note', text: '합치면 하나의 소품이 되고, 크기·회전·이동만 할 수 있어요. 나중에 분해할 수 있어요.' }),
        this.btns([{ label: '합치기', cls: 'dark wide', onClick: () => a.mergeSelected() }]),
        el('div', { class: 'note', text: '모두 같은 색으로' }),
        this.palette(-1, (i) => a.setPropColor(i)),
        this.toggle('다중 선택 (누를 때마다 추가/제외)', a.multi, (v) => a.setMulti(v)),
        this.btns([
          { label: '선택 해제', cls: 'grid2', onClick: () => a.clearSelection() },
          { label: '모두 삭제', cls: 'grid2 danger', onClick: () => a.deleteSelection() },
        ]),
      ]));
      return out;
    }
    const prop = list[0];
    const d = prop.data;
    out.push(el('div', { class: 'title-line', text: PROP_LABEL[d.kind] }));
    const editable = d.kind !== 'group';
    out.push(this.sec('p-tf', '조작', [
      this.btns([
        { label: '이동', on: !a.shapeEdit && a.propGizmo === 'translate', onClick: () => a.setPropGizmo('translate') },
        { label: '회전', on: !a.shapeEdit && a.propGizmo === 'rotate', onClick: () => a.setPropGizmo('rotate') },
        { label: '크기', on: !a.shapeEdit && a.propGizmo === 'scale', onClick: () => a.setPropGizmo('scale') },
        editable ? { label: '모양 편집', on: a.shapeEdit, onClick: () => a.setShapeEdit(!a.shapeEdit) } : null,
      ]),
      a.shapeEdit ? el('div', { class: 'note', text: isPoly(d.kind) ? '빨간 점(꼭짓점)을 끌어서 모양을 바꿔요.' : d.kind === 'sphere' ? '빨간 점을 끌어서 지름을 바꿔요.' : '위·아래 원의 중심 점은 길이, 가장자리 점은 각 원의 지름을 바꿔요.' }) : null,
      this.slider('크기 배율(%)', { min: 10, max: 500, get: () => Math.round(prop.group.scale.x * 100), set: (v) => { prop.group.scale.setScalar(v / 100); prop.syncTransform(); a._rebuildHandles(); }, commit }),
      this.toggle('다중 선택 (합치기용)', a.multi, (v) => a.setMulti(v)),
      el('div', { class: 'note', text: 'PC에서는 Shift + 클릭으로도 여러 개를 고를 수 있어요.' }),
    ]));
    if (d.kind === 'sphere') {
      out.push(this.sec('p-shape', '모양', [
        this.slider('지름(cm)', { min: 2, max: 300, get: () => Math.round(prop.data.diameter * 100), set: (v) => a.editProp(prop, (dd) => { dd.diameter = v / 100; }), commit }),
      ]));
    } else if (d.kind === 'frustum') {
      out.push(this.sec('p-shape', '모양', [
        this.slider('위 지름(cm)', { min: 0, max: 300, get: () => Math.round(prop.data.top * 100), set: (v) => a.editProp(prop, (dd) => { dd.top = v / 100; }), commit }),
        this.slider('아래 지름(cm)', { min: 0, max: 300, get: () => Math.round(prop.data.bottom * 100), set: (v) => a.editProp(prop, (dd) => { dd.bottom = v / 100; }), commit }),
        this.slider('길이(cm)', { min: 2, max: 400, get: () => Math.round(prop.data.length * 100), set: (v) => a.editProp(prop, (dd) => { dd.length = v / 100; }), commit }),
      ]));
    }
    out.push(this.sec('p-color', '색상', [
      this.palette(d.kind === 'group' ? -1 : d.color, (i) => { a.setPropColor(i); this.renderRight(); }),
    ]));
    out.push(this.sec('p-manage', '관리', [
      this.btns([
        d.kind === 'group' ? { label: '분해', cls: 'grid2 dark', onClick: () => a.splitSelected() } : null,
        { label: '소품 저장', cls: 'grid2', onClick: async () => {
          const n = await this.modal('소품 이름', { input: `${PROP_LABEL[d.kind]} ${this.lib.data.props.length + 1}` });
          if (!n) return;
          const data = prop.serialize();
          this.toast(this.lib.add('props', n, data) ? '소품을 저장했어요' : '저장 공간이 부족해요');
          if (this.leftTab === 'library') this.renderLeft();
        } },
        { label: '복제', cls: 'grid2', onClick: () => a.duplicateProp(prop) },
        { label: '삭제', cls: 'grid2 danger', onClick: () => a.deleteSelection() },
      ]),
    ]));
    return out;
  }
}

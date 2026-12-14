import * as THREE from 'three';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import { Mannequin } from './mannequin.js';
import { CameraController } from './camera.js';
import { buildChain, solveCCD, solvePins, recordAllPins, recordPin } from './ik.js';
import { Prop, newPropData, mergeProps, splitGroup, isPoly } from './props.js';
import { PALETTE, deepCopy, uid } from './util.js';
import { SMALL_SPHERE_GEO } from './geometry.js';

const HISTORY_MAX = 120;

export class App {
  constructor(view) {
    this.view = view;
    this.listeners = {};
    this.figures = [];
    this.props = [];
    this.sel = { figure: null, joint: null, props: [] };
    this.mode = 'edit'; // edit | camera
    this.manip = 'gizmo'; // gizmo | drag
    this.propGizmo = 'translate';
    this.rootGizmo = 'translate';
    this.shapeEdit = false;
    this.multi = false;
    this.settings = {
      bg: { mode: 'grid', gray: 32, grid: 7 },
      light: { az: 35, el: 50, intensity: 2.4, ambient: 0.55, shadow: true, soft: 3 },
    };
    this.history = [];
    this.hIndex = -1;

    this._initRenderer();
    this._initScene();
    this._initGizmo();
    this._initPointer();
    this._initKeys();
    this.applyBackground();
    this.applyLight();

    this.addFigure('m', false);
    this.camCtl.setTarget(new THREE.Vector3(0, 1.0, 0), true);
    this.commit();
    this.clearSelection();

    this._last = performance.now();
    const loop = (t) => {
      const dt = Math.min(0.05, (t - this._last) / 1000);
      this._last = t;
      this.camCtl.update(dt);
      this._updateOverlays();
      this.renderer.render(this.scene, this.camera);
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }

  /* ---------------- 이벤트 ---------------- */
  on(ev, fn) { (this.listeners[ev] ||= []).push(fn); }
  emit(ev, arg) { for (const fn of this.listeners[ev] || []) fn(arg); }

  /* ---------------- 초기화 ---------------- */
  _initRenderer() {
    const r = new THREE.WebGLRenderer({ antialias: true });
    r.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFShadowMap;
    r.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer = r;
    this.view.appendChild(r.domElement);
    r.domElement.style.touchAction = 'none';
    this.camera = new THREE.PerspectiveCamera(45, 1, 0.02, 300);
    this.camCtl = new CameraController(this.camera);
    const ro = new ResizeObserver(() => this.resize());
    ro.observe(this.view);
    this.resize();
  }

  resize() {
    const w = Math.max(1, this.view.clientWidth), h = Math.max(1, this.view.clientHeight);
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  _initScene() {
    const s = new THREE.Scene();
    this.scene = s;
    this.ambient = new THREE.HemisphereLight(0xffffff, 0x6b6b6b, 0.5);
    s.add(this.ambient);
    this.fill = new THREE.DirectionalLight(0xffffff, 0.35);
    s.add(this.fill);
    const key = new THREE.DirectionalLight(0xffffff, 2.4);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    const sc = key.shadow.camera;
    sc.left = -6; sc.right = 6; sc.top = 6; sc.bottom = -6; sc.near = 0.5; sc.far = 40;
    key.shadow.bias = -0.0004;
    key.shadow.normalBias = 0.02;
    s.add(key, key.target);
    this.key = key;
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(80, 80), new THREE.ShadowMaterial({ opacity: 0.3 }));
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    s.add(floor);
    this.floor = floor;
    this.helpers = new THREE.Group(); // 화면 표시용 (이미지 저장 시 숨김)
    s.add(this.helpers);
    const markMat = new THREE.MeshBasicMaterial({ color: 0xd32f2f, depthTest: false, transparent: true, opacity: 0.95 });
    this.marker = new THREE.Mesh(SMALL_SPHERE_GEO, markMat);
    this.marker.renderOrder = 1000;
    this.marker.visible = false;
    this.helpers.add(this.marker);
    this.handleMat = new THREE.MeshBasicMaterial({ color: 0xd32f2f, depthTest: false, transparent: true, opacity: 0.95 });
    this.handleGroup = new THREE.Group();
    this.helpers.add(this.handleGroup);
    this.pinGroup = new THREE.Group();
    this.helpers.add(this.pinGroup);
    this.pinMat = new THREE.MeshBasicMaterial({ color: 0xb8895a, depthTest: false, transparent: true, opacity: 0.9 });
    this.selBox = new THREE.Group();
    this.helpers.add(this.selBox);
  }

  _initGizmo() {
    const tc = new TransformControls(this.camera, this.renderer.domElement);
    this.tc = tc;
    this.tcHelper = tc.getHelper();
    this.scene.add(this.tcHelper);
    tc.addEventListener('objectChange', () => this._onGizmoChange());
    tc.addEventListener('mouseDown', () => { this._tcScaleRef = tc.object ? tc.object.scale.x : 1; });
    tc.addEventListener('mouseUp', () => {
      const f = this.sel.figure;
      if (f) recordAllPins(f);
      this.commit();
    });
  }

  _onGizmoChange() {
    const obj = this.tc.object;
    if (!obj) return;
    const fig = obj.userData.figure;
    if (fig) {
      if (obj.name === 'root') fig.setRootOffsetFromPosition();
      else fig.clampJoint(obj.name);
      fig.group.updateMatrixWorld(true);
      this.emit('pose');
      return;
    }
    const prop = obj.userData.prop;
    if (prop) {
      if (this.tc.mode === 'scale') {
        const s = obj.scale;
        const ref = this._tcScaleRef || 1;
        let best = s.x;
        for (const v of [s.y, s.z]) if (Math.abs(v - ref) > Math.abs(best - ref)) best = v;
        best = Math.max(0.05, best);
        s.setScalar(best);
      }
      prop.syncTransform();
      this.emit('prop');
    }
  }

  /* ---------------- 포인터 ---------------- */
  _initPointer() {
    const dom = this.renderer.domElement;
    this.pointers = new Map();
    this.raycaster = new THREE.Raycaster();
    dom.addEventListener('pointerdown', (e) => this._down(e));
    dom.addEventListener('pointermove', (e) => this._move(e));
    dom.addEventListener('pointerup', (e) => this._up(e));
    dom.addEventListener('pointercancel', (e) => this._up(e, true));
    dom.addEventListener('wheel', (e) => {
      e.preventDefault();
      this.camCtl.zoom(e.deltaY > 0 ? 1.1 : 1 / 1.1);
    }, { passive: false });
    dom.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  _ndc(e) {
    const r = this.renderer.domElement.getBoundingClientRect();
    return new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  }

  _ray(e) {
    this.raycaster.setFromCamera(this._ndc(e), this.camera);
    return this.raycaster.ray;
  }

  _camPlane(point) {
    const n = new THREE.Vector3();
    this.camera.getWorldDirection(n);
    return new THREE.Plane().setFromNormalAndCoplanarPoint(n, point);
  }

  _down(e) {
    if (e.button === 2) return;
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (this.pointers.size === 2) {
      const [a, b] = [...this.pointers.values()];
      this.pinch = Math.hypot(a.x - b.x, a.y - b.y);
      if (this.drag && this.drag.moved && this.drag.type !== 'camera') this.commit();
      this.drag = null;
      return;
    }
    if (this.pointers.size > 2) return;
    const start = { x: e.clientX, y: e.clientY, moved: false };
    if (this.mode === 'camera') {
      this.drag = { type: 'camera', ...start, lx: e.clientX, ly: e.clientY };
      return;
    }
    if (this.tc.object && (this.tc.axis || this.tc.dragging)) return;
    const ray = this._ray(e);
    // 모양 편집 손잡이
    if (this.handleGroup.children.length) {
      const hits = this.raycaster.intersectObjects(this.handleGroup.children, false);
      if (hits.length) {
        const hm = hits[0].object;
        this.drag = { type: 'handle', ...start, prop: hm.userData.prop, hindex: hm.userData.hindex, plane: this._camPlane(hm.getWorldPosition(new THREE.Vector3())) };
        return;
      }
    }
    const pick = [];
    for (const f of this.figures) pick.push(...f.meshes);
    for (const p of this.props) pick.push(...p.meshes());
    const hits = this.raycaster.intersectObjects(pick, false);
    if (!hits.length) {
      this.drag = { type: 'empty', ...start };
      return;
    }
    const hit = hits[0];
    const ud = hit.object.userData;
    if (ud.figure) {
      const fig = ud.figure;
      const joint = ud.joint;
      this.selectFigure(fig, joint);
      if (this.manip === 'drag') {
        if (joint === 'root') {
          const p = fig.root.getWorldPosition(new THREE.Vector3());
          this.drag = { type: 'root', ...start, fig, plane: this._camPlane(hit.point), offset: p.sub(hit.point) };
        } else {
          const j = fig.joints[joint];
          const chain = buildChain(joint);
          const effLocal = j.worldToLocal(hit.point.clone());
          this.drag = { type: 'ik', ...start, fig, chain, effLocal, plane: this._camPlane(hit.point) };
        }
      } else {
        this.drag = { type: 'select', ...start };
      }
      return;
    }
    if (ud.prop) {
      const prop = ud.prop.topProp();
      if (e.shiftKey || this.multi) this.toggleProp(prop);
      else this.selectProp(prop);
      this.drag = { type: 'select', ...start };
    }
  }

  _move(e) {
    if (this.pointers.has(e.pointerId)) this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (this.pointers.size === 2 && this.pinch) {
      const [a, b] = [...this.pointers.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (d > 0) this.camCtl.zoom(this.pinch / d);
      this.pinch = d;
      return;
    }
    const dr = this.drag;
    if (!dr) return;
    if (!dr.moved && Math.hypot(e.clientX - dr.x, e.clientY - dr.y) > 4) dr.moved = true;
    if (!dr.moved) return;
    if (dr.type === 'camera') {
      this.camCtl.rotate(e.clientX - dr.lx, e.clientY - dr.ly);
      dr.lx = e.clientX; dr.ly = e.clientY;
      return;
    }
    const ray = this._ray(e);
    const pt = new THREE.Vector3();
    if (dr.type === 'ik') {
      if (!ray.intersectPlane(dr.plane, pt)) return;
      solveCCD(dr.fig, dr.chain, dr.effLocal, pt);
      solvePins(dr.fig, dr.chain);
      this.emit('pose');
    } else if (dr.type === 'root') {
      if (!ray.intersectPlane(dr.plane, pt)) return;
      dr.fig.root.position.copy(pt.add(dr.offset));
      dr.fig.setRootOffsetFromPosition();
      dr.fig.group.updateMatrixWorld(true);
      solvePins(dr.fig, []);
      this.emit('pose');
    } else if (dr.type === 'handle') {
      const prop = dr.prop;
      const h = prop.handles()[dr.hindex];
      if (!h) return;
      let world;
      if (h.type === 'plane') {
        if (!ray.intersectPlane(dr.plane, pt)) return;
        world = pt;
      } else {
        prop.group.updateMatrixWorld(true);
        const o = prop.group.localToWorld(h.origin.clone());
        const u = h.dir.clone().transformDirection(prop.group.matrixWorld);
        world = closestOnLine(ray, o, u);
      }
      prop.group.updateMatrixWorld(true);
      const local = prop.group.worldToLocal(world.clone());
      prop.dragHandle(h, local);
      this._rebuildHandles();
      this.emit('prop');
    }
  }

  _up(e, cancel = false) {
    this.pointers.delete(e.pointerId);
    if (this.pointers.size < 2) this.pinch = 0;
    const dr = this.drag;
    if (!dr) return;
    if (this.pointers.size > 0) return;
    this.drag = null;
    if (cancel) return;
    if (dr.type === 'empty' && !dr.moved) this.clearSelection();
    if ((dr.type === 'ik' || dr.type === 'root' || dr.type === 'handle') && dr.moved) {
      if (dr.fig) for (const k of Object.keys(dr.fig.pins)) if (dr.fig.pins[k] && dr.type === 'ik') { /* 핀 위치 유지 */ }
      this.commit();
    }
  }

  /* ---------------- 키보드 ---------------- */
  _initKeys() {
    window.addEventListener('keydown', (e) => {
      const tag = (e.target && e.target.tagName) || '';
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      const ctrl = e.ctrlKey || e.metaKey;
      if (ctrl && e.code === 'KeyZ') { e.preventDefault(); e.shiftKey ? this.redo() : this.undo(); return; }
      if (ctrl && e.code === 'KeyY') { e.preventDefault(); this.redo(); return; }
      if (ctrl) return;
      if (this.mode === 'camera' && this.camCtl.mode === 'free') {
        if (['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE', 'ShiftLeft', 'ShiftRight'].includes(e.code)) {
          this.camCtl.keys.add(e.code);
          e.preventDefault();
          return;
        }
      }
      if (e.code === 'Delete' || e.code === 'Backspace') { this.deleteSelection(); return; }
      if (e.code === 'Escape') { this.clearSelection(); return; }
      if (this.mode === 'edit') {
        const m = { KeyT: 'translate', KeyR: 'rotate', KeyS: 'scale' }[e.code];
        if (m) {
          if (this.sel.props.length === 1) this.setPropGizmo(m);
          else if (this.sel.joint === 'root' && m !== 'scale') this.setRootGizmo(m);
        }
      }
    });
    window.addEventListener('keyup', (e) => this.camCtl.keys.delete(e.code));
    window.addEventListener('blur', () => this.camCtl.keys.clear());
  }

  /* ---------------- 모드 ---------------- */
  setMode(m) {
    this.mode = m;
    this.drag = null;
    if (m === 'camera' && this.camCtl.mode === 'orbit') this._followSelection();
    this.updateGizmo();
    this.emit('mode');
  }

  setCamMode(m) {
    this.camCtl.setMode(m);
    if (m === 'orbit') this._followSelection();
    this.emit('mode');
  }

  setManip(m) {
    this.manip = m;
    this.updateGizmo();
    this.emit('mode');
  }

  setPropGizmo(m) { this.propGizmo = m; this.shapeEdit = false; this.updateGizmo(); this.emit('selection'); }
  setRootGizmo(m) { this.rootGizmo = m; this.updateGizmo(); this.emit('selection'); }
  setShapeEdit(on) { this.shapeEdit = on; this.updateGizmo(); this.emit('selection'); }
  setMulti(on) { this.multi = on; this.emit('selection'); }

  _followSelection() {
    const f = this.sel.figure;
    if (f) this.camCtl.setTarget(f.center());
    else if (this.sel.props.length) this.camCtl.setTarget(this.sel.props[0].group.getWorldPosition(new THREE.Vector3()));
  }

  /* ---------------- 선택 ---------------- */
  selectFigure(fig, joint = null) {
    const changed = this.sel.figure !== fig || this.sel.joint !== joint;
    this.sel = { figure: fig, joint, props: [] };
    this.shapeEdit = false;
    this.updateGizmo();
    if (changed) this.emit('selection');
  }

  selectJoint(name) {
    if (!this.sel.figure) return;
    this.sel.joint = name;
    this.updateGizmo();
    this.emit('selection');
  }

  selectProp(prop) {
    this.sel = { figure: null, joint: null, props: [prop] };
    this.shapeEdit = false;
    this.updateGizmo();
    this.emit('selection');
  }

  toggleProp(prop) {
    const list = this.sel.props.slice();
    const i = list.indexOf(prop);
    if (i >= 0) list.splice(i, 1);
    else list.push(prop);
    this.sel = { figure: null, joint: null, props: list };
    this.shapeEdit = false;
    this.updateGizmo();
    this.emit('selection');
  }

  clearSelection() {
    this.sel = { figure: null, joint: null, props: [] };
    this.shapeEdit = false;
    this.updateGizmo();
    this.emit('selection');
  }

  updateGizmo() {
    const tc = this.tc;
    tc.detach();
    const { figure, joint, props } = this.sel;
    if (this.mode === 'edit') {
      if (figure && joint && this.manip === 'gizmo') {
        const obj = figure.joints[joint];
        if (joint === 'root') {
          tc.setMode(this.rootGizmo);
          tc.setSpace(this.rootGizmo === 'translate' ? 'world' : 'local');
        } else {
          tc.setMode('rotate');
          tc.setSpace('local');
        }
        const g = obj.userData.spec.group;
        tc.size = g === 'hand' || g === 'foot' ? 0.55 : 0.85;
        tc.attach(obj);
      } else if (props.length === 1 && !this.shapeEdit) {
        tc.setMode(this.propGizmo);
        tc.setSpace(this.propGizmo === 'translate' ? 'world' : 'local');
        tc.size = 0.85;
        tc.attach(props[0].group);
      }
    }
    this._rebuildHandles();
    this._rebuildPins();
    this._rebuildSelBox();
  }

  _rebuildHandles() {
    const g = this.handleGroup;
    while (g.children.length) g.remove(g.children[0]);
    const p = this.sel.props[0];
    if (this.mode !== 'edit' || !this.shapeEdit || this.sel.props.length !== 1 || p.kind === 'group') return;
    p.group.updateMatrixWorld(true);
    p.handles().forEach((h, i) => {
      const m = new THREE.Mesh(SMALL_SPHERE_GEO, this.handleMat);
      m.position.copy(p.group.localToWorld(h.local.clone()));
      m.renderOrder = 1001;
      m.userData.prop = p;
      m.userData.hindex = i;
      m.scale.setScalar(m.position.distanceTo(this.camera.position) * 0.011);
      g.add(m);
      m.updateMatrixWorld(true);
    });
  }

  _rebuildPins() {
    const g = this.pinGroup;
    while (g.children.length) g.remove(g.children[0]);
    const f = this.sel.figure;
    if (!f) return;
    for (const pin of Object.values(f.pins)) {
      if (!pin) continue;
      const m = new THREE.Mesh(SMALL_SPHERE_GEO, this.pinMat);
      m.position.fromArray(pin.pos);
      m.renderOrder = 999;
      m.userData.pin = true;
      g.add(m);
    }
  }

  _rebuildSelBox() {
    const g = this.selBox;
    while (g.children.length) { const c = g.children[0]; g.remove(c); c.dispose && c.dispose(); }
    for (const p of this.sel.props) {
      const h = new THREE.BoxHelper(p.group, 0xd32f2f);
      h.userData.target = p.group;
      g.add(h);
    }
  }

  _updateOverlays() {
    const camPos = this.camera.position;
    const { figure, joint } = this.sel;
    if (figure && joint && this.mode === 'edit') {
      const p = figure.joints[joint].getWorldPosition(new THREE.Vector3());
      this.marker.position.copy(p);
      this.marker.scale.setScalar(p.distanceTo(camPos) * 0.008);
      this.marker.visible = true;
    } else this.marker.visible = false;
    for (const m of this.handleGroup.children) m.scale.setScalar(m.position.distanceTo(camPos) * 0.011);
    for (const m of this.pinGroup.children) m.scale.setScalar(m.position.distanceTo(camPos) * 0.009);
    for (const h of this.selBox.children) h.update();
  }

  /* ---------------- 인형 ---------------- */
  addFigure(gender, commit = true) {
    const fig = new Mannequin({ gender });
    const n = this.figures.length;
    const x = n === 0 ? 0 : (n % 2 ? 1 : -1) * Math.ceil(n / 2) * 0.8;
    fig.rootOffset.set(x + this.camCtl.target.x * (n ? 1 : 0), 0, this.camCtl.target.z * (n ? 1 : 0));
    fig.rebuild();
    this.figures.push(fig);
    this.scene.add(fig.group);
    this.selectFigure(fig, null);
    if (commit) this.commit();
    return fig;
  }

  duplicateFigure(fig) {
    const d = fig.serialize();
    d.id = uid('fig');
    d.rootOffset[0] += 0.7;
    const f = Mannequin.deserialize(d);
    this.figures.push(f);
    this.scene.add(f.group);
    this.selectFigure(f, null);
    this.commit();
  }

  removeFigure(fig) {
    this.scene.remove(fig.group);
    fig.dispose();
    this.figures = this.figures.filter((f) => f !== fig);
  }

  /** 체형 수치 변경 (UI 슬라이더) */
  editFigure(fig, fn, commit = false) {
    fn(fig.params);
    fig.rebuild();
    fig.clampAll();
    recordAllPins(fig);
    this._rebuildPins();
    if (this.tc.object) this.tc.attach(this.tc.object);
    this.emit('figure');
    if (commit) this.commit();
  }

  setPin(fig, key, on) {
    if (on) recordPin(fig, key);
    else fig.pins[key] = null;
    this._rebuildPins();
    this.commit();
    this.emit('selection');
  }

  /* ---------------- 소품 ---------------- */
  _spawnPoint() {
    const t = this.camCtl.mode === 'orbit' ? this.camCtl.target.clone() : this.camera.position.clone().add(new THREE.Vector3(0, 0, -2).applyQuaternion(this.camera.quaternion));
    // 카메라 쪽(인형 앞)으로 조금 나와서, 옆으로 흩어지게
    const toCam = this.camera.position.clone().sub(t).setY(0);
    if (toCam.lengthSq() < 1e-6) toCam.set(0, 0, 1);
    toCam.normalize();
    const side = new THREE.Vector3(toCam.z, 0, -toCam.x);
    const n = this.props.length;
    const off = ((n % 5) - 2) * 0.45;
    return t.addScaledVector(toCam, 0.9 + Math.floor(n / 5) * 0.5).addScaledVector(side, off).setY(0);
  }

  addProp(kind) {
    const d = newPropData(kind);
    const prop = new Prop(d);
    const p = this._spawnPoint();
    prop.group.position.set(p.x, 0, p.z);
    prop.group.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(prop.group);
    prop.group.position.y = -box.min.y;
    prop.syncTransform();
    this._addPropObj(prop);
    this.selectProp(prop);
    this.commit();
    return prop;
  }

  addPropFromData(data) {
    const d = deepCopy(data);
    reId(d);
    const prop = new Prop(d);
    const p = this._spawnPoint();
    prop.group.position.x = p.x;
    prop.group.position.z = p.z;
    prop.group.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(prop.group);
    prop.group.position.y -= box.min.y;
    prop.syncTransform();
    this._addPropObj(prop);
    this.selectProp(prop);
    this.commit();
  }

  _addPropObj(prop) {
    this.props.push(prop);
    this.scene.add(prop.group);
  }

  removeProp(prop) {
    this.scene.remove(prop.group);
    prop.dispose();
    this.props = this.props.filter((p) => p !== prop);
  }

  duplicateProp(prop) {
    const d = prop.serialize();
    reId(d);
    d.pos[0] += 0.5;
    const p = new Prop(d);
    this._addPropObj(p);
    this.selectProp(p);
    this.commit();
  }

  editProp(prop, fn, commit = false) {
    fn(prop.data);
    prop.build();
    prop.applyTransform();
    this._rebuildHandles();
    this._rebuildSelBox();
    this.emit('prop');
    if (commit) this.commit();
  }

  mergeSelected() {
    const list = this.sel.props;
    if (list.length < 2) return;
    const data = mergeProps(list);
    for (const p of list) this.removeProp(p);
    const g = new Prop(data);
    this._addPropObj(g);
    this.multi = false;
    this.selectProp(g);
    this.commit();
  }

  splitSelected() {
    const g = this.sel.props[0];
    if (!g || g.kind !== 'group') return;
    const datas = splitGroup(g);
    this.removeProp(g);
    const created = datas.map((d) => { const p = new Prop(d); this._addPropObj(p); return p; });
    this.sel = { figure: null, joint: null, props: created };
    this.updateGizmo();
    this.emit('selection');
    this.commit();
  }

  setPropColor(i) {
    for (const p of this.sel.props) p.setColor(i);
    this.commit();
    this.emit('prop');
  }

  deleteSelection() {
    const { figure, props } = this.sel;
    if (figure) this.removeFigure(figure);
    for (const p of props) this.removeProp(p);
    if (figure || props.length) {
      this.clearSelection();
      this.commit();
    }
  }

  /* ---------------- 배경 / 조명 ---------------- */
  applyBackground() {
    const b = this.settings.bg;
    const gray = (v) => {
      const c = Math.round((v / 100) * 255);
      return new THREE.Color(`rgb(${c},${c},${c})`);
    };
    if (b.mode === 'white') this.scene.background = new THREE.Color(0xffffff);
    else if (b.mode === 'black') this.scene.background = new THREE.Color(0x000000);
    else this.scene.background = gray(b.gray);
    if (this.grid) { this.scene.remove(this.grid); this.grid.geometry.dispose(); this.grid.material.dispose(); }
    this.grid = null;
    if (b.mode === 'grid') {
      const col = new THREE.Color(PALETTE[b.grid].hex);
      const g = new THREE.GridHelper(24, 48, col, col);
      g.material.transparent = true;
      g.material.opacity = 0.55;
      g.material.depthWrite = false;
      g.position.y = 0.0005;
      this.grid = g;
      this.scene.add(g);
    }
    this.floor.material.opacity = b.mode === 'white' ? 0.22 : 0.32;
  }

  applyLight() {
    const L = this.settings.light;
    const az = (L.az * Math.PI) / 180, el = (L.el * Math.PI) / 180;
    const c = new THREE.Vector3(0, 0.9, 0);
    const dir = new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el));
    this.key.position.copy(c).addScaledVector(dir, 12);
    this.key.target.position.copy(c);
    this.key.target.updateMatrixWorld();
    this.key.intensity = L.intensity;
    this.key.castShadow = L.shadow;
    this.key.shadow.radius = L.soft;
    this.ambient.intensity = L.ambient;
    this.fill.position.copy(c).addScaledVector(new THREE.Vector3(-dir.x, 0.4, -dir.z), 10);
  }

  /* ---------------- 직렬화 / 기록 ---------------- */
  serialize(withCamera = true) {
    const s = {
      app: 'drawing-mannequin',
      version: 1,
      figures: this.figures.map((f) => f.serialize()),
      props: this.props.map((p) => p.serialize()),
      settings: deepCopy(this.settings),
    };
    if (withCamera) s.camera = this.camCtl.serialize();
    return s;
  }

  load(state, { camera = false, keepSelection = false } = {}) {
    const selFig = this.sel.figure && this.sel.figure.id;
    const selJoint = this.sel.joint;
    const selProps = this.sel.props.map((p) => p.id);
    for (const f of this.figures) { this.scene.remove(f.group); f.dispose(); }
    for (const p of this.props) { this.scene.remove(p.group); p.dispose(); }
    this.figures = (state.figures || []).map((d) => Mannequin.deserialize(d));
    this.props = (state.props || []).map((d) => new Prop(d));
    for (const f of this.figures) this.scene.add(f.group);
    for (const p of this.props) this.scene.add(p.group);
    if (state.settings) {
      this.settings = deepCopy(state.settings);
      this.applyBackground();
      this.applyLight();
    }
    if (camera && state.camera) this.camCtl.load(state.camera);
    if (keepSelection) {
      const f = this.figures.find((x) => x.id === selFig);
      const ps = this.props.filter((p) => selProps.includes(p.id));
      this.sel = { figure: f || null, joint: f ? selJoint : null, props: f ? [] : ps };
    } else {
      this.sel = { figure: null, joint: null, props: [] };
    }
    this.shapeEdit = false;
    this.updateGizmo();
    this.emit('selection');
    this.emit('settings');
    this.emit('mode');
  }

  commit() {
    const snap = JSON.stringify(this.serialize(false));
    if (this.history[this.hIndex] === snap) return;
    this.history = this.history.slice(0, this.hIndex + 1);
    this.history.push(snap);
    if (this.history.length > HISTORY_MAX) this.history.shift();
    this.hIndex = this.history.length - 1;
    this.emit('history');
  }

  canUndo() { return this.hIndex > 0; }
  canRedo() { return this.hIndex < this.history.length - 1; }

  undo() {
    if (!this.canUndo()) return;
    this.hIndex--;
    this.load(JSON.parse(this.history[this.hIndex]), { keepSelection: true });
    this.emit('history');
  }

  redo() {
    if (!this.canRedo()) return;
    this.hIndex++;
    this.load(JSON.parse(this.history[this.hIndex]), { keepSelection: true });
    this.emit('history');
  }

  newScene() {
    this.load({ figures: [], props: [], settings: this.settings });
    this.commit();
  }

  /* ---------------- 이미지 ---------------- */
  snapshot(width = 0, type = 'image/png', quality = 0.9) {
    const hidden = [this.helpers.visible, this.tcHelper.visible];
    this.helpers.visible = false;
    this.tcHelper.visible = false;
    this.renderer.render(this.scene, this.camera);
    let url = this.renderer.domElement.toDataURL('image/png');
    this.helpers.visible = hidden[0];
    this.tcHelper.visible = hidden[1];
    if (!width) return Promise.resolve(url);
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => {
        const c = document.createElement('canvas');
        c.width = width;
        c.height = Math.round((img.height / img.width) * width);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        resolve(c.toDataURL(type, quality));
      };
      img.onerror = () => resolve(null);
      img.src = url;
    });
  }
}

function reId(d) {
  d.id = uid('prop');
  if (d.children) d.children.forEach(reId);
}

/** 광선과 직선 사이 가장 가까운 직선 위의 점 */
function closestOnLine(ray, o, u) {
  const w0 = o.clone().sub(ray.origin);
  const a = u.dot(u), b = u.dot(ray.direction), c = ray.direction.dot(ray.direction);
  const d = u.dot(w0), e = ray.direction.dot(w0);
  const den = a * c - b * b;
  const s = Math.abs(den) < 1e-8 ? 0 : (b * e - c * d) / den;
  return o.clone().addScaledVector(u, s);
}

export { isPoly };

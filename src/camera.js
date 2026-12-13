import * as THREE from 'three';

/** 카메라 조작: 피사체 고정 회전(orbit) / 자유 이동(free) */
export class CameraController {
  constructor(camera) {
    this.camera = camera;
    this.mode = 'orbit';
    this.target = new THREE.Vector3(0, 1.0, 0);
    this.desiredTarget = this.target.clone();
    this.r = 4.2;
    this.theta = 0.35;
    this.phi = 1.32;
    this.yaw = 0;
    this.pitch = 0;
    this.keys = new Set();
    this.joy = { x: 0, y: 0, up: 0 };
    this.apply();
  }

  reset() {
    this.mode = 'orbit';
    this.desiredTarget.set(0, 1.0, 0);
    this.target.copy(this.desiredTarget);
    this.r = 4.2; this.theta = 0.35; this.phi = 1.32;
    this.apply();
  }

  setMode(m) {
    if (m === this.mode) return;
    const cam = this.camera;
    if (m === 'free') {
      const dir = new THREE.Vector3();
      cam.getWorldDirection(dir);
      this.yaw = Math.atan2(-dir.x, -dir.z);
      this.pitch = Math.asin(THREE.MathUtils.clamp(dir.y, -1, 1));
    } else {
      this.fromPosition(cam.position);
    }
    this.mode = m;
    this.apply();
  }

  fromPosition(pos) {
    const off = pos.clone().sub(this.target);
    this.r = Math.max(0.2, off.length());
    this.phi = Math.acos(THREE.MathUtils.clamp(off.y / this.r, -1, 1));
    this.theta = Math.atan2(off.x, off.z);
  }

  setTarget(v, instant = false) {
    this.desiredTarget.copy(v);
    if (instant) { this.target.copy(v); this.apply(); }
  }

  rotate(dx, dy) {
    if (this.mode === 'orbit') {
      this.theta -= dx * 0.006;
      this.phi = THREE.MathUtils.clamp(this.phi - dy * 0.006, 0.05, Math.PI - 0.05);
    } else {
      this.yaw -= dx * 0.004;
      this.pitch = THREE.MathUtils.clamp(this.pitch - dy * 0.004, -1.5, 1.5);
    }
    this.apply();
  }

  zoom(factor) {
    if (this.mode === 'orbit') {
      this.r = THREE.MathUtils.clamp(this.r * factor, 0.15, 60);
    } else {
      const dir = new THREE.Vector3();
      this.camera.getWorldDirection(dir);
      this.camera.position.addScaledVector(dir, (1 - factor) * 3);
    }
    this.apply();
  }

  update(dt) {
    if (this.mode === 'orbit') {
      if (this.target.distanceToSquared(this.desiredTarget) > 1e-8) {
        this.target.lerp(this.desiredTarget, Math.min(1, dt * 8));
        this.apply();
      }
      return;
    }
    const k = this.keys;
    let fx = (k.has('KeyD') ? 1 : 0) - (k.has('KeyA') ? 1 : 0) + this.joy.x;
    let fz = (k.has('KeyW') ? 1 : 0) - (k.has('KeyS') ? 1 : 0) + this.joy.y;
    let fy = (k.has('KeyE') ? 1 : 0) - (k.has('KeyQ') ? 1 : 0) + this.joy.up;
    if (!fx && !fz && !fy) return;
    const speed = (k.has('ShiftLeft') || k.has('ShiftRight') ? 4 : 1.6) * dt;
    const fwd = new THREE.Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    const right = new THREE.Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    this.camera.position.addScaledVector(fwd, fz * speed).addScaledVector(right, fx * speed);
    this.camera.position.y += fy * speed;
    this.apply();
  }

  apply() {
    const cam = this.camera;
    if (this.mode === 'orbit') {
      const s = Math.sin(this.phi);
      cam.position.set(
        this.target.x + this.r * s * Math.sin(this.theta),
        this.target.y + this.r * Math.cos(this.phi),
        this.target.z + this.r * s * Math.cos(this.theta),
      );
      cam.lookAt(this.target);
    } else {
      const dir = new THREE.Vector3(
        -Math.sin(this.yaw) * Math.cos(this.pitch),
        Math.sin(this.pitch),
        -Math.cos(this.yaw) * Math.cos(this.pitch),
      );
      cam.lookAt(cam.position.clone().add(dir));
    }
    cam.updateMatrixWorld();
  }

  serialize() {
    return { mode: this.mode, pos: this.camera.position.toArray(), target: this.target.toArray(), yaw: this.yaw, pitch: this.pitch, fov: this.camera.fov };
  }

  load(s) {
    if (!s) return;
    this.camera.fov = s.fov || 45;
    this.camera.updateProjectionMatrix();
    this.target.fromArray(s.target);
    this.desiredTarget.copy(this.target);
    this.camera.position.fromArray(s.pos);
    this.mode = s.mode;
    if (s.mode === 'orbit') this.fromPosition(this.camera.position);
    else { this.yaw = s.yaw; this.pitch = s.pitch; }
    this.apply();
  }
}

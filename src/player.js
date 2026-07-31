import * as THREE from 'three';
import { isSolid, isLiquid } from './blocks.js';
import { HEIGHT } from './world.js';

// Axis-aligned player box (in blocks). Eyes near the top of the box.
const WIDTH = 0.6;
const PLAYER_HEIGHT = 1.8;
const EYE = 1.62;
const HALF = WIDTH / 2;

const GRAVITY = 28;
const MOVE_SPEED = 5.2;
const SPRINT_SPEED = 8.4;
const JUMP_SPEED = 9.2;
const SWIM_SPEED = 3.6;
const REACH = 6;

export class Player {
  constructor(camera, world) {
    this.camera = camera;
    this.world = world;
    this.position = new THREE.Vector3();
    this.velocity = new THREE.Vector3();
    this.yaw = 0;
    this.pitch = 0;
    this.onGround = false;
    this.inWater = false;
    this.keys = new Set();
  }

  spawn() {
    const y = this.world.surfaceY(8, 8);
    this.position.set(8.5, y + 2, 8.5);
    this.velocity.set(0, 0, 0);
    this.syncCamera();
  }

  syncCamera() {
    this.camera.position.set(this.position.x, this.position.y + EYE, this.position.z);
    this.camera.rotation.order = 'YXZ';
    this.camera.rotation.set(this.pitch, this.yaw, 0);
  }

  onMouseMove(dx, dy) {
    const sensitivity = 0.0022;
    this.yaw -= dx * sensitivity;
    this.pitch -= dy * sensitivity;
    const limit = Math.PI / 2 - 0.01;
    this.pitch = Math.max(-limit, Math.min(limit, this.pitch));
  }

  collides(px, py, pz) {
    const minX = Math.floor(px - HALF);
    const maxX = Math.floor(px + HALF);
    const minY = Math.floor(py);
    const maxY = Math.floor(py + PLAYER_HEIGHT);
    const minZ = Math.floor(pz - HALF);
    const maxZ = Math.floor(pz + HALF);
    for (let y = minY; y <= maxY; y++) {
      for (let z = minZ; z <= maxZ; z++) {
        for (let x = minX; x <= maxX; x++) {
          if (isSolid(this.world.getBlock(x, y, z))) return true;
        }
      }
    }
    return false;
  }

  isInWater() {
    const x = Math.floor(this.position.x);
    const z = Math.floor(this.position.z);
    return (
      isLiquid(this.world.getBlock(x, Math.floor(this.position.y + 0.9), z)) ||
      isLiquid(this.world.getBlock(x, Math.floor(this.position.y), z))
    );
  }

  update(dt) {
    this.inWater = this.isInWater();

    const forward = new THREE.Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    const right = new THREE.Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw));

    const wish = new THREE.Vector3();
    if (this.keys.has('KeyW')) wish.add(forward);
    if (this.keys.has('KeyS')) wish.sub(forward);
    if (this.keys.has('KeyD')) wish.add(right);
    if (this.keys.has('KeyA')) wish.sub(right);

    const sprinting = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');
    let speed = sprinting ? SPRINT_SPEED : MOVE_SPEED;
    if (this.inWater) speed = SWIM_SPEED;
    if (wish.lengthSq() > 0) wish.normalize().multiplyScalar(speed);

    this.velocity.x = wish.x;
    this.velocity.z = wish.z;

    if (this.inWater) {
      // Buoyant, slow sink; Space swims up.
      this.velocity.y -= GRAVITY * 0.18 * dt;
      this.velocity.y = Math.max(this.velocity.y, -2.5);
      if (this.keys.has('Space')) this.velocity.y = SWIM_SPEED;
    } else {
      this.velocity.y -= GRAVITY * dt;
      if (this.keys.has('Space') && this.onGround) {
        this.velocity.y = JUMP_SPEED;
        this.onGround = false;
      }
    }

    this.moveAxis('x', this.velocity.x * dt);
    this.moveAxis('z', this.velocity.z * dt);
    this.moveAxis('y', this.velocity.y * dt);

    if (this.position.y < -20) this.spawn();

    this.syncCamera();
  }

  moveAxis(axis, amount) {
    if (amount === 0) return;
    const next = this.position.clone();
    next[axis] += amount;
    if (this.collides(next.x, next.y, next.z)) {
      if (axis === 'y') {
        if (amount < 0) this.onGround = true;
        this.velocity.y = 0;
      }
      return;
    }
    this.position[axis] = next[axis];
    if (axis === 'y' && amount < 0) this.onGround = false;
  }

  // DDA voxel raycast from the camera. Returns { hit, place } block coords.
  raycast() {
    const origin = this.camera.position.clone();
    const dir = new THREE.Vector3(0, 0, -1).applyEuler(this.camera.rotation).normalize();

    let x = Math.floor(origin.x);
    let y = Math.floor(origin.y);
    let z = Math.floor(origin.z);

    const stepX = Math.sign(dir.x);
    const stepY = Math.sign(dir.y);
    const stepZ = Math.sign(dir.z);

    const tDeltaX = dir.x !== 0 ? Math.abs(1 / dir.x) : Infinity;
    const tDeltaY = dir.y !== 0 ? Math.abs(1 / dir.y) : Infinity;
    const tDeltaZ = dir.z !== 0 ? Math.abs(1 / dir.z) : Infinity;

    const boundary = (o, d) => (d > 0 ? Math.floor(o) + 1 - o : o - Math.floor(o));
    let tMaxX = dir.x !== 0 ? boundary(origin.x, dir.x) * tDeltaX : Infinity;
    let tMaxY = dir.y !== 0 ? boundary(origin.y, dir.y) * tDeltaY : Infinity;
    let tMaxZ = dir.z !== 0 ? boundary(origin.z, dir.z) * tDeltaZ : Infinity;

    let prevX = x;
    let prevY = y;
    let prevZ = z;
    let t = 0;

    while (t <= REACH) {
      if (y >= 0 && y < HEIGHT && isSolid(this.world.getBlock(x, y, z))) {
        return { hit: { x, y, z }, place: { x: prevX, y: prevY, z: prevZ } };
      }
      prevX = x;
      prevY = y;
      prevZ = z;
      if (tMaxX < tMaxY && tMaxX < tMaxZ) {
        x += stepX;
        t = tMaxX;
        tMaxX += tDeltaX;
      } else if (tMaxY < tMaxZ) {
        y += stepY;
        t = tMaxY;
        tMaxY += tDeltaY;
      } else {
        z += stepZ;
        t = tMaxZ;
        tMaxZ += tDeltaZ;
      }
    }
    return null;
  }

  wouldOverlapPlayer(x, y, z) {
    const minX = Math.floor(this.position.x - HALF);
    const maxX = Math.floor(this.position.x + HALF);
    const minY = Math.floor(this.position.y);
    const maxY = Math.floor(this.position.y + PLAYER_HEIGHT);
    const minZ = Math.floor(this.position.z - HALF);
    const maxZ = Math.floor(this.position.z + HALF);
    return x >= minX && x <= maxX && y >= minY && y <= maxY && z >= minZ && z <= maxZ;
  }
}

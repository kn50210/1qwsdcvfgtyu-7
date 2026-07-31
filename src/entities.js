import * as THREE from 'three';

const COIN_TARGET = 14; // coins kept alive near the player
const COIN_RADIUS = 40;
const CRITTER_TARGET = 8;
const CRITTER_RADIUS = 34;

export class Entities {
  constructor(scene, world) {
    this.scene = scene;
    this.world = world;
    this.coins = [];
    this.critters = [];
    this.meteors = [];
    this.collected = 0;
    this.onCollect = null;

    // Shared geometry/materials for cheap instancing-by-clone.
    this.coinGeo = new THREE.OctahedronGeometry(0.35);
    this.coinMat = new THREE.MeshStandardMaterial({
      color: 0xffd23f,
      emissive: 0x6b4d00,
      emissiveIntensity: 0.6,
      metalness: 0.5,
      roughness: 0.35,
    });

    this.critterGeo = new THREE.BoxGeometry(0.7, 0.7, 1.0);
    this.critterMats = [0x8b5a2b, 0xd98c5f, 0x556b2f, 0x9a9a9a, 0xcf5f5f].map(
      (c) => new THREE.MeshLambertMaterial({ color: c }),
    );

    this.meteorGeo = new THREE.SphereGeometry(0.8, 8, 8);
    this.meteorMat = new THREE.MeshBasicMaterial({ color: 0xfff1a0, fog: false });
  }

  // --- Coins -----------------------------------------------------------------
  spawnCoin(px, pz) {
    const angle = Math.random() * Math.PI * 2;
    const dist = 6 + Math.random() * COIN_RADIUS;
    const x = Math.floor(px + Math.cos(angle) * dist);
    const z = Math.floor(pz + Math.sin(angle) * dist);
    const y = this.world.surfaceY(x, z) + 1;
    const mesh = new THREE.Mesh(this.coinGeo, this.coinMat);
    mesh.position.set(x + 0.5, y + 0.6, z + 0.5);
    mesh.userData = { baseY: y + 0.6, phase: Math.random() * Math.PI * 2 };
    this.scene.add(mesh);
    this.coins.push(mesh);
  }

  spawnCoinBurst(n, playerPos) {
    for (let i = 0; i < n; i++) this.spawnCoin(playerPos.x, playerPos.z);
  }

  // --- Critters --------------------------------------------------------------
  spawnCritter(px, pz) {
    const angle = Math.random() * Math.PI * 2;
    const dist = 8 + Math.random() * CRITTER_RADIUS;
    const x = px + Math.cos(angle) * dist;
    const z = pz + Math.sin(angle) * dist;
    const y = this.world.surfaceY(Math.floor(x), Math.floor(z)) + 1;
    const mat = this.critterMats[(Math.random() * this.critterMats.length) | 0];
    const mesh = new THREE.Mesh(this.critterGeo, mat);
    mesh.position.set(x, y + 0.35, z);
    mesh.userData = {
      heading: Math.random() * Math.PI * 2,
      turnTimer: 1 + Math.random() * 3,
      hop: Math.random() * Math.PI * 2,
    };
    this.scene.add(mesh);
    this.critters.push(mesh);
  }

  // --- Meteor shower ---------------------------------------------------------
  startMeteorShower(playerPos, count = 18) {
    for (let i = 0; i < count; i++) {
      const mesh = new THREE.Mesh(this.meteorGeo, this.meteorMat);
      const start = new THREE.Vector3(
        playerPos.x + (Math.random() - 0.5) * 160,
        90 + Math.random() * 40,
        playerPos.z + (Math.random() - 0.5) * 160,
      );
      mesh.position.copy(start);
      mesh.userData = {
        vel: new THREE.Vector3(-6 - Math.random() * 6, -22 - Math.random() * 10, -4 + Math.random() * 8),
        life: 4 + Math.random() * 2,
        delay: Math.random() * 3,
      };
      mesh.visible = false;
      this.scene.add(mesh);
      this.meteors.push(mesh);
    }
  }

  // --- Update ----------------------------------------------------------------
  update(dt, playerPos) {
    // Maintain populations near the player.
    this.coins = this.coins.filter((c) => {
      if (Math.hypot(c.position.x - playerPos.x, c.position.z - playerPos.z) > COIN_RADIUS + 24) {
        this.scene.remove(c);
        return false;
      }
      return true;
    });
    while (this.coins.length < COIN_TARGET) this.spawnCoin(playerPos.x, playerPos.z);

    this.critters = this.critters.filter((c) => {
      if (Math.hypot(c.position.x - playerPos.x, c.position.z - playerPos.z) > CRITTER_RADIUS + 22) {
        this.scene.remove(c);
        return false;
      }
      return true;
    });
    while (this.critters.length < CRITTER_TARGET) this.spawnCritter(playerPos.x, playerPos.z);

    // Animate + collect coins.
    const t = performance.now() / 1000;
    for (const coin of this.coins) {
      coin.rotation.y += dt * 2.4;
      coin.position.y = coin.userData.baseY + Math.sin(t * 2 + coin.userData.phase) * 0.12;
      const d = Math.hypot(coin.position.x - playerPos.x, coin.position.z - playerPos.z);
      const dy = Math.abs(coin.position.y - (playerPos.y + 0.9));
      if (d < 1.3 && dy < 2.0) {
        this.scene.remove(coin);
        coin._collected = true;
        this.collected++;
        if (this.onCollect) this.onCollect(this.collected);
      }
    }
    this.coins = this.coins.filter((c) => !c._collected);

    // Wander critters.
    for (const critter of this.critters) {
      const u = critter.userData;
      u.turnTimer -= dt;
      if (u.turnTimer <= 0) {
        u.heading += (Math.random() - 0.5) * Math.PI;
        u.turnTimer = 1 + Math.random() * 3;
      }
      const speed = 1.6;
      critter.position.x += Math.cos(u.heading) * speed * dt;
      critter.position.z += Math.sin(u.heading) * speed * dt;
      const groundY = this.world.surfaceY(Math.floor(critter.position.x), Math.floor(critter.position.z)) + 1;
      u.hop += dt * 6;
      critter.position.y = groundY + 0.35 + Math.max(0, Math.sin(u.hop)) * 0.25;
      critter.rotation.y = -u.heading + Math.PI / 2;
    }

    // Meteors.
    if (this.meteors.length) {
      for (const m of this.meteors) {
        if (m.userData.delay > 0) {
          m.userData.delay -= dt;
          continue;
        }
        m.visible = true;
        m.position.addScaledVector(m.userData.vel, dt);
        m.userData.life -= dt;
      }
      this.meteors = this.meteors.filter((m) => {
        if (m.userData.life <= 0 || m.position.y < 0) {
          this.scene.remove(m);
          return false;
        }
        return true;
      });
    }
  }
}

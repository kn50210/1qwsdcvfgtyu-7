import * as THREE from 'three';

// Length of a full day/night cycle, in seconds.
const DAY_LENGTH = 150;

const DAY_SKY = new THREE.Color(0x87ceeb);
const NIGHT_SKY = new THREE.Color(0x0b1026);
const SUNSET_SKY = new THREE.Color(0xff9a52);

export class Environment {
  constructor(scene) {
    this.scene = scene;
    this.time = 0.28; // start mid-morning
    this.phase = '';

    this.ambient = new THREE.AmbientLight(0xffffff, 0.5);
    this.hemi = new THREE.HemisphereLight(0xbfd9ff, 0x4a5a35, 0.5);
    this.sun = new THREE.DirectionalLight(0xffffff, 1.0);
    scene.add(this.ambient, this.hemi, this.sun);

    this.skyColor = DAY_SKY.clone();
    scene.background = this.skyColor;
    // Fog is tuned to the streaming radius so distant chunk pop-in stays hidden.
    scene.fog = new THREE.Fog(this.skyColor.clone(), 45, 108);

    // Sun & moon billboards.
    this.sunMesh = new THREE.Mesh(
      new THREE.SphereGeometry(8, 16, 16),
      new THREE.MeshBasicMaterial({ color: 0xfff2b0, fog: false }),
    );
    this.moonMesh = new THREE.Mesh(
      new THREE.SphereGeometry(6, 16, 16),
      new THREE.MeshBasicMaterial({ color: 0xdfe7ff, fog: false }),
    );
    scene.add(this.sunMesh, this.moonMesh);

    // Star field (fades in at night).
    const starGeo = new THREE.BufferGeometry();
    const starCount = 800;
    const pts = new Float32Array(starCount * 3);
    for (let i = 0; i < starCount; i++) {
      const v = new THREE.Vector3().randomDirection().multiplyScalar(260);
      pts[i * 3] = v.x;
      pts[i * 3 + 1] = Math.abs(v.y) * 0.9 + 20;
      pts[i * 3 + 2] = v.z;
    }
    starGeo.setAttribute('position', new THREE.BufferAttribute(pts, 3));
    this.stars = new THREE.Points(
      starGeo,
      new THREE.PointsMaterial({ color: 0xffffff, size: 1.6, sizeAttenuation: false, transparent: true, opacity: 0, fog: false }),
    );
    scene.add(this.stars);

    // Clouds: a handful of flat white quads drifting overhead.
    this.clouds = new THREE.Group();
    const cloudMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.75, depthWrite: false, fog: true });
    for (let i = 0; i < 24; i++) {
      const w = 12 + Math.random() * 24;
      const d = 10 + Math.random() * 18;
      const cloud = new THREE.Mesh(new THREE.PlaneGeometry(w, d), cloudMat);
      cloud.rotation.x = -Math.PI / 2;
      cloud.position.set((Math.random() - 0.5) * 320, 70 + Math.random() * 20, (Math.random() - 0.5) * 320);
      this.clouds.add(cloud);
    }
    scene.add(this.clouds);
  }

  // 0..1 through the day. 0.25 = sunrise, 0.5 = noon, 0.75 = sunset, 0 = midnight.
  update(dt, playerPos) {
    this.time = (this.time + dt / DAY_LENGTH) % 1;
    const angle = this.time * Math.PI * 2;

    // Daylight: 1 at noon, 0 at night.
    const daylight = Math.max(0, Math.sin(angle - Math.PI / 2) * 0.5 + 0.5);
    const horizon = Math.pow(1 - Math.abs(daylight - 0.5) * 2, 2); // peaks at dawn/dusk

    // Sky + fog colour.
    this.skyColor.copy(NIGHT_SKY).lerp(DAY_SKY, daylight);
    this.skyColor.lerp(SUNSET_SKY, horizon * 0.35 * (daylight > 0.05 ? 1 : 0));
    this.scene.background = this.skyColor;
    this.scene.fog.color.copy(this.skyColor);

    // Lights.
    this.sun.intensity = 0.15 + daylight * 1.0;
    this.ambient.intensity = 0.22 + daylight * 0.4;
    this.hemi.intensity = 0.25 + daylight * 0.4;
    this.sun.color.setHSL(0.11, 0.5, 0.55 + daylight * 0.2);

    // Sun/moon orbit around the player.
    const cx = playerPos.x;
    const cz = playerPos.z;
    const sunDir = new THREE.Vector3(Math.cos(angle - Math.PI / 2), Math.sin(angle - Math.PI / 2), 0.3).normalize();
    this.sun.position.set(cx + sunDir.x * 100, sunDir.y * 100, cz + sunDir.z * 100);
    this.sun.target.position.set(cx, 0, cz);
    this.sun.target.updateMatrixWorld();
    this.sunMesh.position.set(cx + sunDir.x * 220, sunDir.y * 220, cz + sunDir.z * 220);
    this.moonMesh.position.set(cx - sunDir.x * 220, -sunDir.y * 220, cz - sunDir.z * 220);
    this.sunMesh.visible = sunDir.y > -0.1;
    this.moonMesh.visible = sunDir.y < 0.1;

    // Stars & clouds follow the player.
    this.stars.position.set(cx, 0, cz);
    this.stars.material.opacity = Math.max(0, 1 - daylight * 1.6);
    this.clouds.position.x += dt * 1.5;
    // Keep clouds centred on the player and wrapped.
    for (const cloud of this.clouds.children) {
      const wx = cloud.position.x + this.clouds.position.x;
      if (wx - cx > 180) cloud.position.x -= 360;
      if (wx - cx < -180) cloud.position.x += 360;
    }

    this.daylight = daylight;
    this._updatePhase();
  }

  _updatePhase() {
    let phase;
    if (this.time > 0.22 && this.time < 0.30) phase = 'Dawn';
    else if (this.time >= 0.30 && this.time < 0.72) phase = 'Day';
    else if (this.time >= 0.72 && this.time < 0.80) phase = 'Dusk';
    else phase = 'Night';
    this.phaseChanged = phase !== this.phase;
    this.phase = phase;
  }

  clockString() {
    // Map time (0=midnight) to a 24h clock.
    const totalMin = Math.floor(((this.time + 0.0) % 1) * 24 * 60);
    const hh = Math.floor(totalMin / 60);
    const mm = totalMin % 60;
    return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
  }

  isNight() {
    return this.phase === 'Night';
  }
}

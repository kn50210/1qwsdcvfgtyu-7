import * as THREE from 'three';
import { World } from './world.js';
import { Player } from './player.js';
import { Environment } from './environment.js';
import { Entities } from './entities.js';
import { BLOCK, HOTBAR, blockName, swatchDataURL } from './blocks.js';

// --- Renderer / scene --------------------------------------------------------
const canvas = document.getElementById('game');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(
  75,
  window.innerWidth / window.innerHeight,
  0.1,
  1000,
);

// --- World, environment, player ---------------------------------------------
const environment = new Environment(scene);
const world = new World(scene);
const player = new Player(camera, world);
player.spawn();

// Warm up the immediate area so the player never spawns into ungenerated void.
for (let i = 0; i < 300 && !world.isReady(player.position); i++) {
  world.update(player.position, 8);
}
player.spawn();

const entities = new Entities(scene, world);

// --- Block outline highlight -------------------------------------------------
const outline = new THREE.LineSegments(
  new THREE.EdgesGeometry(new THREE.BoxGeometry(1.001, 1.001, 1.001)),
  new THREE.LineBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.4 }),
);
outline.visible = false;
scene.add(outline);

// --- Hotbar UI ---------------------------------------------------------------
let selected = 0;
const hotbarEl = document.getElementById('hotbar');
const heldEl = document.getElementById('held');
HOTBAR.forEach((id, i) => {
  const slot = document.createElement('div');
  slot.className = 'slot';
  if (i < 9) {
    const key = document.createElement('div');
    key.className = 'key';
    key.textContent = String(i + 1);
    slot.appendChild(key);
  }
  const swatch = document.createElement('div');
  swatch.className = 'swatch';
  swatch.style.backgroundImage = `url(${swatchDataURL(id)})`;
  swatch.style.backgroundSize = 'cover';
  swatch.title = blockName(id);
  slot.appendChild(swatch);
  hotbarEl.appendChild(slot);
});
const slotEls = [...hotbarEl.querySelectorAll('.slot')];

function setSelected(i) {
  selected = (i + HOTBAR.length) % HOTBAR.length;
  slotEls.forEach((el, idx) => el.classList.toggle('active', idx === selected));
  heldEl.textContent = `Held: ${blockName(HOTBAR[selected])}`;
}
setSelected(0);

// --- Toast / event notifications --------------------------------------------
const toastEl = document.getElementById('toast');
let toastTimer = null;
function showToast(msg) {
  toastEl.textContent = msg;
  toastEl.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove('show'), 3200);
}

// --- Coins HUD ---------------------------------------------------------------
const coinsEl = document.getElementById('coins');
entities.onCollect = (n) => {
  coinsEl.textContent = `Coins: ${n}`;
};

// --- Pointer lock & menu -----------------------------------------------------
const overlay = document.getElementById('overlay');
const playBtn = document.getElementById('play');
playBtn.addEventListener('click', () => canvas.requestPointerLock());

document.addEventListener('pointerlockchange', () => {
  const locked = document.pointerLockElement === canvas;
  overlay.classList.toggle('hidden', locked);
  if (locked) showToast('Welcome to the open world!');
});

document.addEventListener('mousemove', (e) => {
  if (document.pointerLockElement !== canvas) return;
  player.onMouseMove(e.movementX, e.movementY);
});

// --- Input -------------------------------------------------------------------
window.addEventListener('keydown', (e) => {
  if (e.code.startsWith('Digit')) {
    const n = Number(e.code.slice(5));
    if (n >= 1 && n <= 9 && n <= HOTBAR.length) setSelected(n - 1);
  }
  player.keys.add(e.code);
  if (e.code === 'Space') e.preventDefault();
});
window.addEventListener('keyup', (e) => player.keys.delete(e.code));

// Throttle the wheel so one flick advances a single slot (a physical notch can
// emit many wheel events, which otherwise skips across the hotbar).
let lastWheel = 0;
window.addEventListener('wheel', (e) => {
  if (document.pointerLockElement !== canvas) return;
  const now = performance.now();
  if (now - lastWheel < 90) return;
  lastWheel = now;
  setSelected(selected + (e.deltaY > 0 ? 1 : -1));
});

canvas.addEventListener('mousedown', (e) => {
  if (document.pointerLockElement !== canvas) return;
  const target = player.raycast();
  if (!target) return;
  if (e.button === 0) {
    world.setBlock(target.hit.x, target.hit.y, target.hit.z, BLOCK.AIR);
  } else if (e.button === 2) {
    const p = target.place;
    if (!player.wouldOverlapPlayer(p.x, p.y, p.z)) {
      world.setBlock(p.x, p.y, p.z, HOTBAR[selected]);
    }
  }
});

canvas.addEventListener('contextmenu', (e) => e.preventDefault());

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

// --- Random world events -----------------------------------------------------
let eventTimer = 22;
function runRandomEvent() {
  const roll = Math.random();
  if (environment.isNight() && roll < 0.4) {
    entities.startMeteorShower(player.position);
    showToast('☄️ Meteor shower! Look to the sky');
  } else if (roll < 0.6) {
    entities.spawnCoinBurst(12, player.position);
    showToast('✨ Treasure rush! Grab the coins');
  } else if (roll < 0.8) {
    for (let i = 0; i < 5; i++) entities.spawnCritter(player.position.x, player.position.z);
    showToast('🐾 The wildlife is stirring');
  } else {
    showToast('🌸 A calm breeze drifts by');
  }
}

// --- HUD ---------------------------------------------------------------------
const fpsEl = document.getElementById('fps');
const posEl = document.getElementById('pos');
const clockEl = document.getElementById('clock');
const loadingEl = document.getElementById('loading');
let frames = 0;
let fpsTimer = 0;

// --- Game loop ---------------------------------------------------------------
const clock = new THREE.Clock();

function updateOutline() {
  const target = player.raycast();
  if (target) {
    outline.visible = true;
    outline.position.set(target.hit.x + 0.5, target.hit.y + 0.5, target.hit.z + 0.5);
  } else {
    outline.visible = false;
  }
}

function tick() {
  const dt = Math.min(clock.getDelta(), 0.05);
  const locked = document.pointerLockElement === canvas;

  environment.update(dt, player.position);
  if (environment.phaseChanged && locked) {
    const messages = {
      Dawn: '🌅 Dawn breaks over the hills',
      Day: '☀️ A bright new day',
      Dusk: '🌇 Dusk settles in',
      Night: '🌙 Night falls — watch for meteors',
    };
    if (messages[environment.phase]) showToast(messages[environment.phase]);
  }

  if (locked) {
    player.update(dt);
    world.update(player.position, 3);
    entities.update(dt, player.position);
    updateOutline();

    eventTimer -= dt;
    if (eventTimer <= 0) {
      runRandomEvent();
      eventTimer = 18 + Math.random() * 16;
    }
  } else {
    world.update(player.position, 2);
    outline.visible = false;
  }

  loadingEl.classList.toggle('hidden', world.isReady(player.position));

  frames++;
  fpsTimer += dt;
  if (fpsTimer >= 0.5) {
    fpsEl.textContent = `FPS: ${Math.round(frames / fpsTimer)}`;
    frames = 0;
    fpsTimer = 0;
    posEl.textContent = `XYZ: ${player.position.x.toFixed(1)}, ${player.position.y.toFixed(1)}, ${player.position.z.toFixed(1)}`;
    clockEl.textContent = `Time: ${environment.clockString()} (${environment.phase})`;
  }

  renderer.render(scene, camera);
  requestAnimationFrame(tick);
}

tick();

// Expose a tiny handle for debugging / automated checks.
window.__game = { world, player, scene, camera, environment, entities };

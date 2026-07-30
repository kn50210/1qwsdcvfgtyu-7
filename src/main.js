import * as THREE from 'three';
import { World, WORLD_X, WORLD_Z } from './world.js';
import { Player } from './player.js';
import { BLOCK, HOTBAR, blockName, swatchDataURL } from './blocks.js';

// --- Renderer / scene --------------------------------------------------------
const canvas = document.getElementById('game');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);

const scene = new THREE.Scene();
const skyColor = new THREE.Color(0x87ceeb);
scene.background = skyColor;
scene.fog = new THREE.Fog(skyColor, 60, 130);

const camera = new THREE.PerspectiveCamera(
  75,
  window.innerWidth / window.innerHeight,
  0.1,
  1000,
);

// Lighting: soft ambient + a directional "sun".
scene.add(new THREE.AmbientLight(0xffffff, 0.65));
const sun = new THREE.DirectionalLight(0xffffff, 0.9);
sun.position.set(60, 100, 30);
scene.add(sun);
scene.add(new THREE.HemisphereLight(0xbfd9ff, 0x556b3a, 0.4));

// --- World & player ----------------------------------------------------------
const world = new World(scene);
world.buildAllChunks();

const player = new Player(camera, world);
player.spawn();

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
HOTBAR.forEach((id, i) => {
  const slot = document.createElement('div');
  slot.className = 'slot';
  slot.dataset.index = String(i);
  const swatch = document.createElement('div');
  swatch.className = 'swatch';
  swatch.style.backgroundImage = `url(${swatchDataURL(id)})`;
  swatch.style.backgroundSize = 'cover';
  const label = document.createElement('div');
  label.className = 'label';
  label.textContent = blockName(id);
  slot.appendChild(swatch);
  slot.appendChild(label);
  hotbarEl.appendChild(slot);
});
const slotEls = [...hotbarEl.querySelectorAll('.slot')];

function setSelected(i) {
  selected = (i + HOTBAR.length) % HOTBAR.length;
  slotEls.forEach((el, idx) => el.classList.toggle('active', idx === selected));
}
setSelected(0);

// --- Pointer lock & menu -----------------------------------------------------
const overlay = document.getElementById('overlay');
const playBtn = document.getElementById('play');

playBtn.addEventListener('click', () => canvas.requestPointerLock());

document.addEventListener('pointerlockchange', () => {
  const locked = document.pointerLockElement === canvas;
  overlay.classList.toggle('hidden', locked);
});

document.addEventListener('mousemove', (e) => {
  if (document.pointerLockElement !== canvas) return;
  player.onMouseMove(e.movementX, e.movementY);
});

// --- Input -------------------------------------------------------------------
window.addEventListener('keydown', (e) => {
  if (e.code.startsWith('Digit')) {
    const n = Number(e.code.slice(5));
    if (n >= 1 && n <= HOTBAR.length) setSelected(n - 1);
  }
  player.keys.add(e.code);
  if (e.code === 'Space') e.preventDefault();
});
window.addEventListener('keyup', (e) => player.keys.delete(e.code));

window.addEventListener('wheel', (e) => {
  if (document.pointerLockElement !== canvas) return;
  setSelected(selected + (e.deltaY > 0 ? 1 : -1));
});

canvas.addEventListener('mousedown', (e) => {
  if (document.pointerLockElement !== canvas) return;
  const target = player.raycast();
  if (!target) return;

  if (e.button === 0) {
    // Break block
    world.setBlock(target.hit.x, target.hit.y, target.hit.z, BLOCK.AIR);
  } else if (e.button === 2) {
    // Place block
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

// --- HUD ---------------------------------------------------------------------
const fpsEl = document.getElementById('fps');
const posEl = document.getElementById('pos');
let frames = 0;
let fpsTimer = 0;

// --- Game loop ---------------------------------------------------------------
const clock = new THREE.Clock();

function updateOutline() {
  const target = player.raycast();
  if (target) {
    outline.visible = true;
    outline.position.set(
      target.hit.x + 0.5,
      target.hit.y + 0.5,
      target.hit.z + 0.5,
    );
  } else {
    outline.visible = false;
  }
}

function tick() {
  const dt = Math.min(clock.getDelta(), 0.05);
  const locked = document.pointerLockElement === canvas;

  if (locked) {
    player.update(dt);
    updateOutline();
  } else {
    outline.visible = false;
  }

  frames++;
  fpsTimer += dt;
  if (fpsTimer >= 0.5) {
    fpsEl.textContent = `FPS: ${Math.round(frames / fpsTimer)}`;
    frames = 0;
    fpsTimer = 0;
    posEl.textContent = `XYZ: ${player.position.x.toFixed(1)}, ${player.position.y.toFixed(1)}, ${player.position.z.toFixed(1)}`;
  }

  renderer.render(scene, camera);
  requestAnimationFrame(tick);
}

tick();

// Expose a tiny handle for debugging / automated checks.
window.__game = { world, player, scene, camera, WORLD_X, WORLD_Z };

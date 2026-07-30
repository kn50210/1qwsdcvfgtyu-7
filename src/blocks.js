import * as THREE from 'three';

// --- Texture atlas configuration ---------------------------------------------
const TILE = 16; // pixels per tile
const COLS = 4;
const ROWS = 3;

// Tile indices in the atlas (col-major reading order, row 0 = top of canvas).
const T = {
  GRASS_TOP: 0,
  GRASS_SIDE: 1,
  DIRT: 2,
  STONE: 3,
  COBBLE: 4,
  LOG_SIDE: 5,
  LOG_TOP: 6,
  PLANKS: 7,
  LEAVES: 8,
  SAND: 9,
};

// --- Block registry ----------------------------------------------------------
// id 0 is reserved for AIR. Each block lists its atlas tile per face group.
export const BLOCK = {
  AIR: 0,
  GRASS: 1,
  DIRT: 2,
  STONE: 3,
  COBBLE: 4,
  LOG: 5,
  PLANKS: 6,
  LEAVES: 7,
  SAND: 8,
};

const DEFS = {
  [BLOCK.GRASS]: { name: 'Grass', top: T.GRASS_TOP, bottom: T.DIRT, side: T.GRASS_SIDE },
  [BLOCK.DIRT]: { name: 'Dirt', top: T.DIRT, bottom: T.DIRT, side: T.DIRT },
  [BLOCK.STONE]: { name: 'Stone', top: T.STONE, bottom: T.STONE, side: T.STONE },
  [BLOCK.COBBLE]: { name: 'Cobble', top: T.COBBLE, bottom: T.COBBLE, side: T.COBBLE },
  [BLOCK.LOG]: { name: 'Log', top: T.LOG_TOP, bottom: T.LOG_TOP, side: T.LOG_SIDE },
  [BLOCK.PLANKS]: { name: 'Planks', top: T.PLANKS, bottom: T.PLANKS, side: T.PLANKS },
  [BLOCK.LEAVES]: { name: 'Leaves', top: T.LEAVES, bottom: T.LEAVES, side: T.LEAVES },
  [BLOCK.SAND]: { name: 'Sand', top: T.SAND, bottom: T.SAND, side: T.SAND },
};

export function isSolid(id) {
  return id !== BLOCK.AIR;
}

export function tileForFace(id, faceName) {
  const def = DEFS[id];
  if (!def) return 0;
  if (faceName === 'py') return def.top;
  if (faceName === 'ny') return def.bottom;
  return def.side;
}

// Blocks available in the hotbar, in order.
export const HOTBAR = [
  BLOCK.GRASS,
  BLOCK.DIRT,
  BLOCK.STONE,
  BLOCK.COBBLE,
  BLOCK.LOG,
  BLOCK.PLANKS,
  BLOCK.LEAVES,
  BLOCK.SAND,
];

export function blockName(id) {
  return DEFS[id]?.name ?? 'Air';
}

// --- Cube face geometry ------------------------------------------------------
// Ordering follows the classic WebGLFundamentals voxel layout. Indices per face
// are [0,1,2, 2,1,3]. `dir` points to the neighbouring cell used for culling.
export const FACES = [
  {
    name: 'nx',
    dir: [-1, 0, 0],
    corners: [
      { pos: [0, 1, 0], uv: [0, 1] },
      { pos: [0, 0, 0], uv: [0, 0] },
      { pos: [0, 1, 1], uv: [1, 1] },
      { pos: [0, 0, 1], uv: [1, 0] },
    ],
  },
  {
    name: 'px',
    dir: [1, 0, 0],
    corners: [
      { pos: [1, 1, 1], uv: [0, 1] },
      { pos: [1, 0, 1], uv: [0, 0] },
      { pos: [1, 1, 0], uv: [1, 1] },
      { pos: [1, 0, 0], uv: [1, 0] },
    ],
  },
  {
    name: 'ny',
    dir: [0, -1, 0],
    corners: [
      { pos: [1, 0, 1], uv: [1, 0] },
      { pos: [0, 0, 1], uv: [0, 0] },
      { pos: [1, 0, 0], uv: [1, 1] },
      { pos: [0, 0, 0], uv: [0, 1] },
    ],
  },
  {
    name: 'py',
    dir: [0, 1, 0],
    corners: [
      { pos: [0, 1, 1], uv: [1, 1] },
      { pos: [1, 1, 1], uv: [0, 1] },
      { pos: [0, 1, 0], uv: [1, 0] },
      { pos: [1, 1, 0], uv: [0, 0] },
    ],
  },
  {
    name: 'nz',
    dir: [0, 0, -1],
    corners: [
      { pos: [1, 0, 0], uv: [0, 0] },
      { pos: [0, 0, 0], uv: [1, 0] },
      { pos: [1, 1, 0], uv: [0, 1] },
      { pos: [0, 1, 0], uv: [1, 1] },
    ],
  },
  {
    name: 'pz',
    dir: [0, 0, 1],
    corners: [
      { pos: [0, 0, 1], uv: [0, 0] },
      { pos: [1, 0, 1], uv: [1, 0] },
      { pos: [0, 1, 1], uv: [0, 1] },
      { pos: [1, 1, 1], uv: [1, 1] },
    ],
  },
];

// Returns [uMin, vMin, uMax, vMax] for an atlas tile, with a tiny inset to
// prevent texture bleeding between neighbouring tiles.
export function tileUV(tile) {
  const col = tile % COLS;
  const row = Math.floor(tile / COLS);
  const pad = 0.001;
  const uMin = (col + pad) / COLS;
  const uMax = (col + 1 - pad) / COLS;
  const vMin = (row + pad) / ROWS;
  const vMax = (row + 1 - pad) / ROWS;
  return [uMin, vMin, uMax, vMax];
}

// Maps a face-local uv (0..1, y-up) into atlas coordinates for `tile`.
export function atlasUV(tile, u, v) {
  const [uMin, vMin, uMax, vMax] = tileUV(tile);
  return [uMin + (uMax - uMin) * u, vMin + (vMax - vMin) * (1 - v)];
}

// --- Procedural atlas texture ------------------------------------------------
function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shade(hex, amt) {
  const r = Math.max(0, Math.min(255, ((hex >> 16) & 255) + amt));
  const g = Math.max(0, Math.min(255, ((hex >> 8) & 255) + amt));
  const b = Math.max(0, Math.min(255, (hex & 255) + amt));
  return `rgb(${r},${g},${b})`;
}

function fillTile(ctx, tile, draw) {
  const col = tile % COLS;
  const row = Math.floor(tile / COLS);
  ctx.save();
  ctx.translate(col * TILE, row * TILE);
  draw(ctx);
  ctx.restore();
}

function noisyFill(ctx, base, jitter, rand) {
  for (let y = 0; y < TILE; y++) {
    for (let x = 0; x < TILE; x++) {
      const amt = Math.floor((rand() - 0.5) * jitter);
      ctx.fillStyle = shade(base, amt);
      ctx.fillRect(x, y, 1, 1);
    }
  }
}

export function createAtlasTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = COLS * TILE;
  canvas.height = ROWS * TILE;
  const ctx = canvas.getContext('2d');
  const rand = mulberry32(1337);

  fillTile(ctx, T.GRASS_TOP, (c) => noisyFill(c, 0x5aa02c, 26, rand));
  fillTile(ctx, T.DIRT, (c) => noisyFill(c, 0x86603f, 22, rand));
  fillTile(ctx, T.GRASS_SIDE, (c) => {
    noisyFill(c, 0x86603f, 22, rand);
    // grass overhang on top few rows
    for (let y = 0; y < 5; y++) {
      for (let x = 0; x < TILE; x++) {
        if (rand() > 0.25 || y < 3) {
          c.fillStyle = shade(0x5aa02c, Math.floor((rand() - 0.5) * 26));
          c.fillRect(x, y, 1, 1);
        }
      }
    }
  });
  fillTile(ctx, T.STONE, (c) => noisyFill(c, 0x8a8a8a, 26, rand));
  fillTile(ctx, T.COBBLE, (c) => {
    noisyFill(c, 0x7c7c7c, 30, rand);
    c.strokeStyle = 'rgba(40,40,40,0.6)';
    c.lineWidth = 1;
    for (let i = 4; i < TILE; i += 5) {
      c.beginPath();
      c.moveTo(0, i + 0.5);
      c.lineTo(TILE, i + 0.5);
      c.stroke();
    }
  });
  fillTile(ctx, T.LOG_SIDE, (c) => {
    noisyFill(c, 0x6b4f2a, 16, rand);
    c.strokeStyle = 'rgba(50,35,15,0.7)';
    for (let x = 2; x < TILE; x += 4) {
      c.beginPath();
      c.moveTo(x + 0.5, 0);
      c.lineTo(x + 0.5, TILE);
      c.stroke();
    }
  });
  fillTile(ctx, T.LOG_TOP, (c) => {
    noisyFill(c, 0xb08a52, 14, rand);
    c.strokeStyle = 'rgba(90,65,30,0.8)';
    for (let r = 2; r < TILE / 2; r += 2) {
      c.beginPath();
      c.arc(TILE / 2, TILE / 2, r, 0, Math.PI * 2);
      c.stroke();
    }
  });
  fillTile(ctx, T.PLANKS, (c) => {
    noisyFill(c, 0xb08a52, 16, rand);
    c.strokeStyle = 'rgba(90,65,30,0.6)';
    for (let y = 3; y < TILE; y += 4) {
      c.beginPath();
      c.moveTo(0, y + 0.5);
      c.lineTo(TILE, y + 0.5);
      c.stroke();
    }
  });
  fillTile(ctx, T.LEAVES, (c) => noisyFill(c, 0x3f8f2e, 40, rand));
  fillTile(ctx, T.SAND, (c) => noisyFill(c, 0xdbca8a, 18, rand));

  const texture = new THREE.CanvasTexture(canvas);
  texture.magFilter = THREE.NearestFilter;
  texture.minFilter = THREE.NearestFilter;
  texture.generateMipmaps = false;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.flipY = false;
  texture.needsUpdate = true;
  return texture;
}

// A small standalone canvas swatch (data URL) for a block, used in the hotbar.
export function swatchDataURL(id) {
  const def = DEFS[id];
  const size = 32;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const rand = mulberry32(id * 97 + 7);
  const baseByTile = {
    [T.GRASS_TOP]: 0x5aa02c,
    [T.GRASS_SIDE]: 0x5aa02c,
    [T.DIRT]: 0x86603f,
    [T.STONE]: 0x8a8a8a,
    [T.COBBLE]: 0x7c7c7c,
    [T.LOG_SIDE]: 0x6b4f2a,
    [T.PLANKS]: 0xb08a52,
    [T.LEAVES]: 0x3f8f2e,
    [T.SAND]: 0xdbca8a,
  };
  const base = baseByTile[def.side] ?? 0x999999;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      ctx.fillStyle = shade(base, Math.floor((rand() - 0.5) * 26));
      ctx.fillRect(x, y, 1, 1);
    }
  }
  return canvas.toDataURL();
}

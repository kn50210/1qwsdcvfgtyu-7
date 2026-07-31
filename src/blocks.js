import * as THREE from 'three';

// --- Texture atlas configuration ---------------------------------------------
const TILE = 16; // pixels per tile
const COLS = 6;
const ROWS = 4;

// Tile indices in the atlas (reading order, row 0 = top of canvas).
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
  SNOW: 10,
  WATER: 11,
  GLASS: 12,
  ICE: 13,
  BRICK: 14,
  GLOWSTONE: 15,
  PUMPKIN_SIDE: 16,
  PUMPKIN_TOP: 17,
  COAL_ORE: 18,
  IRON_ORE: 19,
  GOLD_ORE: 20,
  DIAMOND_ORE: 21,
  CACTUS: 22,
  OBSIDIAN: 23,
};

// --- Block registry ----------------------------------------------------------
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
  SNOW: 9,
  WATER: 10,
  GLASS: 11,
  ICE: 12,
  BRICK: 13,
  GLOWSTONE: 14,
  PUMPKIN: 15,
  COAL_ORE: 16,
  IRON_ORE: 17,
  GOLD_ORE: 18,
  DIAMOND_ORE: 19,
  CACTUS: 20,
  OBSIDIAN: 21,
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
  [BLOCK.SNOW]: { name: 'Snow', top: T.SNOW, bottom: T.DIRT, side: T.SNOW },
  [BLOCK.WATER]: { name: 'Water', top: T.WATER, bottom: T.WATER, side: T.WATER },
  [BLOCK.GLASS]: { name: 'Glass', top: T.GLASS, bottom: T.GLASS, side: T.GLASS },
  [BLOCK.ICE]: { name: 'Ice', top: T.ICE, bottom: T.ICE, side: T.ICE },
  [BLOCK.BRICK]: { name: 'Brick', top: T.BRICK, bottom: T.BRICK, side: T.BRICK },
  [BLOCK.GLOWSTONE]: { name: 'Glowstone', top: T.GLOWSTONE, bottom: T.GLOWSTONE, side: T.GLOWSTONE },
  [BLOCK.PUMPKIN]: { name: 'Pumpkin', top: T.PUMPKIN_TOP, bottom: T.PUMPKIN_TOP, side: T.PUMPKIN_SIDE },
  [BLOCK.COAL_ORE]: { name: 'Coal Ore', top: T.COAL_ORE, bottom: T.COAL_ORE, side: T.COAL_ORE },
  [BLOCK.IRON_ORE]: { name: 'Iron Ore', top: T.IRON_ORE, bottom: T.IRON_ORE, side: T.IRON_ORE },
  [BLOCK.GOLD_ORE]: { name: 'Gold Ore', top: T.GOLD_ORE, bottom: T.GOLD_ORE, side: T.GOLD_ORE },
  [BLOCK.DIAMOND_ORE]: { name: 'Diamond Ore', top: T.DIAMOND_ORE, bottom: T.DIAMOND_ORE, side: T.DIAMOND_ORE },
  [BLOCK.CACTUS]: { name: 'Cactus', top: T.CACTUS, bottom: T.CACTUS, side: T.CACTUS },
  [BLOCK.OBSIDIAN]: { name: 'Obsidian', top: T.OBSIDIAN, bottom: T.OBSIDIAN, side: T.OBSIDIAN },
};

// Non-occluding, see-through blocks.
const TRANSPARENT = new Set([BLOCK.WATER, BLOCK.GLASS, BLOCK.ICE, BLOCK.LEAVES]);
// Blocks rendered in the alpha-blended transparent pass (leaves use cutout in
// the opaque pass instead).
const TRANS_PASS = new Set([BLOCK.WATER, BLOCK.GLASS, BLOCK.ICE]);

export function isSolid(id) {
  // Everything blocks movement except air and water (water is swimmable).
  return id !== BLOCK.AIR && id !== BLOCK.WATER;
}

export function isLiquid(id) {
  return id === BLOCK.WATER;
}

// True if the block fully hides the neighbouring face behind it.
export function occludes(id) {
  return id !== BLOCK.AIR && !TRANSPARENT.has(id);
}

// Which mesh pass a block belongs to: 'opaque', 'transparent', or 'none'.
export function passOf(id) {
  if (id === BLOCK.AIR) return 'none';
  return TRANS_PASS.has(id) ? 'transparent' : 'opaque';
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
  BLOCK.SNOW,
  BLOCK.GLASS,
  BLOCK.ICE,
  BLOCK.BRICK,
  BLOCK.GLOWSTONE,
  BLOCK.PUMPKIN,
  BLOCK.CACTUS,
  BLOCK.OBSIDIAN,
  BLOCK.WATER,
];

export function blockName(id) {
  return DEFS[id]?.name ?? 'Air';
}

// --- Cube face geometry ------------------------------------------------------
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

function tileRect(tile) {
  const col = tile % COLS;
  const row = Math.floor(tile / COLS);
  const pad = 0.001;
  return [
    (col + pad) / COLS,
    (row + pad) / ROWS,
    (col + 1 - pad) / COLS,
    (row + 1 - pad) / ROWS,
  ];
}

// Maps a face-local uv (0..1, y-up) into atlas coordinates for `tile`.
export function atlasUV(tile, u, v) {
  const [uMin, vMin, uMax, vMax] = tileRect(tile);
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

function noisyFill(ctx, base, jitter, rand, alpha = 1) {
  for (let y = 0; y < TILE; y++) {
    for (let x = 0; x < TILE; x++) {
      const amt = Math.floor((rand() - 0.5) * jitter);
      ctx.globalAlpha = alpha;
      ctx.fillStyle = shade(base, amt);
      ctx.fillRect(x, y, 1, 1);
    }
  }
  ctx.globalAlpha = 1;
}

function speckle(ctx, color, count, rand, size = 2) {
  ctx.fillStyle = color;
  for (let i = 0; i < count; i++) {
    const x = Math.floor(rand() * (TILE - size));
    const y = Math.floor(rand() * (TILE - size));
    ctx.fillRect(x, y, size, size);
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
  // Leaves: cut-out foliage — some pixels fully transparent for the alphaTest.
  fillTile(ctx, T.LEAVES, (c) => {
    for (let y = 0; y < TILE; y++) {
      for (let x = 0; x < TILE; x++) {
        if (rand() < 0.18) {
          c.clearRect(x, y, 1, 1);
        } else {
          c.globalAlpha = 1;
          c.fillStyle = shade(0x3f8f2e, Math.floor((rand() - 0.5) * 44));
          c.fillRect(x, y, 1, 1);
        }
      }
    }
  });
  fillTile(ctx, T.SAND, (c) => noisyFill(c, 0xdbca8a, 18, rand));
  fillTile(ctx, T.SNOW, (c) => noisyFill(c, 0xf3f6fb, 12, rand));
  fillTile(ctx, T.WATER, (c) => noisyFill(c, 0x2f6fb0, 16, rand, 0.62));
  fillTile(ctx, T.GLASS, (c) => {
    noisyFill(c, 0xbfe0ef, 8, rand, 0.28);
    c.globalAlpha = 0.85;
    c.strokeStyle = 'rgba(230,245,255,0.9)';
    c.strokeRect(0.5, 0.5, TILE - 1, TILE - 1);
    c.globalAlpha = 1;
  });
  fillTile(ctx, T.ICE, (c) => {
    noisyFill(c, 0x9fc7e8, 14, rand, 0.7);
    c.globalAlpha = 0.5;
    c.strokeStyle = 'rgba(255,255,255,0.6)';
    for (let i = 0; i < 4; i++) {
      c.beginPath();
      c.moveTo(rand() * TILE, rand() * TILE);
      c.lineTo(rand() * TILE, rand() * TILE);
      c.stroke();
    }
    c.globalAlpha = 1;
  });
  fillTile(ctx, T.BRICK, (c) => {
    noisyFill(c, 0xa4462f, 14, rand);
    c.strokeStyle = 'rgba(220,210,200,0.85)';
    c.lineWidth = 1;
    for (let y = 0; y < TILE; y += 4) {
      c.beginPath();
      c.moveTo(0, y + 0.5);
      c.lineTo(TILE, y + 0.5);
      c.stroke();
    }
    for (let y = 0; y < TILE; y += 4) {
      const off = (y / 4) % 2 === 0 ? 0 : 4;
      for (let x = off; x < TILE; x += 8) {
        c.beginPath();
        c.moveTo(x + 0.5, y);
        c.lineTo(x + 0.5, y + 4);
        c.stroke();
      }
    }
  });
  fillTile(ctx, T.GLOWSTONE, (c) => {
    noisyFill(c, 0xf6d873, 20, rand);
    speckle(c, 'rgba(255,255,220,0.9)', 12, rand, 2);
  });
  fillTile(ctx, T.PUMPKIN_SIDE, (c) => {
    noisyFill(c, 0xdd7d1e, 14, rand);
    c.strokeStyle = 'rgba(120,60,10,0.7)';
    for (let x = 2; x < TILE; x += 4) {
      c.beginPath();
      c.moveTo(x + 0.5, 0);
      c.lineTo(x + 0.5, TILE);
      c.stroke();
    }
  });
  fillTile(ctx, T.PUMPKIN_TOP, (c) => {
    noisyFill(c, 0xc9701b, 14, rand);
    c.fillStyle = '#6b4f2a';
    c.fillRect(TILE / 2 - 1, TILE / 2 - 1, 3, 3);
  });
  const ore = (tile, base) =>
    fillTile(ctx, tile, (c) => {
      noisyFill(c, 0x8a8a8a, 22, rand);
      speckle(c, spec(base, 0.95), 6, rand, 2);
      speckle(c, spec(base, 0.6), 5, rand, 1);
    });
  ore(T.COAL_ORE, 0x2b2b2b);
  ore(T.IRON_ORE, 0xd8a56b);
  ore(T.GOLD_ORE, 0xf4d64b);
  ore(T.DIAMOND_ORE, 0x6ee4e4);
  fillTile(ctx, T.CACTUS, (c) => {
    noisyFill(c, 0x3f7d3a, 16, rand);
    c.strokeStyle = 'rgba(20,60,20,0.6)';
    c.strokeRect(1.5, 0, TILE - 3, TILE);
  });
  fillTile(ctx, T.OBSIDIAN, (c) => {
    noisyFill(c, 0x2a2540, 20, rand);
    speckle(c, 'rgba(150,120,220,0.5)', 6, rand, 1);
  });

  const texture = new THREE.CanvasTexture(canvas);
  texture.magFilter = THREE.NearestFilter;
  texture.minFilter = THREE.NearestFilter;
  texture.generateMipmaps = false;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.flipY = false;
  texture.needsUpdate = true;
  return texture;
}

function spec(hex, mul) {
  const r = Math.round(((hex >> 16) & 255) * mul);
  const g = Math.round(((hex >> 8) & 255) * mul);
  const b = Math.round((hex & 255) * mul);
  return `rgb(${r},${g},${b})`;
}

const SWATCH_BASE = {
  [BLOCK.GRASS]: 0x5aa02c,
  [BLOCK.DIRT]: 0x86603f,
  [BLOCK.STONE]: 0x8a8a8a,
  [BLOCK.COBBLE]: 0x7c7c7c,
  [BLOCK.LOG]: 0x6b4f2a,
  [BLOCK.PLANKS]: 0xb08a52,
  [BLOCK.LEAVES]: 0x3f8f2e,
  [BLOCK.SAND]: 0xdbca8a,
  [BLOCK.SNOW]: 0xf3f6fb,
  [BLOCK.WATER]: 0x2f6fb0,
  [BLOCK.GLASS]: 0xbfe0ef,
  [BLOCK.ICE]: 0x9fc7e8,
  [BLOCK.BRICK]: 0xa4462f,
  [BLOCK.GLOWSTONE]: 0xf6d873,
  [BLOCK.PUMPKIN]: 0xdd7d1e,
  [BLOCK.COAL_ORE]: 0x4a4a4a,
  [BLOCK.IRON_ORE]: 0xb98a5f,
  [BLOCK.GOLD_ORE]: 0xcbb64b,
  [BLOCK.DIAMOND_ORE]: 0x6ee4e4,
  [BLOCK.CACTUS]: 0x3f7d3a,
  [BLOCK.OBSIDIAN]: 0x2a2540,
};

// A small standalone canvas swatch (data URL) for a block, used in the hotbar.
export function swatchDataURL(id) {
  const size = 32;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const rand = mulberry32(id * 97 + 7);
  const base = SWATCH_BASE[id] ?? 0x999999;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      ctx.fillStyle = shade(base, Math.floor((rand() - 0.5) * 26));
      ctx.fillRect(x, y, 1, 1);
    }
  }
  return canvas.toDataURL();
}

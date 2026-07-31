import * as THREE from 'three';
import { createNoise2D } from 'simplex-noise';
import {
  BLOCK,
  FACES,
  atlasUV,
  createAtlasTexture,
  isSolid,
  occludes,
  passOf,
  tileForFace,
} from './blocks.js';

export const CHUNK = 16;
export const HEIGHT = 64;
export const SEA_LEVEL = 15;
// Chebyshev radius (in chunks) of the streamed area around the player.
export const RENDER_DISTANCE = 7;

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

// Deterministic per-voxel hash in [0,1), used for ore/decoration scattering.
function hash3(x, y, z) {
  let h = (x * 374761393 + y * 668265263 + z * 2246822519) >>> 0;
  h = (h ^ (h >>> 13)) >>> 0;
  h = Math.imul(h, 1274126177) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

class Chunk {
  constructor(cx, cz) {
    this.cx = cx;
    this.cz = cz;
    this.data = new Uint8Array(CHUNK * HEIGHT * CHUNK);
    this.generated = false;
    this.maxY = 0;
    this.opaqueMesh = null;
    this.transMesh = null;
    this.meshed = false;
  }

  idx(lx, y, lz) {
    return y * CHUNK * CHUNK + lz * CHUNK + lx;
  }

  get(lx, y, lz) {
    return this.data[this.idx(lx, y, lz)];
  }

  set(lx, y, lz, id) {
    this.data[this.idx(lx, y, lz)] = id;
  }
}

export class World {
  constructor(scene, seed = 1337) {
    this.scene = scene;
    this.seed = seed;
    this.chunks = new Map();
    this.remeshQueue = [];

    const atlas = createAtlasTexture();
    this.matOpaque = new THREE.MeshLambertMaterial({ map: atlas, alphaTest: 0.5 });
    this.matTrans = new THREE.MeshLambertMaterial({
      map: atlas,
      transparent: true,
      opacity: 1,
      depthWrite: false,
      alphaTest: 0.02,
      side: THREE.DoubleSide,
    });

    this.heightNoise = createNoise2D(mulberry32(seed));
    this.detailNoise = createNoise2D(mulberry32(seed + 17));
    this.biomeNoise = createNoise2D(mulberry32(seed + 91));
  }

  key(cx, cz) {
    return `${cx},${cz}`;
  }

  // --- Terrain shape ---------------------------------------------------------
  terrainHeight(wx, wz) {
    let amp = 1;
    let freq = 1;
    let sum = 0;
    let norm = 0;
    for (let o = 0; o < 4; o++) {
      sum += amp * this.heightNoise((wx * freq) / 180, (wz * freq) / 180);
      norm += amp;
      amp *= 0.5;
      freq *= 2;
    }
    const rolling = sum / norm; // -1..1
    // Mountain mask lifts some regions into peaks.
    const mask = Math.max(0, this.detailNoise(wx / 320, wz / 320));
    const mountains = mask * mask * 26;
    const h = SEA_LEVEL + 2 + rolling * 8 + mountains;
    return Math.max(3, Math.min(HEIGHT - 6, Math.floor(h)));
  }

  biomeAt(wx, wz) {
    return this.biomeNoise(wx / 260, wz / 260); // -1 cold .. 1 hot
  }

  // --- Chunk lifecycle -------------------------------------------------------
  ensureGenerated(cx, cz) {
    const k = this.key(cx, cz);
    let chunk = this.chunks.get(k);
    if (!chunk) {
      chunk = new Chunk(cx, cz);
      this.chunks.set(k, chunk);
    }
    if (chunk.generated) return chunk;
    this.generateData(chunk);
    chunk.generated = true;
    return chunk;
  }

  generateData(chunk) {
    const baseX = chunk.cx * CHUNK;
    const baseZ = chunk.cz * CHUNK;
    let maxY = 0;

    for (let lz = 0; lz < CHUNK; lz++) {
      for (let lx = 0; lx < CHUNK; lx++) {
        const wx = baseX + lx;
        const wz = baseZ + lz;
        const h = this.terrainHeight(wx, wz);
        const biome = this.biomeAt(wx, wz);
        const cold = biome < -0.35;
        const beach = h <= SEA_LEVEL + 1;

        for (let y = 0; y <= h; y++) {
          let id = BLOCK.STONE;
          if (y === h) {
            if (beach) id = BLOCK.SAND;
            else if (cold) id = BLOCK.SNOW;
            else id = BLOCK.GRASS;
          } else if (y >= h - 3) {
            id = beach ? BLOCK.SAND : BLOCK.DIRT;
          } else {
            id = this.oreAt(wx, y, wz);
          }
          chunk.set(lx, y, lz, id);
        }

        // Fill oceans/lakes with water up to sea level.
        for (let y = h + 1; y <= SEA_LEVEL; y++) {
          chunk.set(lx, y, lz, BLOCK.WATER);
        }

        maxY = Math.max(maxY, Math.max(h, SEA_LEVEL));

        // Surface decorations (kept away from chunk borders so features never
        // need to write into neighbouring chunks).
        if (lx >= 2 && lx <= CHUNK - 3 && lz >= 2 && lz <= CHUNK - 3 && h > SEA_LEVEL + 1) {
          const r = hash3(wx, 0, wz);
          if (!cold && r < 0.014) {
            maxY = Math.max(maxY, this.placeTree(chunk, lx, h + 1, lz));
          } else if (beach && r > 0.985) {
            const top = this.placeCactus(chunk, lx, h + 1, lz);
            maxY = Math.max(maxY, top);
          } else if (!cold && r > 0.992) {
            chunk.set(lx, h + 1, lz, BLOCK.PUMPKIN);
            maxY = Math.max(maxY, h + 1);
          }
        }
      }
    }
    chunk.maxY = Math.min(HEIGHT - 1, maxY + 1);
  }

  oreAt(wx, y, wz) {
    const r = hash3(wx, y, wz);
    if (y < 12 && r < 0.006) return BLOCK.DIAMOND_ORE;
    if (y < 20 && r < 0.012) return BLOCK.GOLD_ORE;
    if (y < 30 && r < 0.03) return BLOCK.IRON_ORE;
    if (r < 0.05) return BLOCK.COAL_ORE;
    return BLOCK.STONE;
  }

  placeTree(chunk, lx, y, lz) {
    const rnd = hash3(chunk.cx * 16 + lx, y, chunk.cz * 16 + lz);
    const trunk = 4 + Math.floor(rnd * 3);
    for (let i = 0; i < trunk; i++) chunk.set(lx, y + i, lz, BLOCK.LOG);
    const top = y + trunk;
    for (let dy = -2; dy <= 1; dy++) {
      const radius = dy <= 0 ? 2 : 1;
      for (let dx = -radius; dx <= radius; dx++) {
        for (let dz = -radius; dz <= radius; dz++) {
          if (dx === 0 && dz === 0 && dy <= 0) continue;
          if (Math.abs(dx) === radius && Math.abs(dz) === radius && hash3(lx + dx, top + dy, lz + dz) > 0.5) continue;
          const bx = lx + dx;
          const by = top + dy;
          const bz = lz + dz;
          if (by >= 0 && by < HEIGHT && chunk.get(bx, by, bz) === BLOCK.AIR) {
            chunk.set(bx, by, bz, BLOCK.LEAVES);
          }
        }
      }
    }
    return top + 1;
  }

  placeCactus(chunk, lx, y, lz) {
    const h = 2 + Math.floor(hash3(lx, y, lz) * 2);
    for (let i = 0; i < h; i++) chunk.set(lx, y + i, lz, BLOCK.CACTUS);
    return y + h;
  }

  // --- Global block access ---------------------------------------------------
  getBlock(wx, wy, wz) {
    if (wy < 0 || wy >= HEIGHT) return BLOCK.AIR;
    const cx = Math.floor(wx / CHUNK);
    const cz = Math.floor(wz / CHUNK);
    const chunk = this.chunks.get(this.key(cx, cz));
    if (!chunk || !chunk.generated) return BLOCK.AIR;
    const lx = wx - cx * CHUNK;
    const lz = wz - cz * CHUNK;
    return chunk.get(lx, wy, lz);
  }

  setBlock(wx, wy, wz, id) {
    if (wy < 0 || wy >= HEIGHT) return;
    const cx = Math.floor(wx / CHUNK);
    const cz = Math.floor(wz / CHUNK);
    const chunk = this.ensureGenerated(cx, cz);
    const lx = wx - cx * CHUNK;
    const lz = wz - cz * CHUNK;
    chunk.set(lx, wy, lz, id);
    chunk.maxY = Math.max(chunk.maxY, Math.min(HEIGHT - 1, wy + 1));

    this.queueRemesh(cx, cz);
    if (lx === 0) this.queueRemesh(cx - 1, cz);
    if (lx === CHUNK - 1) this.queueRemesh(cx + 1, cz);
    if (lz === 0) this.queueRemesh(cx, cz - 1);
    if (lz === CHUNK - 1) this.queueRemesh(cx, cz + 1);
  }

  queueRemesh(cx, cz) {
    const k = this.key(cx, cz);
    if (!this.chunks.has(k)) return;
    if (!this.remeshQueue.includes(k)) this.remeshQueue.push(k);
  }

  // Surface Y (top non-water solid) at a world column; generates as needed.
  surfaceY(wx, wz) {
    const cx = Math.floor(wx / CHUNK);
    const cz = Math.floor(wz / CHUNK);
    this.ensureGenerated(cx, cz);
    for (let y = HEIGHT - 1; y >= 0; y--) {
      if (isSolid(this.getBlock(wx, y, wz))) return y;
    }
    return SEA_LEVEL;
  }

  // --- Meshing ---------------------------------------------------------------
  buildMesh(cx, cz) {
    const chunk = this.ensureGenerated(cx, cz);
    // Neighbour data must exist so border faces cull correctly.
    this.ensureGenerated(cx - 1, cz);
    this.ensureGenerated(cx + 1, cz);
    this.ensureGenerated(cx, cz - 1);
    this.ensureGenerated(cx, cz + 1);

    const baseX = cx * CHUNK;
    const baseZ = cz * CHUNK;

    const op = { positions: [], normals: [], uvs: [], indices: [] };
    const tr = { positions: [], normals: [], uvs: [], indices: [] };

    for (let y = 0; y <= chunk.maxY; y++) {
      for (let lz = 0; lz < CHUNK; lz++) {
        for (let lx = 0; lx < CHUNK; lx++) {
          const id = chunk.get(lx, y, lz);
          if (id === BLOCK.AIR) continue;
          const pass = passOf(id);
          const buf = pass === 'transparent' ? tr : op;
          const wx = baseX + lx;
          const wz = baseZ + lz;

          for (const face of FACES) {
            const nid = this.getBlock(wx + face.dir[0], y + face.dir[1], wz + face.dir[2]);
            if (nid !== BLOCK.AIR) {
              if (occludes(nid)) continue;
              if (nid === id) continue; // merge same translucent/leaf faces
            }

            const tile = tileForFace(id, face.name);
            const start = buf.positions.length / 3;
            for (const corner of face.corners) {
              buf.positions.push(wx + corner.pos[0], y + corner.pos[1], wz + corner.pos[2]);
              buf.normals.push(face.dir[0], face.dir[1], face.dir[2]);
              const [u, v] = atlasUV(tile, corner.uv[0], corner.uv[1]);
              buf.uvs.push(u, v);
            }
            buf.indices.push(start, start + 1, start + 2, start + 2, start + 1, start + 3);
          }
        }
      }
    }

    chunk.opaqueMesh = this.swapMesh(chunk.opaqueMesh, op, this.matOpaque, cx, cz);
    chunk.transMesh = this.swapMesh(chunk.transMesh, tr, this.matTrans, cx, cz);
    chunk.meshed = true;
  }

  swapMesh(existing, buf, material) {
    if (existing) {
      this.scene.remove(existing);
      existing.geometry.dispose();
    }
    if (buf.indices.length === 0) return null;
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(buf.positions, 3));
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(buf.normals, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(buf.uvs, 2));
    geometry.setIndex(buf.indices);
    geometry.computeBoundingSphere();
    const mesh = new THREE.Mesh(geometry, material);
    this.scene.add(mesh);
    return mesh;
  }

  disposeChunk(chunk) {
    if (chunk.opaqueMesh) {
      this.scene.remove(chunk.opaqueMesh);
      chunk.opaqueMesh.geometry.dispose();
    }
    if (chunk.transMesh) {
      this.scene.remove(chunk.transMesh);
      chunk.transMesh.geometry.dispose();
    }
    this.chunks.delete(this.key(chunk.cx, chunk.cz));
  }

  // --- Streaming -------------------------------------------------------------
  // Loads/meshes chunks near the player and unloads far ones. A small per-call
  // budget keeps frame times smooth (no big hitches).
  update(playerPos, budget = 2) {
    const pcx = Math.floor(playerPos.x / CHUNK);
    const pcz = Math.floor(playerPos.z / CHUNK);

    // Remesh edited chunks first (cheap, keeps edits responsive).
    let work = 0;
    while (this.remeshQueue.length && work < budget + 2) {
      const k = this.remeshQueue.shift();
      const [cx, cz] = k.split(',').map(Number);
      if (this.chunks.has(k)) this.buildMesh(cx, cz);
      work++;
    }

    // Unload chunks outside the keep radius.
    const keep = RENDER_DISTANCE + 1;
    for (const chunk of [...this.chunks.values()]) {
      if (Math.abs(chunk.cx - pcx) > keep || Math.abs(chunk.cz - pcz) > keep) {
        this.disposeChunk(chunk);
      }
    }

    // Find the nearest not-yet-meshed chunk(s) within range and build them.
    const toBuild = [];
    for (let r = 0; r <= RENDER_DISTANCE; r++) {
      for (let dz = -r; dz <= r; dz++) {
        for (let dx = -r; dx <= r; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
          const cx = pcx + dx;
          const cz = pcz + dz;
          const chunk = this.chunks.get(this.key(cx, cz));
          if (!chunk || !chunk.meshed) toBuild.push([cx, cz]);
        }
      }
      if (toBuild.length >= budget) break;
    }
    for (let i = 0; i < Math.min(budget, toBuild.length); i++) {
      this.buildMesh(toBuild[i][0], toBuild[i][1]);
    }
  }

  // True once the chunks immediately around a position are meshed.
  isReady(playerPos) {
    const pcx = Math.floor(playerPos.x / CHUNK);
    const pcz = Math.floor(playerPos.z / CHUNK);
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        const chunk = this.chunks.get(this.key(pcx + dx, pcz + dz));
        if (!chunk || !chunk.meshed) return false;
      }
    }
    return true;
  }
}

import * as THREE from 'three';
import { createNoise2D } from 'simplex-noise';
import {
  BLOCK,
  FACES,
  atlasUV,
  createAtlasTexture,
  isSolid,
  tileForFace,
} from './blocks.js';

export const CHUNK = 16;
export const WORLD_HEIGHT = 40;
export const CHUNKS_X = 8;
export const CHUNKS_Z = 8;
export const WORLD_X = CHUNK * CHUNKS_X;
export const WORLD_Z = CHUNK * CHUNKS_Z;
export const WATER_LEVEL = 10;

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

export class World {
  constructor(scene, seed = 20260730) {
    this.scene = scene;
    this.data = new Uint8Array(WORLD_X * WORLD_HEIGHT * WORLD_Z);
    this.material = new THREE.MeshLambertMaterial({ map: createAtlasTexture() });
    this.chunkMeshes = new Map(); // key `${cx},${cz}` -> THREE.Mesh
    this.rand = mulberry32(seed);
    this.generate(seed);
  }

  index(x, y, z) {
    return y * WORLD_X * WORLD_Z + z * WORLD_X + x;
  }

  inBounds(x, y, z) {
    return (
      x >= 0 &&
      x < WORLD_X &&
      y >= 0 &&
      y < WORLD_HEIGHT &&
      z >= 0 &&
      z < WORLD_Z
    );
  }

  getBlock(x, y, z) {
    if (!this.inBounds(x, y, z)) return BLOCK.AIR;
    return this.data[this.index(x, y, z)];
  }

  setBlockRaw(x, y, z, id) {
    if (!this.inBounds(x, y, z)) return;
    this.data[this.index(x, y, z)] = id;
  }

  // --- Terrain generation ----------------------------------------------------
  generate(seed) {
    const noise2D = createNoise2D(mulberry32(seed));
    const noiseB = createNoise2D(mulberry32(seed + 101));

    const fbm = (x, z) => {
      let amp = 1;
      let freq = 1;
      let sum = 0;
      let norm = 0;
      for (let o = 0; o < 4; o++) {
        sum += amp * noise2D((x * freq) / 90, (z * freq) / 90);
        norm += amp;
        amp *= 0.5;
        freq *= 2;
      }
      return sum / norm;
    };

    const heights = new Int16Array(WORLD_X * WORLD_Z);
    for (let z = 0; z < WORLD_Z; z++) {
      for (let x = 0; x < WORLD_X; x++) {
        const base = 14;
        const h = Math.floor(base + fbm(x, z) * 10 + noiseB(x / 220, z / 220) * 4);
        const clamped = Math.max(4, Math.min(WORLD_HEIGHT - 6, h));
        heights[z * WORLD_X + x] = clamped;
        for (let y = 0; y <= clamped; y++) {
          let id = BLOCK.STONE;
          if (y === clamped) {
            id = clamped <= WATER_LEVEL + 1 ? BLOCK.SAND : BLOCK.GRASS;
          } else if (y >= clamped - 3) {
            id = clamped <= WATER_LEVEL + 1 ? BLOCK.SAND : BLOCK.DIRT;
          }
          this.setBlockRaw(x, y, z, id);
        }
      }
    }

    // Scatter a few trees on grassy ground.
    const treeRand = mulberry32(seed + 555);
    for (let z = 2; z < WORLD_Z - 2; z++) {
      for (let x = 2; x < WORLD_X - 2; x++) {
        const h = heights[z * WORLD_X + x];
        if (this.getBlock(x, h, z) !== BLOCK.GRASS) continue;
        if (treeRand() > 0.012) continue;
        this.placeTree(x, h + 1, z);
      }
    }
  }

  placeTree(x, y, z) {
    const trunk = 4 + Math.floor(this.rand() * 2);
    for (let i = 0; i < trunk; i++) {
      this.setBlockRaw(x, y + i, z, BLOCK.LOG);
    }
    const top = y + trunk;
    for (let dy = -2; dy <= 1; dy++) {
      const radius = dy <= 0 ? 2 : 1;
      for (let dx = -radius; dx <= radius; dx++) {
        for (let dz = -radius; dz <= radius; dz++) {
          if (dx === 0 && dz === 0 && dy <= 0) continue;
          if (Math.abs(dx) === radius && Math.abs(dz) === radius && this.rand() > 0.5) continue;
          const bx = x + dx;
          const by = top + dy;
          const bz = z + dz;
          if (this.getBlock(bx, by, bz) === BLOCK.AIR) {
            this.setBlockRaw(bx, by, bz, BLOCK.LEAVES);
          }
        }
      }
    }
  }

  // --- Meshing ---------------------------------------------------------------
  buildAllChunks() {
    for (let cz = 0; cz < CHUNKS_Z; cz++) {
      for (let cx = 0; cx < CHUNKS_X; cx++) {
        this.buildChunk(cx, cz);
      }
    }
  }

  chunkKey(cx, cz) {
    return `${cx},${cz}`;
  }

  buildChunk(cx, cz) {
    const positions = [];
    const normals = [];
    const uvs = [];
    const indices = [];

    const x0 = cx * CHUNK;
    const z0 = cz * CHUNK;

    for (let y = 0; y < WORLD_HEIGHT; y++) {
      for (let z = z0; z < z0 + CHUNK; z++) {
        for (let x = x0; x < x0 + CHUNK; x++) {
          const id = this.getBlock(x, y, z);
          if (!isSolid(id)) continue;

          for (const face of FACES) {
            const nx = x + face.dir[0];
            const ny = y + face.dir[1];
            const nz = z + face.dir[2];
            if (isSolid(this.getBlock(nx, ny, nz))) continue;

            const tile = tileForFace(id, face.name);
            const base = positions.length / 3;
            for (const corner of face.corners) {
              positions.push(
                x + corner.pos[0],
                y + corner.pos[1],
                z + corner.pos[2],
              );
              normals.push(face.dir[0], face.dir[1], face.dir[2]);
              const [u, v] = atlasUV(tile, corner.uv[0], corner.uv[1]);
              uvs.push(u, v);
            }
            indices.push(base, base + 1, base + 2, base + 2, base + 1, base + 3);
          }
        }
      }
    }

    const key = this.chunkKey(cx, cz);
    const existing = this.chunkMeshes.get(key);
    if (existing) {
      this.scene.remove(existing);
      existing.geometry.dispose();
      this.chunkMeshes.delete(key);
    }

    if (indices.length === 0) return;

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geometry.setIndex(indices);
    geometry.computeBoundingSphere();

    const mesh = new THREE.Mesh(geometry, this.material);
    mesh.name = key;
    this.scene.add(mesh);
    this.chunkMeshes.set(key, mesh);
  }

  // Edit a block and rebuild affected chunk(s).
  setBlock(x, y, z, id) {
    if (!this.inBounds(x, y, z)) return;
    this.setBlockRaw(x, y, z, id);
    const cx = Math.floor(x / CHUNK);
    const cz = Math.floor(z / CHUNK);
    this.buildChunk(cx, cz);
    // Rebuild neighbouring chunk if the edit touched a chunk border.
    const lx = x - cx * CHUNK;
    const lz = z - cz * CHUNK;
    if (lx === 0) this.buildChunk(cx - 1, cz);
    if (lx === CHUNK - 1) this.buildChunk(cx + 1, cz);
    if (lz === 0) this.buildChunk(cx, cz - 1);
    if (lz === CHUNK - 1) this.buildChunk(cx, cz + 1);
  }

  // Column height used to spawn the player on the surface.
  columnTop(x, z) {
    for (let y = WORLD_HEIGHT - 1; y >= 0; y--) {
      if (isSolid(this.getBlock(x, y, z))) return y;
    }
    return 0;
  }
}

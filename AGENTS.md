# Voxel Craft

A browser-based Minecraft-style voxel sandbox built with **Three.js** and **Vite** (vanilla JS, no framework).

Key source files:
- `src/main.js` — entry point: renderer, scene, game loop, input, HUD/hotbar wiring.
- `src/world.js` — fixed 128×128 voxel world (`Uint8Array`), simplex-noise terrain, per-chunk meshing with face culling.
- `src/player.js` — first-person controller: AABB collision, gravity/jump, and DDA voxel raycast for block break/place.
- `src/blocks.js` — block registry and a texture atlas + hotbar swatches generated procedurally on a `<canvas>` at runtime (no image assets are committed).

Commands are defined in `package.json` (`dev`, `build`, `preview`, `lint`). Lint uses ESLint flat config in `eslint.config.js`.

## Cursor Cloud specific instructions

- Dev server: `npm run dev` (Vite, http://localhost:5173, `host: true`). Use `npm run build` for a production bundle and `npm run lint` for ESLint.
- The game only starts after clicking the **"Click to Play"** button, which requests **Pointer Lock**. Camera look/movement and block break/place do nothing until pointer lock is active. For automated GUI testing, drive it via the `computerUse` subagent: click Play, then send key/mouse events.
- Controls: WASD move, Space jump, mouse look, left-click break, right-click place, keys `1`–`8` / scroll to pick a hotbar block.
- All textures are generated at runtime on a canvas, so there are no binary assets and nothing to download; the world is regenerated deterministically from a fixed seed on every load.
- When recording GUI demos, a brief black frame showing a spinning cube logo may appear in the final <1s of the video — that is the VM desktop after the automation hands back control, not an app crash.
- Meshing note: editing a block rebuilds only its chunk (and a neighbour chunk when the edit is on a chunk border), so world edits are cheap and do not require a full rebuild.

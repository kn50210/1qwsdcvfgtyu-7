# Voxel Craft

A browser-based Minecraft-style voxel sandbox built with **Three.js** and **Vite** (vanilla JS, no framework).

Key source files:
- `src/main.js` — entry point: renderer, scene, game loop, input, HUD/hotbar, and the timed event scheduler.
- `src/world.js` — infinite streamed voxel world: per-chunk `Uint8Array` data, simplex-noise terrain (biomes, ores, trees, water), and two-pass meshing (opaque + alpha-blended transparent) with face culling. `World.update(playerPos, budget)` loads/meshes nearby chunks and unloads far ones with a per-frame budget so there are no hitches.
- `src/player.js` — first-person controller: AABB collision, gravity/jump, sprint, swimming/buoyancy, and DDA voxel raycast for block break/place.
- `src/blocks.js` — block registry (21 blocks incl. transparent water/glass/ice and cut-out leaves), plus a texture atlas + hotbar swatches generated procedurally on a `<canvas>` at runtime (no image assets are committed).
- `src/environment.js` — day/night cycle (~150s), sky/fog colour lerp, orbiting sun/moon, star field, and drifting clouds.
- `src/entities.js` — collectible coins (score), wandering critters, and meteor-shower visuals.

Commands are defined in `package.json` (`dev`, `build`, `preview`, `lint`). Lint uses ESLint flat config in `eslint.config.js`.

## Cursor Cloud specific instructions

- Dev server: `npm run dev` (Vite, http://localhost:5173, `host: true`). Use `npm run build` for a production bundle and `npm run lint` for ESLint.
- The game only starts after clicking the **"Click to Play"** button, which requests **Pointer Lock**. Camera look/movement and block break/place do nothing until pointer lock is active. For automated GUI testing, drive it via the `computerUse` subagent: click Play, then send key/mouse events.
- Controls: WASD move, Space jump, mouse look, left-click break, right-click place, keys `1`–`8` / scroll to pick a hotbar block.
- All textures are generated at runtime on a canvas, so there are no binary assets and nothing to download; the world is regenerated deterministically from a fixed seed on every load.
- When recording GUI demos, a brief black frame showing a spinning cube logo may appear in the final <1s of the video — that is the VM desktop after the automation hands back control, not an app crash.
- Meshing note: editing a block rebuilds only its chunk (and a neighbour chunk when the edit is on a chunk border); block edits are queued in `World.remeshQueue` and processed by `World.update` each frame.
- Performance: the VM renders with software WebGL (SwiftShader, no GPU), so the in-HUD FPS understates real hardware. The world streams chunks with a per-frame budget in `World.update`, and fog is tuned to `RENDER_DISTANCE` (`src/environment.js`) to hide distant chunk pop-in — do not widen fog past the streamed radius or edges will show.
- Hotbar has 17 items; number keys `1`–`9` select the first nine, and the mouse wheel (throttled to one slot per flick) reaches the rest. The selected slot, the `Held:` HUD text, and the placed block all derive from a single `selected` index in `src/main.js`.
- Water is non-solid (the player swims/floats in it), so a raycast used for placement passes through water — aim at a solid block when placing.

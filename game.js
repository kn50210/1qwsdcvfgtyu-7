'use strict';

/* ==================== 상수 ==================== */
const TILE = 36;
const COLS = 30;
const ROWS = 20;
const DAY_LENGTH = 12;          // 하루 = 12초
const START_MONEY = 5000;
const BURN_DURATION = 9;        // 화재 지속 시간(초)
const FIRE_DAILY_CHANCE = 0.08; // 소방 커버리지 밖 건물의 하루 화재 확률
const FIRE_GRACE_DAYS = 5;      // 신축 건물의 화재 면제 기간(일)
const SAVE_KEY = 'mongle-city-save-v1';

const BUILDINGS = {
  house:     { name: '주택',   emoji: '🏠', cost: 100, pop: 4,  income: 12, color: '#ffdce5', flammable: true },
  apartment: { name: '아파트', emoji: '🏢', cost: 300, pop: 12, income: 30, color: '#dce6ff', flammable: true },
  shop:      { name: '상점',   emoji: '🏪', cost: 200, income: 35, color: '#fff3c9', flammable: true, dest: true },
  cafe:      { name: '카페',   emoji: '☕', cost: 150, income: 22, color: '#ffe8d1', flammable: true, dest: true },
  school:    { name: '학교',   emoji: '🏫', cost: 300, income: 5,  color: '#e3f6e3', flammable: true, dest: true },
  park:      { name: '공원',   emoji: '🌳', cost: 80,  income: 0,  color: '#d2f0c9', dest: true, happy: 3 },
  police:    { name: '경찰서', emoji: '🚓', cost: 500, upkeep: 15, color: '#d6e4ff', radius: 6, cov: 'police', required: true },
  fire:      { name: '소방서', emoji: '🚒', cost: 500, upkeep: 15, color: '#ffd6d6', radius: 6, cov: 'fire', required: true },
  hospital:  { name: '병원',   emoji: '🏥', cost: 400, upkeep: 15, color: '#ffe2e2', radius: 7, cov: 'hospital' },
};

const TOOL_ORDER = [
  { id: 'road',      name: '도로',   emoji: '🛣️', cost: 10 },
  { id: 'house' }, { id: 'apartment' }, { id: 'shop' }, { id: 'cafe' },
  { id: 'school' }, { id: 'park' }, { id: 'police' }, { id: 'fire' }, { id: 'hospital' },
  { id: 'bulldoze',  name: '철거',   emoji: '🧹', cost: 5 },
];

const CITIZEN_COLORS = ['#ffb3c1', '#ffd6a5', '#fdffb6', '#caffbf', '#9bf6ff', '#bdb2ff', '#ffc6ff', '#a0c4ff'];

/* ==================== 상태 ==================== */
const grid = [];            // grid[y][x] = { type: 'grass'|'road'|'rubble'|건물키, burn: null|{t} }
let money = START_MONEY;
let day = 1;
let dayTimer = 0;
let happiness = 50;
let population = 0;
let tool = 'road';
let covPolice, covFire, covHospital; // Uint8Array(COLS*ROWS)

const walkers = [];   // 시민
const cars = [];      // 자동차
const particles = [];

let staticDirty = true;
let mouseTile = null;
let dragging = false;
let lastDragTile = null;
const hintShown = { police: false, fire: false, road: false };

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const staticCanvas = document.createElement('canvas');
staticCanvas.width = canvas.width;
staticCanvas.height = canvas.height;
const sctx = staticCanvas.getContext('2d');

/* ==================== 유틸 ==================== */
const inb = (x, y) => x >= 0 && y >= 0 && x < COLS && y < ROWS;
const cell = (x, y) => grid[y][x];
const idx = (x, y) => y * COLS + x;
const isRoad = (x, y) => inb(x, y) && cell(x, y).type === 'road';
const isBuilding = (x, y) => inb(x, y) && !!BUILDINGS[cell(x, y).type];
const rand = (a, b) => a + Math.random() * (b - a);
const choice = (arr) => arr[Math.floor(Math.random() * arr.length)];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const DIRS = [[0, -1], [1, 0], [0, 1], [-1, 0]];

// 결정적 의사난수 (풀밭 장식용)
const hash2 = (x, y) => {
  let h = (x * 374761393 + y * 668265263) | 0;
  h = (h ^ (h >> 13)) * 1274126177;
  return ((h ^ (h >> 16)) >>> 0) / 4294967295;
};

function adjacentRoad(x, y) {
  for (const [dx, dy] of DIRS) {
    if (isRoad(x + dx, y + dy)) return { x: x + dx, y: y + dy };
  }
  return null;
}

function buildingStatus(x, y) {
  const c = cell(x, y);
  const def = BUILDINGS[c.type];
  if (!def) return null;
  const connected = !!adjacentRoad(x, y);
  return {
    def, connected,
    police: !!covPolice[idx(x, y)],
    fire: !!covFire[idx(x, y)],
    hospital: !!covHospital[idx(x, y)],
    burning: !!c.burn,
  };
}

// 주민이 살 수 있는 활성 주거 건물인가 (도로 연결 + 경찰/소방 커버 + 화재 아님)
function isActiveHome(x, y) {
  const s = buildingStatus(x, y);
  return !!(s && s.def.pop && s.connected && s.police && s.fire && !s.burning);
}

function isActiveDest(x, y) {
  const s = buildingStatus(x, y);
  return !!(s && s.def.dest && s.connected && !s.burning);
}

/* ==================== 초기화 ==================== */
function initGrid() {
  grid.length = 0;
  for (let y = 0; y < ROWS; y++) {
    const row = [];
    for (let x = 0; x < COLS; x++) row.push({ type: 'grass', burn: null });
    grid.push(row);
  }
}

/* ==================== 커버리지 / 통계 ==================== */
function recomputeCoverage() {
  covPolice = new Uint8Array(COLS * ROWS);
  covFire = new Uint8Array(COLS * ROWS);
  covHospital = new Uint8Array(COLS * ROWS);
  for (let y = 0; y < ROWS; y++) {
    for (let x = 0; x < COLS; x++) {
      const def = BUILDINGS[cell(x, y).type];
      if (!def || !def.cov || cell(x, y).burn) continue;
      const arr = def.cov === 'police' ? covPolice : def.cov === 'fire' ? covFire : covHospital;
      const r = def.radius;
      for (let yy = Math.max(0, y - r); yy <= Math.min(ROWS - 1, y + r); yy++) {
        for (let xx = Math.max(0, x - r); xx <= Math.min(COLS - 1, x + r); xx++) {
          if ((xx - x) * (xx - x) + (yy - y) * (yy - y) <= r * r) arr[idx(xx, yy)] = 1;
        }
      }
    }
  }
}

function recomputeStats() {
  let pop = 0, homes = 0, homesPolice = 0, homesFire = 0, parks = 0, hospHomes = 0, burning = 0;
  for (let y = 0; y < ROWS; y++) {
    for (let x = 0; x < COLS; x++) {
      const c = cell(x, y);
      const def = BUILDINGS[c.type];
      if (!def) continue;
      if (c.burn) burning++;
      if (def.pop) {
        homes++;
        const s = buildingStatus(x, y);
        if (s.police) homesPolice++;
        if (s.fire) homesFire++;
        if (s.hospital) hospHomes++;
        if (isActiveHome(x, y)) pop += def.pop;
      }
      if (c.type === 'park' && adjacentRoad(x, y)) parks++;
    }
  }
  population = pop;

  let h = 50;
  h += Math.min(parks * 3, 15);
  if (homes > 0) {
    h += (homesPolice / homes) * 15;
    h += (homesFire / homes) * 15;
    h += (hospHomes / homes) * 10;
  }
  h -= burning * 6;
  happiness = Math.round(clamp(h, 0, 100));

  updateHUD(homes, homesPolice, homesFire);
}

function updateHUD(homes, homesPolice, homesFire) {
  document.getElementById('stat-money').textContent = money.toLocaleString();
  document.getElementById('stat-pop').textContent = population.toLocaleString();
  document.getElementById('stat-happy').textContent = happiness;
  document.getElementById('stat-day').textContent = day;
  const face = happiness >= 75 ? '😊' : happiness >= 50 ? '🙂' : happiness >= 25 ? '😐' : '😢';
  document.getElementById('stat-happy-face').textContent = face;

  const bp = document.getElementById('badge-police');
  const bf = document.getElementById('badge-fire');
  document.getElementById('stat-police').textContent = `${homesPolice}/${homes}`;
  document.getElementById('stat-fire').textContent = `${homesFire}/${homes}`;
  bp.classList.toggle('ok', homes > 0 && homesPolice === homes);
  bp.classList.toggle('bad', homes > 0 && homesPolice < homes);
  bf.classList.toggle('ok', homes > 0 && homesFire === homes);
  bf.classList.toggle('bad', homes > 0 && homesFire < homes);
}

function onGridChanged() {
  recomputeCoverage();
  recomputeStats();
  staticDirty = true;
  scheduleSave();
}

/* ==================== 배치 / 철거 ==================== */
function toolCost(id) {
  if (id === 'road') return 10;
  if (id === 'bulldoze') return 5;
  return BUILDINGS[id] ? BUILDINGS[id].cost : 0;
}

function canPlace(id, x, y) {
  if (!inb(x, y)) return false;
  const t = cell(x, y).type;
  if (id === 'bulldoze') return t !== 'grass';
  return t === 'grass';
}

function place(id, x, y) {
  if (!canPlace(id, x, y)) return false;
  const cost = toolCost(id);
  if (money < cost) {
    toast('💸 자금이 부족해요!');
    return false;
  }
  money -= cost;
  const c = cell(x, y);

  if (id === 'bulldoze') {
    removeWalkersOnTile(x, y);
    c.type = 'grass';
    c.burn = null;
    poof(x, y, '#cfcfcf');
  } else if (id === 'road') {
    c.type = 'road';
    poof(x, y, '#e8e8f0');
  } else {
    c.type = id;
    c.builtDay = day;
    poof(x, y, BUILDINGS[id].color);
    afterBuildHints(id, x, y);
  }

  onGridChanged();
  return true;
}

function afterBuildHints(id, x, y) {
  const s = buildingStatus(x, y);
  if (!s.connected && !hintShown.road) {
    hintShown.road = true;
    toast('⚠️ 건물은 도로 옆에 있어야 작동해요!');
  }
  if (BUILDINGS[id].pop) {
    if (!s.police && !hintShown.police) {
      hintShown.police = true;
      toast('🚨 경찰서가 필요해요! 커버리지 안에 있어야 주민이 이사와요.');
    }
    if (!s.fire && !hintShown.fire) {
      hintShown.fire = true;
      toast('🧯 소방서가 없으면 불이 날 수 있어요!');
    }
  }
  if (id === 'police') toast('🚓 경찰서 완공! 마을이 안전해졌어요.');
  if (id === 'fire') toast('🚒 소방서 완공! 화재 걱정 끝!');
}

// 도로 철거 시 그 위를 지나는 시민/차 정리
function removeWalkersOnTile(x, y) {
  for (let i = walkers.length - 1; i >= 0; i--) {
    const w = walkers[i];
    if (w.path.some(p => p.x === x && p.y === y)) walkers.splice(i, 1);
  }
  for (let i = cars.length - 1; i >= 0; i--) {
    const c = cars[i];
    if ((c.tx === x && c.ty === y) || (c.nx === x && c.ny === y)) cars.splice(i, 1);
  }
}

/* ==================== 길찾기 (BFS) ==================== */
function bfsPath(sx, sy, gx, gy) {
  if (!isRoad(sx, sy) || !isRoad(gx, gy)) return null;
  const prev = new Int32Array(COLS * ROWS).fill(-1);
  const visited = new Uint8Array(COLS * ROWS);
  const queue = [[sx, sy]];
  visited[idx(sx, sy)] = 1;
  while (queue.length) {
    const [x, y] = queue.shift();
    if (x === gx && y === gy) {
      const path = [];
      let cur = idx(gx, gy);
      while (cur !== -1) {
        path.push({ x: cur % COLS, y: Math.floor(cur / COLS) });
        cur = prev[cur];
      }
      return path.reverse();
    }
    for (const [dx, dy] of DIRS) {
      const nx = x + dx, ny = y + dy;
      if (isRoad(nx, ny) && !visited[idx(nx, ny)]) {
        visited[idx(nx, ny)] = 1;
        prev[idx(nx, ny)] = idx(x, y);
        queue.push([nx, ny]);
      }
    }
  }
  return null;
}

/* ==================== 시민 ==================== */
let walkerSpawnTimer = 0;

function collectTiles(predicate) {
  const out = [];
  for (let y = 0; y < ROWS; y++) {
    for (let x = 0; x < COLS; x++) if (predicate(x, y)) out.push({ x, y });
  }
  return out;
}

function trySpawnWalker() {
  const homes = collectTiles(isActiveHome);
  if (!homes.length) return;
  const dests = collectTiles(isActiveDest);
  if (!dests.length) return;

  const home = choice(homes);
  const dest = choice(dests);
  const hr = adjacentRoad(home.x, home.y);
  const dr = adjacentRoad(dest.x, dest.y);
  if (!hr || !dr) return;
  const path = bfsPath(hr.x, hr.y, dr.x, dr.y);
  if (!path || path.length < 2) return;

  walkers.push({
    path,
    seg: 0,
    t: 0,
    speed: rand(38, 52),
    lane: rand(-7, 7),
    color: choice(CITIZEN_COLORS),
    phase: 'go',           // go → dwell → back
    dwell: rand(1.5, 3.5),
    bob: rand(0, Math.PI * 2),
  });
}

function walkerPos(w) {
  const a = w.path[w.seg], b = w.path[Math.min(w.seg + 1, w.path.length - 1)];
  const ax = a.x * TILE + TILE / 2, ay = a.y * TILE + TILE / 2;
  const bx = b.x * TILE + TILE / 2, by = b.y * TILE + TILE / 2;
  const dx = bx - ax, dy = by - ay;
  const len = Math.hypot(dx, dy) || 1;
  // 진행 방향의 수직 방향으로 살짝 비껴 걷기 (인도 느낌)
  const px = -dy / len * w.lane, py = dx / len * w.lane;
  return { x: ax + dx * w.t + px, y: ay + dy * w.t + py };
}

function updateWalkers(dt) {
  const maxWalkers = clamp(Math.floor(population / 2), 0, 40);
  walkerSpawnTimer -= dt;
  if (walkerSpawnTimer <= 0 && walkers.length < maxWalkers) {
    trySpawnWalker();
    walkerSpawnTimer = 0.7;
  }

  for (let i = walkers.length - 1; i >= 0; i--) {
    const w = walkers[i];
    w.bob += dt * 10;

    if (w.phase === 'dwell') {
      w.dwell -= dt;
      if (w.dwell <= 0) {
        w.phase = 'back';
        w.path.reverse();
        w.seg = 0;
        w.t = 0;
      }
      continue;
    }

    if (w.seg >= w.path.length - 1) {
      if (w.phase === 'go') w.phase = 'dwell';
      else walkers.splice(i, 1);
      continue;
    }

    const a = w.path[w.seg], b = w.path[w.seg + 1];
    // 경로 위 도로가 철거되었으면 소멸
    if (!isRoad(b.x, b.y)) { walkers.splice(i, 1); continue; }
    w.t += (w.speed * dt) / TILE;
    if (w.t >= 1) { w.t = 0; w.seg++; }
    void a;
  }
}

/* ==================== 자동차 ==================== */
function countRoads() {
  let n = 0;
  for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) if (cell(x, y).type === 'road') n++;
  return n;
}

function hasBuilding(type) {
  for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) {
    if (cell(x, y).type === type && !cell(x, y).burn) return true;
  }
  return false;
}

function manageCars() {
  const roads = collectTiles((x, y) => isRoad(x, y));
  const wantNormal = Math.min(Math.floor(roads.length / 12), 7);
  const wantPolice = hasBuilding('police') && roads.length >= 6 ? 1 : 0;
  const wantFire = hasBuilding('fire') && roads.length >= 6 ? 1 : 0;

  const spawn = (kind) => {
    if (!roads.length) return;
    const r = choice(roads);
    cars.push({
      kind, tx: r.x, ty: r.y, nx: r.x, ny: r.y, t: 1,
      speed: kind === 'car' ? rand(65, 85) : rand(85, 105),
      color: choice(['#ffadad', '#a0c4ff', '#caffbf', '#ffd6a5', '#bdb2ff']),
      blink: 0,
    });
  };

  const count = (kind) => cars.filter(c => c.kind === kind).length;
  while (count('car') < wantNormal) spawn('car');
  while (count('car') > wantNormal) cars.splice(cars.findIndex(c => c.kind === 'car'), 1);
  while (count('police') < wantPolice) spawn('police');
  while (count('police') > wantPolice) cars.splice(cars.findIndex(c => c.kind === 'police'), 1);
  while (count('fire') < wantFire) spawn('fire');
  while (count('fire') > wantFire) cars.splice(cars.findIndex(c => c.kind === 'fire'), 1);
}

function updateCars(dt) {
  for (let i = cars.length - 1; i >= 0; i--) {
    const c = cars[i];
    c.blink += dt * 6;
    c.t += (c.speed * dt) / TILE;
    if (c.t >= 1) {
      c.tx = c.nx; c.ty = c.ny; c.t = 0;
      if (!isRoad(c.tx, c.ty)) { cars.splice(i, 1); continue; }
      // 다음 타일 선택: 후진은 최후의 수단
      const back = { x: c.tx - (c.nx - c.tx), y: c.ty - (c.ny - c.ty) };
      const options = [];
      for (const [dx, dy] of DIRS) {
        const nx = c.tx + dx, ny = c.ty + dy;
        if (isRoad(nx, ny) && !(nx === back.x && ny === back.y)) options.push({ x: nx, y: ny });
      }
      let next;
      if (options.length) next = choice(options);
      else if (isRoad(back.x, back.y)) next = back;
      else { cars.splice(i, 1); continue; }
      c.nx = next.x; c.ny = next.y;
    }
  }
}

/* ==================== 화재 ==================== */
function updateFires(dt) {
  for (let y = 0; y < ROWS; y++) {
    for (let x = 0; x < COLS; x++) {
      const c = cell(x, y);
      if (!c.burn) continue;
      // 새로 소방서를 지어 커버되면 진압!
      if (covFire[idx(x, y)]) {
        c.burn = null;
        toast('🚒 소방대가 화재를 진압했어요!');
        poof(x, y, '#bfe3ff');
        onGridChanged();
        continue;
      }
      c.burn.t += dt;
      if (c.burn.t >= BURN_DURATION) {
        c.burn = null;
        c.type = 'rubble';
        toast('💔 건물이 불타 무너졌어요… 철거 후 다시 지어주세요.');
        onGridChanged();
      }
    }
  }
}

function dailyFireCheck() {
  for (let y = 0; y < ROWS; y++) {
    for (let x = 0; x < COLS; x++) {
      const c = cell(x, y);
      const def = BUILDINGS[c.type];
      if (!def || !def.flammable || c.burn) continue;
      if (day - (c.builtDay || 0) < FIRE_GRACE_DAYS) continue; // 신축 유예
      if (!covFire[idx(x, y)] && Math.random() < FIRE_DAILY_CHANCE) {
        c.burn = { t: 0 };
        toast(`🔥 ${def.name}에 불이 났어요! 소방서 커버리지가 필요해요!`);
      }
    }
  }
}

/* ==================== 하루 / 경제 ==================== */
function dayTick() {
  day++;
  let income = 0, upkeep = 0;
  for (let y = 0; y < ROWS; y++) {
    for (let x = 0; x < COLS; x++) {
      const s = buildingStatus(x, y);
      if (!s || s.burning) continue;
      if (s.def.upkeep) upkeep += s.def.upkeep;
      if (!s.connected) continue;
      if (s.def.pop) {
        if (isActiveHome(x, y)) income += s.def.income;
      } else if (s.def.income) {
        income += s.def.income;
      }
    }
  }
  income += population * 2;
  const mult = 0.5 + happiness / 100;
  const total = Math.round(income * mult) - upkeep;
  money += total;
  if (total !== 0) toast(`📅 ${day}일차 · ${total >= 0 ? '수입' : '적자'} ${total >= 0 ? '+' : ''}${total.toLocaleString()}💰`);

  dailyFireCheck();
  recomputeStats();
  scheduleSave();
}

/* ==================== 파티클 / 토스트 ==================== */
function poof(x, y, color) {
  const cx = x * TILE + TILE / 2, cy = y * TILE + TILE / 2;
  for (let i = 0; i < 8; i++) {
    const a = rand(0, Math.PI * 2);
    particles.push({
      x: cx, y: cy,
      vx: Math.cos(a) * rand(30, 80), vy: Math.sin(a) * rand(30, 80) - 30,
      life: rand(0.4, 0.7), maxLife: 0.7, r: rand(2, 5), color,
    });
  }
}

function updateParticles(dt) {
  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i];
    p.life -= dt;
    if (p.life <= 0) { particles.splice(i, 1); continue; }
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vy += 120 * dt;
  }
}

function toast(msg) {
  const box = document.getElementById('toasts');
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = msg;
  box.appendChild(el);
  setTimeout(() => el.remove(), 3800);
  while (box.children.length > 5) box.firstChild.remove();
}

/* ==================== 렌더링: 정적 레이어 ==================== */
function roundRect(c, x, y, w, h, r) {
  c.beginPath();
  c.moveTo(x + r, y);
  c.arcTo(x + w, y, x + w, y + h, r);
  c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r);
  c.arcTo(x, y, x + w, y, r);
  c.closePath();
}

/* ==================== 3D 건물 그리기 ==================== */
// 캐비닛 투영 깊이 벡터 (오른쪽 위로 들어가는 느낌)
const DX = 7, DY = -5;

function shade(hex, pct) {
  const n = parseInt(hex.slice(1), 16);
  let r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
  if (pct >= 0) { r += (255 - r) * pct; g += (255 - g) * pct; b += (255 - b) * pct; }
  else { r *= 1 + pct; g *= 1 + pct; b *= 1 + pct; }
  return `rgb(${r | 0},${g | 0},${b | 0})`;
}

function poly(g, pts, fill) {
  g.fillStyle = fill;
  g.beginPath();
  g.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) g.lineTo(pts[i][0], pts[i][1]);
  g.closePath();
  g.fill();
}

// 앞면 + 오른쪽 면 + 윗면으로 이루어진 입체 상자
function box3d(g, x, yb, w, h, color) {
  poly(g, [[x + w, yb - h], [x + w + DX, yb - h + DY], [x + w + DX, yb + DY], [x + w, yb]], shade(color, -0.34));
  poly(g, [[x, yb - h], [x + DX, yb - h + DY], [x + w + DX, yb - h + DY], [x + w, yb - h]], shade(color, 0.42));
  g.fillStyle = color;
  g.fillRect(x, yb - h, w, h);
  // 실루엣 + 모서리 윤곽선으로 입체감 강조
  g.strokeStyle = '#00000038';
  g.lineWidth = 1;
  g.beginPath();
  g.moveTo(x, yb);
  g.lineTo(x, yb - h);
  g.lineTo(x + DX, yb - h + DY);
  g.lineTo(x + w + DX, yb - h + DY);
  g.lineTo(x + w + DX, yb + DY);
  g.lineTo(x + w, yb);
  g.closePath();
  g.stroke();
  g.beginPath();
  g.moveTo(x, yb - h);
  g.lineTo(x + w, yb - h);
  g.lineTo(x + w, yb);
  g.moveTo(x + w, yb - h);
  g.lineTo(x + w + DX, yb - h + DY);
  g.stroke();
}

function windowRect(g, x, y, w, h) {
  g.fillStyle = '#dff0ff';
  g.fillRect(x, y, w, h);
  g.fillStyle = '#ffffff88';
  g.fillRect(x, y, w, h / 2.5);
  g.strokeStyle = '#ffffffdd';
  g.lineWidth = 1;
  g.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
}

function emojiSign(g, cx, cy, emoji) {
  g.fillStyle = '#fffdf7';
  roundRect(g, cx - 6.5, cy - 6.5, 13, 13, 3);
  g.fill();
  g.strokeStyle = '#00000022';
  g.lineWidth = 1;
  g.stroke();
  g.font = '9px serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(emoji, cx, cy + 1);
}

function drawBuilding3D(g, x, y, type, s) {
  const px = x * TILE, py = y * TILE;
  const yb = py + TILE - 3;   // 건물 밑변
  const bx = px + 3, bw = 24; // 앞면 왼쪽 x / 너비

  if (!s.connected) g.globalAlpha = 0.55;

  // 바닥 그림자 (건물이 떠 보이지 않게 오른쪽으로 길게)
  g.fillStyle = '#0000001e';
  g.beginPath();
  g.ellipse(px + TILE / 2 + 4, yb + 1, TILE / 2 - 1, 5, 0, 0, Math.PI * 2);
  g.fill();

  switch (type) {
    case 'house': {
      const wall = '#fff3e2', roof = '#ff8fae';
      box3d(g, bx, yb, bw, 14, wall);
      g.fillStyle = '#c98a5b';
      g.fillRect(bx + 3, yb - 9, 6, 9);
      g.fillStyle = '#8a5a36';
      g.fillRect(bx + 7, yb - 5.5, 1.6, 1.6);
      windowRect(g, bx + 13, yb - 10, 8, 6);
      // 굴뚝 (지붕보다 먼저 → 지붕 뒤로 살짝)
      g.fillStyle = '#e0b18a';
      g.fillRect(bx + bw - 6, yb - 26, 4, 9);
      g.strokeStyle = '#00000030';
      g.strokeRect(bx + bw - 6, yb - 26, 4, 9);
      // 박공 + 오른쪽 지붕 경사면
      poly(g, [[bx - 2, yb - 14], [bx + bw + 2, yb - 14], [bx + bw / 2, yb - 27]], roof);
      poly(g, [[bx + bw / 2, yb - 27], [bx + bw / 2 + DX, yb - 27 + DY], [bx + bw + 2 + DX, yb - 14 + DY], [bx + bw + 2, yb - 14]], shade(roof, -0.3));
      g.strokeStyle = shade(roof, -0.45);
      g.lineWidth = 1.5;
      g.beginPath();
      g.moveTo(bx - 2, yb - 13.5);
      g.lineTo(bx + bw + 2, yb - 13.5);
      g.moveTo(bx + bw / 2, yb - 27);
      g.lineTo(bx + bw / 2 + DX, yb - 27 + DY);
      g.stroke();
      break;
    }
    case 'apartment': {
      const c = '#a9c3f5';
      box3d(g, bx, yb, bw, 30, c);
      box3d(g, bx + 3, yb - 30, 9, 5, shade(c, 0.15)); // 옥탑방
      for (let r = 0; r < 3; r++) {
        for (let col = 0; col < 2; col++) windowRect(g, bx + 3 + col * 12, yb - 27 + r * 8, 7, 5.5);
      }
      g.fillStyle = '#68809f';
      g.fillRect(bx + 9, yb - 5, 7, 5);
      break;
    }
    case 'shop': {
      const c = '#ffdf96';
      box3d(g, bx, yb, bw, 15, c);
      windowRect(g, bx + 2, yb - 10, 11, 7);
      g.fillStyle = '#a5744c';
      g.fillRect(bx + 16, yb - 9, 6, 9);
      for (let i = 0; i < 6; i++) { // 줄무늬 차양
        g.fillStyle = i % 2 ? '#ffffff' : '#ff9558';
        g.fillRect(bx - 1 + i * (bw + 2) / 6, yb - 17, (bw + 2) / 6, 5);
      }
      g.strokeStyle = '#00000025';
      g.strokeRect(bx - 1, yb - 17, bw + 2, 5);
      g.fillStyle = '#00000015';
      g.fillRect(bx - 1, yb - 12, bw + 2, 2);
      emojiSign(g, bx + bw / 2, yb - 23, '🏪');
      break;
    }
    case 'cafe': {
      const c = '#f7d9b4';
      box3d(g, bx, yb, bw, 15, c);
      windowRect(g, bx + 2, yb - 10, 10, 7);
      g.fillStyle = '#8a5a36';
      g.fillRect(bx + 15, yb - 9, 6, 9);
      for (let i = 0; i < 6; i++) {
        g.fillStyle = i % 2 ? '#ffffff' : '#b97a4d';
        g.fillRect(bx - 1 + i * (bw + 2) / 6, yb - 17, (bw + 2) / 6, 5);
      }
      g.strokeStyle = '#00000025';
      g.strokeRect(bx - 1, yb - 17, bw + 2, 5);
      g.fillStyle = '#00000015';
      g.fillRect(bx - 1, yb - 12, bw + 2, 2);
      emojiSign(g, bx + bw / 2, yb - 23, '☕');
      break;
    }
    case 'school': {
      const c = '#c8e5c1';
      box3d(g, bx - 1, yb, bw + 2, 19, c);
      for (let i = 0; i < 3; i++) windowRect(g, bx + 1 + i * 8, yb - 12, 6, 6);
      g.fillStyle = '#9a6b47';
      g.fillRect(bx + bw - 5, yb - 7, 6, 7);
      // 시계
      g.fillStyle = '#ffffff';
      g.beginPath();
      g.arc(bx + bw / 2, yb - 15.5, 3, 0, Math.PI * 2);
      g.fill();
      g.strokeStyle = '#5f8757';
      g.lineWidth = 1;
      g.stroke();
      g.beginPath();
      g.moveTo(bx + bw / 2, yb - 15.5);
      g.lineTo(bx + bw / 2, yb - 17.5);
      g.moveTo(bx + bw / 2, yb - 15.5);
      g.lineTo(bx + bw / 2 + 1.8, yb - 15.5);
      g.stroke();
      // 깃발
      g.strokeStyle = '#8d6e63';
      g.lineWidth = 1.5;
      g.beginPath();
      g.moveTo(bx + 2, yb - 19);
      g.lineTo(bx + 2, yb - 28);
      g.stroke();
      poly(g, [[bx + 2, yb - 28], [bx + 10, yb - 25.5], [bx + 2, yb - 23]], '#ff6b6b');
      break;
    }
    case 'police': {
      const c = '#9fbdf2';
      box3d(g, bx, yb, bw, 17, c);
      g.fillStyle = '#4a70c9';
      g.fillRect(bx, yb - 12.5, bw, 3);
      windowRect(g, bx + 2, yb - 8, 6, 6);
      windowRect(g, bx + 16, yb - 8, 6, 6);
      g.fillStyle = '#3a4c73';
      g.fillRect(bx + 10, yb - 7, 5, 7);
      // 경광등
      g.fillStyle = '#ff5252';
      g.fillRect(bx + 4, yb - 21, 4, 4);
      g.fillStyle = '#448aff';
      g.fillRect(bx + 8.5, yb - 21, 4, 4);
      g.strokeStyle = '#00000030';
      g.strokeRect(bx + 4, yb - 21, 8.5, 4);
      emojiSign(g, bx + bw - 4, yb - 24, '🚓');
      break;
    }
    case 'fire': {
      const c = '#f59a9a';
      box3d(g, bx, yb, bw, 17, c);
      g.fillStyle = '#ffffff';
      g.fillRect(bx, yb - 13.5, bw, 3);
      // 차고 문
      g.fillStyle = '#f2ecdf';
      g.fillRect(bx + 2, yb - 10, 12, 10);
      g.strokeStyle = '#c5bcac';
      g.lineWidth = 1;
      g.beginPath();
      g.moveTo(bx + 2, yb - 7);
      g.lineTo(bx + 14, yb - 7);
      g.moveTo(bx + 2, yb - 3.5);
      g.lineTo(bx + 14, yb - 3.5);
      g.stroke();
      g.strokeStyle = '#00000030';
      g.strokeRect(bx + 2, yb - 10, 12, 10);
      windowRect(g, bx + 17, yb - 9, 5.5, 5.5);
      // 종
      g.fillStyle = '#ffd24a';
      g.beginPath();
      g.arc(bx + 5, yb - 19.5, 2.2, 0, Math.PI * 2);
      g.fill();
      g.strokeStyle = '#00000030';
      g.stroke();
      emojiSign(g, bx + bw - 4, yb - 24, '🚒');
      break;
    }
    case 'hospital': {
      const c = '#fbfbff';
      box3d(g, bx, yb, bw, 24, c);
      g.fillStyle = '#ff6b6b';
      g.fillRect(bx + bw / 2 - 2, yb - 21.5, 4, 10);
      g.fillRect(bx + bw / 2 - 5, yb - 18.5, 10, 4);
      windowRect(g, bx + 2, yb - 10, 6, 5.5);
      windowRect(g, bx + 16, yb - 10, 6, 5.5);
      windowRect(g, bx + 9, yb - 7, 6.5, 7); // 유리 출입문
      break;
    }
    case 'park': {
      // 잔디 언덕
      g.fillStyle = '#b9e39b';
      g.beginPath();
      g.ellipse(px + TILE / 2, yb - 3, 15, 7.5, 0, 0, Math.PI * 2);
      g.fill();
      // 나무: 줄기(옆면 포함) + 2단 수풀
      g.fillStyle = '#8d6844';
      g.fillRect(px + 17, py + 15, 2, 13);
      g.fillStyle = '#a97c50';
      g.fillRect(px + 13, py + 15, 4, 13);
      g.fillStyle = '#4c9c4c';
      g.beginPath();
      g.arc(px + 17.5, py + 12.5, 9.5, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = '#6fbe6f';
      g.beginPath();
      g.arc(px + 15.5, py + 9, 7, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = '#a8e6a0';
      g.beginPath();
      g.arc(px + 12, py + 6.5, 3, 0, Math.PI * 2);
      g.fill();
      // 덤불
      g.fillStyle = '#7cc47c';
      g.beginPath();
      g.arc(px + 28, py + 26, 5, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = '#b2e3b2';
      g.beginPath();
      g.arc(px + 26, py + 24, 2, 0, Math.PI * 2);
      g.fill();
      // 꽃
      g.fillStyle = '#ff9db3';
      g.beginPath();
      g.arc(px + 7, py + 28, 1.8, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = '#ffd24a';
      g.beginPath();
      g.arc(px + 24, py + 31, 1.8, 0, Math.PI * 2);
      g.fill();
      break;
    }
  }

  g.globalAlpha = 1;
}

function renderStatic() {
  // 풀밭
  for (let y = 0; y < ROWS; y++) {
    for (let x = 0; x < COLS; x++) {
      sctx.fillStyle = (x + y) % 2 === 0 ? '#cdeeb2' : '#c3e8a5';
      sctx.fillRect(x * TILE, y * TILE, TILE, TILE);
      const c = cell(x, y);
      if (c.type === 'grass') {
        const h = hash2(x, y);
        if (h < 0.08) {
          sctx.font = '11px serif';
          sctx.textAlign = 'center';
          sctx.textBaseline = 'middle';
          sctx.fillText(h < 0.04 ? '🌼' : '🌸', x * TILE + TILE * (0.3 + h * 4 % 0.4), y * TILE + TILE * 0.6);
        } else if (h > 0.9) {
          sctx.fillStyle = '#a9d989';
          sctx.beginPath();
          sctx.arc(x * TILE + TILE * 0.5, y * TILE + TILE * 0.5, 3, 0, Math.PI * 2);
          sctx.fill();
        }
      }
    }
  }

  // 도로
  for (let y = 0; y < ROWS; y++) {
    for (let x = 0; x < COLS; x++) {
      if (cell(x, y).type !== 'road') continue;
      const px = x * TILE, py = y * TILE;
      sctx.fillStyle = '#cbccd6';
      sctx.fillRect(px, py, TILE, TILE);
      // 연석
      sctx.fillStyle = '#b4b5c2';
      if (!isRoad(x, y - 1)) sctx.fillRect(px, py, TILE, 3);
      if (!isRoad(x, y + 1)) sctx.fillRect(px, py + TILE - 3, TILE, 3);
      if (!isRoad(x - 1, y)) sctx.fillRect(px, py, 3, TILE);
      if (!isRoad(x + 1, y)) sctx.fillRect(px + TILE - 3, py, 3, TILE);
      // 중앙 점선
      sctx.strokeStyle = '#ffffffcc';
      sctx.lineWidth = 2;
      sctx.setLineDash([5, 6]);
      const cx = px + TILE / 2, cy = py + TILE / 2;
      sctx.beginPath();
      if (isRoad(x - 1, y) || isRoad(x + 1, y)) { sctx.moveTo(px, cy); sctx.lineTo(px + TILE, cy); }
      if (isRoad(x, y - 1) || isRoad(x, y + 1)) { sctx.moveTo(cx, py); sctx.lineTo(cx, py + TILE); }
      if (!isRoad(x - 1, y) && !isRoad(x + 1, y) && !isRoad(x, y - 1) && !isRoad(x, y + 1)) {
        sctx.moveTo(px + 6, cy); sctx.lineTo(px + TILE - 6, cy);
      }
      sctx.stroke();
      sctx.setLineDash([]);
    }
  }

  // 건물 & 잔해
  sctx.textAlign = 'center';
  for (let y = 0; y < ROWS; y++) {
    for (let x = 0; x < COLS; x++) {
      const c = cell(x, y);
      const px = x * TILE, py = y * TILE;

      if (c.type === 'rubble') {
        sctx.fillStyle = '#8d8177';
        roundRect(sctx, px + 4, py + 4, TILE - 8, TILE - 8, 7);
        sctx.fill();
        sctx.font = '17px serif';
        sctx.textBaseline = 'middle';
        sctx.fillText('🚧', px + TILE / 2, py + TILE / 2 + 1);
        continue;
      }

      const def = BUILDINGS[c.type];
      if (!def) continue;
      const s = buildingStatus(x, y);

      drawBuilding3D(sctx, x, y, c.type, s);

      // 경고 배지
      sctx.font = '11px serif';
      sctx.textAlign = 'center';
      sctx.textBaseline = 'middle';
      let bx = px + TILE - 8;
      const drawBadge = (e) => { sctx.fillText(e, bx, py + 9); bx -= 11; };
      if (!s.connected) drawBadge('⚠️');
      else {
        if (def.pop && !s.police) drawBadge('🚨');
        if (def.flammable && !s.fire) drawBadge('🧯');
      }
    }
  }
}

/* ==================== 렌더링: 동적 레이어 ==================== */
function drawCoverageOverlay() {
  const covTool = BUILDINGS[tool] && BUILDINGS[tool].cov ? BUILDINGS[tool].cov : null;
  if (!covTool) return;
  const arr = covTool === 'police' ? covPolice : covTool === 'fire' ? covFire : covHospital;
  const color = covTool === 'police' ? '#4a7dff' : covTool === 'fire' ? '#ff5a5a' : '#ff9ad5';

  ctx.globalAlpha = 0.16;
  ctx.fillStyle = color;
  for (let y = 0; y < ROWS; y++) {
    for (let x = 0; x < COLS; x++) {
      if (arr[idx(x, y)]) ctx.fillRect(x * TILE, y * TILE, TILE, TILE);
    }
  }
  ctx.globalAlpha = 1;

  // 커서 위치의 예상 커버리지 원
  if (mouseTile && canPlace(tool, mouseTile.x, mouseTile.y)) {
    const r = BUILDINGS[tool].radius;
    ctx.strokeStyle = color;
    ctx.setLineDash([6, 6]);
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(mouseTile.x * TILE + TILE / 2, mouseTile.y * TILE + TILE / 2, r * TILE, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
  }
}

function drawGhost() {
  if (!mouseTile) return;
  const { x, y } = mouseTile;
  const ok = canPlace(tool, x, y) && money >= toolCost(tool);
  ctx.globalAlpha = 0.45;
  ctx.fillStyle = ok ? '#7bd97b' : '#f08080';
  roundRect(ctx, x * TILE + 2, y * TILE + 2, TILE - 4, TILE - 4, 7);
  ctx.fill();
  ctx.globalAlpha = 0.85;
  ctx.font = '18px serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const emoji = tool === 'road' ? '🛣️' : tool === 'bulldoze' ? '🧹' : BUILDINGS[tool].emoji;
  ctx.fillText(emoji, x * TILE + TILE / 2, y * TILE + TILE / 2);
  ctx.globalAlpha = 1;
}

function drawFires(time) {
  for (let y = 0; y < ROWS; y++) {
    for (let x = 0; x < COLS; x++) {
      const c = cell(x, y);
      if (!c.burn) continue;
      const cx = x * TILE + TILE / 2, cy = y * TILE + TILE / 2;
      const flicker = 1 + Math.sin(time * 14 + x * 3 + y) * 0.15;
      // 붉은 광원
      const g = ctx.createRadialGradient(cx, cy, 4, cx, cy, TILE * 0.9);
      g.addColorStop(0, '#ff8c0088');
      g.addColorStop(1, '#ff8c0000');
      ctx.fillStyle = g;
      ctx.fillRect(cx - TILE, cy - TILE, TILE * 2, TILE * 2);
      // 불꽃
      ctx.save();
      ctx.translate(cx, cy - 4);
      ctx.scale(flicker, flicker);
      ctx.font = '22px serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('🔥', 0, 0);
      ctx.restore();
      // 연기
      ctx.globalAlpha = 0.35 + Math.sin(time * 3 + x) * 0.1;
      ctx.fillStyle = '#9a9a9a';
      ctx.beginPath();
      ctx.arc(cx + Math.sin(time * 2 + y) * 4, cy - 18 - (time * 12 % 8), 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
    }
  }
}

function drawCars(time) {
  for (const c of cars) {
    const ax = c.tx * TILE + TILE / 2, ay = c.ty * TILE + TILE / 2;
    const bx = c.nx * TILE + TILE / 2, by = c.ny * TILE + TILE / 2;
    const x = ax + (bx - ax) * Math.min(c.t, 1);
    const y = ay + (by - ay) * Math.min(c.t, 1);
    const ang = (ax === bx && ay === by) ? 0 : Math.atan2(by - ay, bx - ax);

    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(ang);
    // 차체
    const body = c.kind === 'police' ? '#f4f7ff' : c.kind === 'fire' ? '#ff6b6b' : c.color;
    ctx.fillStyle = '#00000022';
    roundRect(ctx, -9, -5 + 2, 18, 11, 4);
    ctx.fill();
    ctx.fillStyle = body;
    roundRect(ctx, -9, -6, 18, 11, 4);
    ctx.fill();
    // 창문
    ctx.fillStyle = '#bfe3ff';
    roundRect(ctx, -3, -4, 6, 7, 2);
    ctx.fill();
    // 경광등
    if (c.kind === 'police' || c.kind === 'fire') {
      ctx.fillStyle = Math.sin(c.blink) > 0 ? '#ff3b3b' : '#3b6bff';
      ctx.beginPath();
      ctx.arc(0, -6, 2.5, 0, Math.PI * 2);
      ctx.fill();
    }
    if (c.kind === 'police') {
      ctx.fillStyle = '#3b5bdb';
      roundRect(ctx, -9, -1, 18, 3, 1.5);
      ctx.fill();
    }
    ctx.restore();
    void time;
  }
}

function drawWalkers(time) {
  for (const w of walkers) {
    let pos;
    if (w.phase === 'dwell') {
      const last = w.path[w.path.length - 1];
      pos = { x: last.x * TILE + TILE / 2 + w.lane, y: last.y * TILE + TILE / 2 };
    } else {
      pos = walkerPos(w);
    }
    const bob = Math.abs(Math.sin(w.bob)) * 2.5;
    const x = pos.x, y = pos.y - bob;

    // 그림자
    ctx.fillStyle = '#00000022';
    ctx.beginPath();
    ctx.ellipse(pos.x, pos.y + 6, 5, 2.2, 0, 0, Math.PI * 2);
    ctx.fill();
    // 몸통
    ctx.fillStyle = w.color;
    ctx.strokeStyle = '#00000040';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(x, y, 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    // 눈
    ctx.fillStyle = '#4a3b40';
    ctx.beginPath();
    ctx.arc(x - 2.4, y - 1.2, 1.2, 0, Math.PI * 2);
    ctx.arc(x + 2.4, y - 1.2, 1.2, 0, Math.PI * 2);
    ctx.fill();
    // 볼터치
    ctx.fillStyle = '#ff9db388';
    ctx.beginPath();
    ctx.arc(x - 4, y + 1.8, 1.5, 0, Math.PI * 2);
    ctx.arc(x + 4, y + 1.8, 1.5, 0, Math.PI * 2);
    ctx.fill();
  }
  void time;
}

function drawParticles() {
  for (const p of particles) {
    ctx.globalAlpha = clamp(p.life / p.maxLife, 0, 1);
    ctx.fillStyle = p.color;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function render(time) {
  if (staticDirty) {
    renderStatic();
    staticDirty = false;
  }
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(staticCanvas, 0, 0);
  drawCoverageOverlay();
  drawFires(time);
  drawCars(time);
  drawWalkers(time);
  drawParticles();
  drawGhost();
}

/* ==================== 입력 ==================== */
function eventToTile(e) {
  const rect = canvas.getBoundingClientRect();
  const x = Math.floor((e.clientX - rect.left) * (canvas.width / rect.width) / TILE);
  const y = Math.floor((e.clientY - rect.top) * (canvas.height / rect.height) / TILE);
  return inb(x, y) ? { x, y } : null;
}

function updateTileInfo() {
  const el = document.getElementById('tile-info');
  if (!mouseTile) { el.innerHTML = '&nbsp;'; return; }
  const c = cell(mouseTile.x, mouseTile.y);
  if (c.type === 'grass') { el.textContent = '🌿 풀밭 — 여기에 건설할 수 있어요'; return; }
  if (c.type === 'road') { el.textContent = '🛣️ 도로 — 시민과 자동차가 다니는 길'; return; }
  if (c.type === 'rubble') { el.textContent = '🚧 잔해 — 철거 도구로 치워주세요'; return; }
  const s = buildingStatus(mouseTile.x, mouseTile.y);
  const parts = [`${s.def.emoji} ${s.def.name}`];
  parts.push(s.connected ? '도로 연결 ✅' : '도로 연결 ❌');
  if (s.def.pop) parts.push(`경찰 ${s.police ? '✅' : '❌'}`, `소방 ${s.fire ? '✅' : '❌'}`);
  else if (s.def.flammable) parts.push(`소방 ${s.fire ? '✅' : '❌'}`);
  if (s.burning) parts.push('🔥 화재 발생 중!');
  el.textContent = parts.join(' · ');
}

// 두 타일 사이를 4방향 계단식으로 잇는 경로 (드래그가 빨라 타일을 건너뛰어도 도로가 끊기지 않게)
function tilesBetween(a, b) {
  const out = [];
  let x = a.x, y = a.y;
  while (x !== b.x || y !== b.y) {
    if (Math.abs(b.x - x) >= Math.abs(b.y - y)) x += Math.sign(b.x - x);
    else y += Math.sign(b.y - y);
    out.push({ x, y });
  }
  return out;
}

canvas.addEventListener('mousedown', (e) => {
  if (e.button !== 0) return;
  const t = eventToTile(e);
  if (!t) return;
  dragging = true;
  lastDragTile = t;
  place(tool, t.x, t.y);
});

canvas.addEventListener('mousemove', (e) => {
  mouseTile = eventToTile(e);
  updateTileInfo();
  if (dragging && mouseTile && (tool === 'road' || tool === 'bulldoze')) {
    const from = lastDragTile || mouseTile;
    for (const t of tilesBetween(from, mouseTile)) place(tool, t.x, t.y);
    lastDragTile = mouseTile;
  }
});

window.addEventListener('mouseup', () => { dragging = false; lastDragTile = null; });
canvas.addEventListener('mouseleave', () => { mouseTile = null; dragging = false; lastDragTile = null; updateTileInfo(); });
canvas.addEventListener('contextmenu', (e) => e.preventDefault());

/* ==================== 툴바 ==================== */
function buildToolbar() {
  const bar = document.getElementById('toolbar');
  for (const t of TOOL_ORDER) {
    const def = BUILDINGS[t.id];
    const name = t.name || def.name;
    const emoji = t.emoji || def.emoji;
    const cost = t.cost !== undefined ? t.cost : def.cost;

    const btn = document.createElement('button');
    btn.className = 'tool-btn' + (def && def.required ? ' required' : '');
    btn.dataset.tool = t.id;
    btn.innerHTML = `<span class="t-emoji">${emoji}</span><span class="t-name">${name}</span><span class="t-cost">💰${cost}</span>`;
    btn.addEventListener('click', () => {
      tool = t.id;
      document.querySelectorAll('.tool-btn').forEach(b => b.classList.toggle('selected', b.dataset.tool === tool));
    });
    bar.appendChild(btn);
  }
  document.querySelector(`.tool-btn[data-tool="${tool}"]`).classList.add('selected');
}

/* ==================== 저장 / 불러오기 ==================== */
let saveTimer = null;
function scheduleSave() {
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    try {
      const data = { money, day, grid: grid.map(row => row.map(c => c.type)) };
      localStorage.setItem(SAVE_KEY, JSON.stringify(data));
    } catch (e) { /* 저장 실패는 무시 */ }
  }, 1500);
}

function loadSave() {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) return false;
    const data = JSON.parse(raw);
    if (!data.grid || data.grid.length !== ROWS) return false;
    money = data.money;
    day = data.day;
    for (let y = 0; y < ROWS; y++) {
      for (let x = 0; x < COLS; x++) {
        grid[y][x].type = data.grid[y][x];
        grid[y][x].burn = null;
        grid[y][x].builtDay = day; // 불러온 뒤에도 화재 유예 부여
      }
    }
    return true;
  } catch (e) { return false; }
}

function resetCity() {
  if (!confirm('정말 새 도시를 시작할까요? 지금 도시는 사라져요!')) return;
  localStorage.removeItem(SAVE_KEY);
  initGrid();
  money = START_MONEY;
  day = 1;
  dayTimer = 0;
  walkers.length = 0;
  cars.length = 0;
  particles.length = 0;
  onGridChanged();
  toast('🌱 새 도시를 시작해요!');
}

/* ==================== 메인 루프 ==================== */
let lastTime = 0;
let carManageTimer = 0;

function loop(ts) {
  const time = ts / 1000;
  const dt = Math.min(time - lastTime || 0.016, 0.05);
  lastTime = time;

  dayTimer += dt;
  if (dayTimer >= DAY_LENGTH) {
    dayTimer -= DAY_LENGTH;
    dayTick();
  }

  carManageTimer -= dt;
  if (carManageTimer <= 0) {
    manageCars();
    carManageTimer = 2;
  }

  updateFires(dt);
  updateWalkers(dt);
  updateCars(dt);
  updateParticles(dt);
  render(time);

  requestAnimationFrame(loop);
}

/* ==================== 시작 ==================== */
function init() {
  initGrid();
  const loaded = loadSave();
  buildToolbar();
  onGridChanged();

  document.getElementById('btn-help').addEventListener('click', () => {
    document.getElementById('help-modal').classList.remove('hidden');
  });
  document.getElementById('btn-close-help').addEventListener('click', () => {
    document.getElementById('help-modal').classList.add('hidden');
  });
  document.getElementById('btn-reset').addEventListener('click', resetCity);

  if (!loaded) document.getElementById('help-modal').classList.remove('hidden');

  requestAnimationFrame(loop);
}

init();

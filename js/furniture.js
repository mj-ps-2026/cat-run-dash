// furniture.js — Furniture position helpers and drawing
// Depends on: config.js (FURNITURE_DEFAULTS, TOY_DEFAULT_SPOTS), game state, drawing utils

function getFurnitureXY(id) {
  return game.furniturePos[id] || FURNITURE_DEFAULTS[id] || { x: 300, y: 350 };
}

function getScooperXY() {
  const lp = getFurnitureXY('litterbox');
  return { x: lp.x + 38, y: lp.y + 8 };
}

function getToyXY(idx) {
  const key = `toy_${idx}`;
  if (game.furniturePos[key]) return game.furniturePos[key];
  return TOY_DEFAULT_SPOTS[idx % TOY_DEFAULT_SPOTS.length];
}

function getFurnitureOffset(id) {
  const def = FURNITURE_DEFAULTS[id];
  if (!def) return { dx: 0, dy: 0 };
  const pos = getFurnitureXY(id);
  return { dx: pos.x - def.x, dy: pos.y - def.y };
}

function isLampOn(id) {
  if (game.furnitureLights && game.furnitureLights[id] !== undefined) return !!game.furnitureLights[id];
  return true;
}

// Allowed vertical band (anchor point) for an item's mount type
function getFurnitureYRange(id) {
  const fp = getFurnitureFootprint(id);
  const oy = fp.oy || 0;
  if (getFurnitureMount(id) === 'wall') {
    const minY = H * 0.14;
    const maxY = Math.min(H * 0.56, H * 0.63 - oy - fp.h / 2);
    return { minY, maxY: Math.max(minY, maxY) };
  }
  return { minY: H * 0.40, maxY: H * 0.68 };
}

function furnitureBoxAt(id, x, y) {
  const fp = getFurnitureFootprint(id);
  return { x: x - fp.w / 2, y: y + (fp.oy || 0) - fp.h / 2, w: fp.w, h: fp.h };
}

function rectOverlapArea(a, b, pad) {
  const p = pad || 0;
  const x1 = Math.max(a.x, b.x - p);
  const y1 = Math.max(a.y, b.y - p);
  const x2 = Math.min(a.x + a.w, b.x + b.w + p);
  const y2 = Math.min(a.y + a.h, b.y + b.h + p);
  return Math.max(0, x2 - x1) * Math.max(0, y2 - y1);
}

function isUnderCareUI(x, y) {
  return (x >= 10 && x <= 260 && y >= 10 && y <= 120)
    || (x >= W - 120 && x <= W - 10 && y >= 10 && y <= 45)
    || (x >= 10 && x <= 135 && y >= 130 && y <= 211);
}

function keepFurnitureOutOfUI(x, y) {
  if (x <= 260 && y <= 120) {
    x = 261;
  } else if (x <= 135 && y >= 130 && y <= 211) {
    x = 136;
  }
  return { x, y };
}

function fixFurniturePositionsOutOfUI() {
  if (!Array.isArray(game.furniture) || !game.furniturePos) return;
  let changed = false;
  for (const id of game.furniture) {
    const room = Math.max(0, Math.min(HOME_ROOMS - 1, Math.floor(getFurnitureXY(id).x / HOME_ROOM_W)));
    const newPos = findFurnitureSpot(id, room);
    if (JSON.stringify(game.furniturePos[id]) !== JSON.stringify(newPos)) {
      game.furniturePos[id] = newPos;
      changed = true;
    }
  }
  if (changed && typeof saveGame === 'function') saveGame();
}

function getPlacementObstacles(excludeId) {
  const obstacles = [];
  (game.furniture || []).forEach(id => {
    if (id === excludeId) return;
    const pos = getFurnitureXY(id);
    const fp = getFurnitureFootprint(id);
    obstacles.push(furnitureBoxAt(id, pos.x, pos.y));
  });
  // Fixed fixtures the player can't move
  obstacles.push({ x: 0, y: H * 0.29, w: 72, h: H * 0.46 });                 // backyard door (living room)
  obstacles.push({ x: HOME_ROOM_W * 2 - 64, y: H * 0.30, w: 56, h: H * 0.42 }); // dressing room door
  obstacles.push({ x: HOME_ROOM_W * 2 + 22, y: H * 0.26, w: 58, h: 118 });      // cabinet
  return obstacles;
}

// Find the best free spot for a furniture item inside a specific room.
// Horizontal position is searched; vertical stays near the item's natural height
// so wall items land on the wall and floor items stay on the floor.
function findFurnitureSpot(itemId, roomIndex) {
  const room = Math.max(0, Math.min(HOME_ROOMS - 1, roomIndex || 0));
  const roomStart = room * HOME_ROOM_W;
  const def = FURNITURE_DEFAULTS[itemId] || {};
  const fp = getFurnitureFootprint(itemId);
  const mount = getFurnitureMount(itemId);
  const naturalY = def.y != null ? def.y : (mount === 'wall' ? H * 0.25 : H * 0.58);
  const range = getFurnitureYRange(itemId);
  const clampY = y => Math.max(range.minY, Math.min(range.maxY, y));
  const yOffsets = [0, -16, 16, -32, 32, -48, 48, -64, 64];
  const rows = [];
  for (const o of yOffsets) {
    const y = clampY(naturalY + o);
    if (!rows.some(r => Math.abs(r - y) < 6)) rows.push(y);
  }

  const margin = 55;
  const minX = roomStart + margin;
  const maxX = roomStart + HOME_ROOM_W - margin;
  const step = Math.max(42, Math.min(92, fp.w + 14));
  const obstacles = getPlacementObstacles(itemId);

  let best = null;
  let bestCost = Infinity;

  for (const y of rows) {
    for (let x = minX; x <= maxX; x += step) {
      if (isUnderCareUI(x, y)) continue;
      const box = furnitureBoxAt(itemId, x, y);
      if (box.x < roomStart + 6 || box.x + box.w > roomStart + HOME_ROOM_W - 6) continue;
      if (box.y < H * 0.10 || box.y + box.h > H * 0.74) continue;

      let cost = 0;
      for (const ob of obstacles) {
        cost += rectOverlapArea(box, ob, 14);
      }
      if (cost <= 0) return { x, y };

      // Crowded room: keep the spot that overlaps the least total area
      if (cost < bestCost) { bestCost = cost; best = { x, y }; }
    }
  }

  return best || { x: roomStart + HOME_ROOM_W / 2, y: clampY(naturalY) };
}

function getNextFurnitureSpreadPosition(itemId, roomIndex) {
  return findFurnitureSpot(itemId, roomIndex || 0);
}

// ============================================================
// FURNITURE UPGRADES (10 levels)
// ============================================================
const FURNITURE_MAX_LEVEL = 10;

const FURNITURE_UPGRADE_TITLES = {
  cat_tree_house: ['Deluxe Tree', 'Cat Castle', 'Sky Palace', 'Cloud Kingdom', 'Star Fortress', 'Moon Manor', 'Rainbow Realm', 'Celestial Sanctuary', 'Legendary Catropolis'],
  cattower: ['Tall Tower', 'Sky Tower', 'Cloud Tower', 'Star Spire', 'Moon Tower', 'Sun Tower', 'Galaxy Tower', 'Cosmic Tower', 'Legendary Tower'],
  cat_gym: ['Mega Gym', 'Super Gym', 'Ultra Gym', 'Hyper Gym', 'Power Gym', 'Elite Gym', 'Champion Gym', 'Olympic Gym', 'Legendary Gym'],
  wall_shelves: ['Extra Shelves', 'Shelf City', 'Sky Library', 'Cloud Library', 'Star Library', 'Moon Library', 'Grand Library', 'Royal Library', 'Legendary Library'],
  cat_bridge: ['Long Bridge', 'Sky Bridge', 'Rainbow Bridge', 'Cloud Bridge', 'Star Bridge', 'Moon Bridge', 'Galaxy Bridge', 'Cosmic Bridge', 'Legendary Bridge'],
  catbed: ['Cozy Bed', 'Dream Bed', 'Royal Bed', 'Cloud Bed', 'Star Bed', 'Moon Bed', 'Rainbow Bed', 'Celestial Bed', 'Legendary Bed'],
  heated_bed: ['Warm Bed', 'Toasty Bed', 'Spa Bed', 'Luxury Spa', 'Cloud Spa', 'Star Spa', 'Moon Spa', 'Celestial Spa', 'Legendary Spa'],
  cat_wheel: ['Fast Wheel', 'Turbo Wheel', 'Rocket Wheel', 'Solar Wheel', 'Star Wheel', 'Galaxy Wheel', 'Cosmic Wheel', 'Quantum Wheel', 'Legendary Wheel'],
};

const FURNITURE_UPGRADE_DEFAULT_TITLES = ['Deluxe', 'Royal', 'Legendary', 'Mythic', 'Ancient', 'Celestial', 'Divine', 'Eternal', 'Ultimate'];

const FURNITURE_UPGRADE_BONUS_BASES = {
  play: ['cattower', 'cat_gym', 'toybox', 'cat_tree_house', 'cat_tunnel', 'cat_wheel'],
  feed: ['foodbowl', 'fountain', 'food_mat', 'treat_dispenser'],
};

function getFurnitureLevel(id) {
  const levels = game.furnitureLevels || {};
  const lv = Number(levels[id]) || 1;
  return Math.max(1, Math.min(FURNITURE_MAX_LEVEL, lv));
}

function getFurnitureLevelName(id, level) {
  if (level <= 1) return 'Original';
  const baseId = (typeof FURNITURE_BASE !== 'undefined' && FURNITURE_BASE[id]) || id;
  const custom = FURNITURE_UPGRADE_TITLES[id] || FURNITURE_UPGRADE_TITLES[baseId];
  if (custom && custom[level - 2]) return custom[level - 2];
  return FURNITURE_UPGRADE_DEFAULT_TITLES[level - 2] || 'Ultimate';
}

function getFurnitureCareBonusForLevel(level) {
  if (level >= 8) return 3;
  if (level >= 5) return 2;
  if (level >= 2) return 1;
  return 0;
}

function getFurnitureUpgradeBasePrice(id, nextLevel) {
  const base = (typeof STORE_ITEMS !== 'undefined' ? STORE_ITEMS : []).find(it => it.id === id);
  const basePrice = base ? base.price : 20;
  const minPrice = [0, 0, 10, 20, 32, 48, 68, 92, 120, 152, 190][nextLevel] || 190;
  const mult = [0, 0, 1.6, 2.6, 3.8, 5.2, 6.8, 8.6, 10.6, 12.8, 15.2][nextLevel] || 15.2;
  return Math.max(minPrice, Math.round(basePrice * mult));
}

function getFurnitureUpgradePrice(id, nextLevel) {
  const raw = getFurnitureUpgradeBasePrice(id, nextLevel);
  if (game.modPackUnlocked) return Math.max(0, Math.floor(raw * MOD_PRICE_MULT));
  return raw;
}

function getFurnitureUpgradeOffers() {
  const offers = [];
  const owned = Array.isArray(game.furniture) ? game.furniture : [];
  for (const id of owned) {
    const level = getFurnitureLevel(id);
    if (level >= FURNITURE_MAX_LEVEL) continue;
    const base = (typeof STORE_ITEMS !== 'undefined' ? STORE_ITEMS : []).find(it => it.id === id);
    if (!base) continue;
    const next = level + 1;
    const title = getFurnitureLevelName(id, next);
    offers.push({
      id: `upgrade_${id}_${next}`,
      cat: 'upgrades',
      isUpgrade: true,
      baseId: id,
      upgradeTo: next,
      icon: base.icon,
      name: base.name,
      title,
      desc: `Lv ${level}→${next} · +${getFurnitureCareBonusForLevel(next)} care`,
      price: getFurnitureUpgradePrice(id, next),
    });
  }
  offers.sort((a, b) => a.price - b.price || a.name.localeCompare(b.name));
  return offers;
}

function getNearbyFurnitureUpgradeBonus(x, y, act) {
  if (!Array.isArray(game.furniture)) return 0;
  const allowed = FURNITURE_UPGRADE_BONUS_BASES[act];
  if (!allowed) return 0;
  let bonus = 0;
  for (const id of game.furniture) {
    const level = getFurnitureLevel(id);
    if (level <= 1) continue;
    const base = FURNITURE_BASE[id] || id;
    if (!allowed.includes(base)) continue;
    const pos = getFurnitureXY(id);
    if (Math.abs(pos.x - x) <= 90 && Math.abs(pos.y - y) <= 110) {
      bonus = Math.max(bonus, getFurnitureCareBonusForLevel(level));
    }
  }
  return bonus;
}

// ============================================================
// FURNITURE DRAWING (in home)
// ============================================================
function drawFurniture() {
  const owned = game.furniture;

  // Helper: wrap each item with position offset
  function withOffset(id, fn) {
    const off = getFurnitureOffset(id);
    ctx.save();
    ctx.translate(off.dx, off.dy);
    fn();
    ctx.restore();
  }

  if (owned.includes('catbed')) { withOffset('catbed', () => {
    ctx.fillStyle = '#d4627a';
    drawEllipse(150, H * 0.58, 35, 14);
    ctx.fill();
    ctx.fillStyle = '#e88aa0';
    drawEllipse(150, H * 0.57, 28, 10);
    ctx.fill();
  }); }

  if (owned.includes('scratchpost')) { withOffset('scratchpost', () => {
    const spx = 480, spy = H * 0.38;
    // Post
    ctx.fillStyle = '#c8a060';
    ctx.fillRect(spx - 6, spy, 12, H * 0.28);
    // Rope wrapping
    ctx.strokeStyle = '#e8c880';
    ctx.lineWidth = 3;
    for (let ry = 0; ry < H * 0.28; ry += 8) {
      ctx.beginPath();
      ctx.moveTo(spx - 6, spy + ry);
      ctx.lineTo(spx + 6, spy + ry + 4);
      ctx.stroke();
    }
    // Top platform
    ctx.fillStyle = '#d4627a';
    drawRoundRect(spx - 18, spy - 6, 36, 10, 4);
    ctx.fill();
  }); }

  if (owned.includes('cattower')) { withOffset('cattower', () => {
    const tx = 520, ty = H * 0.25;
    // Main pole
    ctx.fillStyle = '#c8a060';
    ctx.fillRect(tx - 5, ty, 10, H * 0.42);
    // Level 1 (bottom)
    ctx.fillStyle = '#8a6040';
    drawRoundRect(tx - 25, ty + H * 0.32, 50, 12, 5);
    ctx.fill();
    ctx.fillStyle = '#d4627a';
    drawRoundRect(tx - 20, ty + H * 0.27, 40, 18, 6);
    ctx.fill();
    // Level 2 (top)
    ctx.fillStyle = '#8a6040';
    drawRoundRect(tx - 22, ty + H * 0.08, 44, 12, 5);
    ctx.fill();
    ctx.fillStyle = '#7ab';
    drawRoundRect(tx - 18, ty + H * 0.02, 36, 20, 6);
    ctx.fill();
    // Top perch
    ctx.fillStyle = '#8a6040';
    drawRoundRect(tx - 18, ty - 6, 36, 10, 5);
    ctx.fill();
  }); }

  if (owned.includes('foodbowl')) { withOffset('foodbowl', () => {
    ctx.fillStyle = '#e0c0a0';
    drawEllipse(200, H * 0.62, 16, 6);
    ctx.fill();
    ctx.fillStyle = '#ff9966';
    drawEllipse(200, H * 0.615, 12, 4);
    ctx.fill();
    ctx.strokeStyle = '#c0a080';
    ctx.lineWidth = 1.5;
    drawEllipse(200, H * 0.62, 16, 6);
    ctx.stroke();
  }); }

  if (owned.includes('fountain')) { withOffset('fountain', () => {
    const fx = 100, fy = H * 0.58;
    ctx.fillStyle = '#88bbdd';
    drawEllipse(fx, fy, 18, 8);
    ctx.fill();
    ctx.fillStyle = '#aaddff';
    drawEllipse(fx, fy - 2, 14, 5);
    ctx.fill();
    // Water drop animation
    ctx.fillStyle = '#aaddff';
    const dropY = fy - 15 + Math.abs(Math.sin(game.time * 4)) * 10;
    ctx.beginPath();
    ctx.arc(fx, dropY, 2, 0, Math.PI * 2);
    ctx.fill();
    // Rim
    ctx.strokeStyle = '#6699bb';
    ctx.lineWidth = 2;
    drawEllipse(fx, fy, 18, 8);
    ctx.stroke();
  }); }

  if (owned.includes('blanket')) { withOffset('blanket', () => {
    ctx.fillStyle = '#b898d8';
    ctx.globalAlpha = 0.7;
    ctx.beginPath();
    ctx.moveTo(380, H * 0.6);
    ctx.quadraticCurveTo(410, H * 0.56, 440, H * 0.6);
    ctx.quadraticCurveTo(430, H * 0.64, 400, H * 0.66);
    ctx.quadraticCurveTo(385, H * 0.63, 380, H * 0.6);
    ctx.fill();
    ctx.globalAlpha = 1;
    // Plaid pattern
    ctx.strokeStyle = '#a080c0';
    ctx.lineWidth = 1;
    ctx.globalAlpha = 0.4;
    for (let bl = 385; bl < 435; bl += 10) {
      ctx.beginPath(); ctx.moveTo(bl, H * 0.57); ctx.lineTo(bl, H * 0.66); ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }); }

  if (owned.includes('catbed_blue')) { withOffset('catbed_blue', () => {
    ctx.fillStyle = '#4477aa';
    drawEllipse(420, H * 0.58, 35, 14);
    ctx.fill();
    ctx.fillStyle = '#6699cc';
    drawEllipse(420, H * 0.57, 28, 10);
    ctx.fill();
    // Pillow
    ctx.fillStyle = '#88bbdd';
    drawEllipse(420, H * 0.565, 16, 6);
    ctx.fill();
  }); }

  if (owned.includes('hammock')) { withOffset('hammock', () => {
    const hx = 60, hy = H * 0.3;
    // Poles
    ctx.strokeStyle = '#8a6040';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(hx, hy - 10); ctx.lineTo(hx, hy + 60);
    ctx.moveTo(hx + 70, hy - 10); ctx.lineTo(hx + 70, hy + 60);
    ctx.stroke();
    // Fabric
    ctx.fillStyle = '#f6a';
    ctx.globalAlpha = 0.8;
    ctx.beginPath();
    ctx.moveTo(hx, hy);
    ctx.quadraticCurveTo(hx + 35, hy + 30, hx + 70, hy);
    ctx.lineTo(hx + 70, hy + 5);
    ctx.quadraticCurveTo(hx + 35, hy + 35, hx, hy + 5);
    ctx.closePath();
    ctx.fill();
    ctx.globalAlpha = 1;
    // Strings
    ctx.strokeStyle = '#c48';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(hx, hy - 10); ctx.lineTo(hx + 5, hy);
    ctx.moveTo(hx + 70, hy - 10); ctx.lineTo(hx + 65, hy);
    ctx.stroke();
  }); }

  if (owned.includes('fishtank')) { withOffset('fishtank', () => {
    const ftx = 450, fty = H * 0.3;
    // Tank body (glass)
    ctx.fillStyle = 'rgba(150,210,255,0.4)';
    ctx.strokeStyle = '#88c';
    ctx.lineWidth = 2;
    drawRoundRect(ftx, fty, 50, 40, 4);
    ctx.fill();
    ctx.stroke();
    // Water
    ctx.fillStyle = 'rgba(100,180,255,0.3)';
    ctx.fillRect(ftx + 2, fty + 8, 46, 30);
    // Fish
    ctx.fillStyle = '#f80';
    const fishX = ftx + 25 + Math.sin(game.time * 2) * 12;
    const fishY = fty + 22 + Math.sin(game.time * 3) * 5;
    ctx.beginPath();
    ctx.ellipse(fishX, fishY, 6, 3, 0, 0, Math.PI * 2);
    ctx.fill();
    // Tail
    ctx.beginPath();
    ctx.moveTo(fishX - 5, fishY);
    ctx.lineTo(fishX - 10, fishY - 4);
    ctx.lineTo(fishX - 10, fishY + 4);
    ctx.closePath();
    ctx.fill();
    // Bubbles
    ctx.strokeStyle = 'rgba(200,230,255,0.6)';
    ctx.lineWidth = 1;
    const bubY = fty + 10 + Math.abs(Math.sin(game.time * 2)) * 15;
    ctx.beginPath(); ctx.arc(ftx + 35, bubY, 2, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.arc(ftx + 30, bubY - 5, 1.5, 0, Math.PI * 2); ctx.stroke();
    // Stand
    ctx.fillStyle = '#8a6040';
    ctx.fillRect(ftx + 5, fty + 40, 40, 5);
    ctx.fillRect(ftx + 10, fty + 45, 5, H * 0.22);
    ctx.fillRect(ftx + 35, fty + 45, 5, H * 0.22);
  }); }

  if (owned.includes('plant')) { withOffset('plant', () => {
    const px = 70, py = H * 0.56;
    // Pot
    ctx.fillStyle = '#c87040';
    ctx.beginPath();
    ctx.moveTo(px - 12, py); ctx.lineTo(px - 10, py + 18);
    ctx.lineTo(px + 10, py + 18); ctx.lineTo(px + 12, py);
    ctx.closePath();
    ctx.fill();
    // Rim
    ctx.fillStyle = '#b06030';
    ctx.fillRect(px - 13, py - 3, 26, 5);
    // Grass blades
    ctx.strokeStyle = '#5a5';
    ctx.lineWidth = 2.5;
    ctx.lineCap = 'round';
    for (let gi = 0; gi < 7; gi++) {
      const gx = px - 8 + gi * 2.5;
      const bend = Math.sin(game.time * 1.5 + gi * 0.8) * 3;
      ctx.beginPath();
      ctx.moveTo(gx, py - 2);
      ctx.quadraticCurveTo(gx + bend, py - 18 - gi * 1.5, gx + bend * 1.5, py - 22 - Math.random() * 2);
      ctx.stroke();
    }
    ctx.lineCap = 'butt';
  }); }

  if (owned.includes('rug')) { withOffset('rug', () => {
    ctx.globalAlpha = 0.6;
    // Round rug with pattern
    ctx.fillStyle = '#cc6677';
    drawEllipse(300, H * 0.62, 50, 18);
    ctx.fill();
    ctx.fillStyle = '#dd8899';
    drawEllipse(300, H * 0.62, 35, 12);
    ctx.fill();
    ctx.fillStyle = '#eeb0b8';
    drawEllipse(300, H * 0.62, 18, 6);
    ctx.fill();
    ctx.globalAlpha = 1;
  }); }

  if (owned.includes('bookshelf')) { withOffset('bookshelf', () => {
    const bx = 15, by = H * 0.2;
    // Shelf frame
    ctx.fillStyle = '#8a6040';
    ctx.fillRect(bx, by, 50, 80);
    // Shelves
    ctx.fillStyle = '#a07050';
    ctx.fillRect(bx, by + 25, 50, 4);
    ctx.fillRect(bx, by + 52, 50, 4);
    // Books (top shelf)
    const bookColors = ['#e44','#44a','#4a4','#fa0','#a4a','#4aa'];
    for (let bi = 0; bi < 5; bi++) {
      ctx.fillStyle = bookColors[bi];
      ctx.fillRect(bx + 4 + bi * 9, by + 4, 7, 21);
    }
    // Books (middle shelf)
    for (let bi = 0; bi < 4; bi++) {
      ctx.fillStyle = bookColors[bi + 2];
      ctx.fillRect(bx + 4 + bi * 11, by + 30, 9, 22);
    }
    // Cat figure on bottom shelf
    ctx.fillStyle = '#ddd';
    ctx.beginPath();
    ctx.arc(bx + 25, by + 65, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(bx + 25, by + 58, 4, 0, Math.PI * 2);
    ctx.fill();
  }); }

  if (owned.includes('toybox')) { withOffset('toybox', () => {
    const tbx = 240, tby = H * 0.54;
    // Box
    ctx.fillStyle = '#e8c040';
    drawRoundRect(tbx, tby, 36, 25, 4);
    ctx.fill();
    ctx.strokeStyle = '#c8a020';
    ctx.lineWidth = 2;
    drawRoundRect(tbx, tby, 36, 25, 4);
    ctx.stroke();
    // Label
    ctx.fillStyle = '#fff';
    ctx.font = '8px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('TOYS', tbx + 18, tby + 16);
    // Yarn poking out
    ctx.fillStyle = '#f66';
    ctx.beginPath();
    ctx.arc(tbx + 10, tby - 3, 5, 0, Math.PI * 2);
    ctx.fill();
    // Mouse toy poking out
    ctx.fillStyle = '#aaa';
    ctx.beginPath();
    ctx.ellipse(tbx + 28, tby - 2, 5, 3, 0.3, 0, Math.PI * 2);
    ctx.fill();
  }); }

  if (owned.includes('nightlight')) { withOffset('nightlight', () => {
    const nx = 540, ny = H * 0.45;
    // Base
    ctx.fillStyle = '#ddd';
    drawEllipse(nx, ny + 12, 10, 4);
    ctx.fill();
    ctx.fillRect(nx - 3, ny, 6, 12);
    // Glow
    const glowAlpha = 0.15 + Math.sin(game.time * 1.5) * 0.08;
    ctx.fillStyle = `rgba(255,240,180,${glowAlpha})`;
    ctx.beginPath();
    ctx.arc(nx, ny - 5, 30, 0, Math.PI * 2);
    ctx.fill();
    // Bulb shape (moon)
    ctx.fillStyle = '#ffe888';
    ctx.beginPath();
    ctx.arc(nx, ny - 5, 8, 0, Math.PI * 2);
    ctx.fill();
    // Moon cutout
    ctx.fillStyle = '#ffe888';
    ctx.beginPath();
    ctx.arc(nx + 3, ny - 7, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = `rgba(255,240,180,${glowAlpha * 0.5})`;
    ctx.beginPath();
    ctx.arc(nx + 4, ny - 7, 5.5, 0, Math.PI * 2);
    ctx.fill();
  }); }

  if (owned.includes('painting')) { withOffset('painting', () => {
    const px2 = 350, py2 = H * 0.22;
    // Frame
    ctx.fillStyle = '#8a6040';
    ctx.fillRect(px2 - 2, py2 - 2, 54, 44);
    // Canvas
    ctx.fillStyle = '#f8f0e0';
    ctx.fillRect(px2, py2, 50, 40);
    // Cat painting (simple cartoon cat face)
    ctx.fillStyle = '#f4a442';
    ctx.beginPath();
    ctx.arc(px2 + 25, py2 + 22, 12, 0, Math.PI * 2);
    ctx.fill();
    // Ears
    ctx.beginPath();
    ctx.moveTo(px2 + 15, py2 + 13); ctx.lineTo(px2 + 18, py2 + 5); ctx.lineTo(px2 + 22, py2 + 13);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(px2 + 28, py2 + 13); ctx.lineTo(px2 + 32, py2 + 5); ctx.lineTo(px2 + 35, py2 + 13);
    ctx.fill();
    // Eyes
    ctx.fillStyle = '#111';
    ctx.beginPath(); ctx.arc(px2 + 21, py2 + 20, 2, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(px2 + 29, py2 + 20, 2, 0, Math.PI * 2); ctx.fill();
    // Nose
    ctx.fillStyle = '#ffb0c0';
    ctx.beginPath(); ctx.arc(px2 + 25, py2 + 24, 1.5, 0, Math.PI * 2); ctx.fill();
    // Mouth
    ctx.strokeStyle = '#c88';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(px2 + 25, py2 + 25); ctx.lineTo(px2 + 23, py2 + 27);
    ctx.moveTo(px2 + 25, py2 + 25); ctx.lineTo(px2 + 27, py2 + 27);
    ctx.stroke();
    // Frame inner border
    ctx.strokeStyle = '#c8a060';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(px2 + 1, py2 + 1, 48, 38);
  }); }

  // ── Color variants (reuse base drawing with different colors) ──
  if (owned.includes('catbed_green')) { withOffset('catbed_green', () => {
    ctx.fillStyle = '#4a8a4a'; drawEllipse(150, H * 0.58, 35, 14); ctx.fill();
    ctx.fillStyle = '#6aaa6a'; drawEllipse(150, H * 0.57, 28, 10); ctx.fill();
  }); }
  if (owned.includes('scratchpost_dark')) { withOffset('scratchpost_dark', () => {
    const spx = 480, spy = H * 0.38;
    ctx.fillStyle = '#5a4030'; ctx.fillRect(spx - 6, spy, 12, H * 0.28);
    ctx.strokeStyle = '#7a6050'; ctx.lineWidth = 3;
    for (let ry = 0; ry < H * 0.28; ry += 8) { ctx.beginPath(); ctx.moveTo(spx - 6, spy + ry); ctx.lineTo(spx + 6, spy + ry + 4); ctx.stroke(); }
    ctx.fillStyle = '#444'; drawRoundRect(spx - 18, spy - 6, 36, 10, 4); ctx.fill();
  }); }
  if (owned.includes('cattower_pink')) { withOffset('cattower_pink', () => {
    const tx = 520, ty = H * 0.25;
    ctx.fillStyle = '#c8a060'; ctx.fillRect(tx - 5, ty, 10, H * 0.42);
    ctx.fillStyle = '#8a6040'; drawRoundRect(tx - 25, ty + H * 0.32, 50, 12, 5); ctx.fill();
    ctx.fillStyle = '#e88aa0'; drawRoundRect(tx - 20, ty + H * 0.27, 40, 18, 6); ctx.fill();
    ctx.fillStyle = '#8a6040'; drawRoundRect(tx - 22, ty + H * 0.08, 44, 12, 5); ctx.fill();
    ctx.fillStyle = '#f6a0b8'; drawRoundRect(tx - 18, ty + H * 0.02, 36, 20, 6); ctx.fill();
    ctx.fillStyle = '#8a6040'; drawRoundRect(tx - 18, ty - 6, 36, 10, 5); ctx.fill();
  }); }
  if (owned.includes('foodbowl_blue')) { withOffset('foodbowl_blue', () => {
    ctx.fillStyle = '#8080cc'; drawEllipse(200, H * 0.62, 16, 6); ctx.fill();
    ctx.fillStyle = '#ff9966'; drawEllipse(200, H * 0.615, 12, 4); ctx.fill();
    ctx.strokeStyle = '#6060aa'; ctx.lineWidth = 1.5; drawEllipse(200, H * 0.62, 16, 6); ctx.stroke();
  }); }
  if (owned.includes('floor_lamp_brass')) { withOffset('floor_lamp_brass', () => {
    const def = FURNITURE_DEFAULTS.floor_lamp_brass;
    const lx = def.x, ly = def.y;
    const on = isLampOn('floor_lamp_brass');
    ctx.fillStyle = '#5a4020';
    ctx.fillRect(lx - 9, ly + 18, 18, 88);
    ctx.fillStyle = on ? '#f4e8c8' : '#c8b898';
    drawRoundRect(lx - 15, ly - 6, 30, 22, 7);
    ctx.fill();
    ctx.strokeStyle = '#8a7030';
    ctx.lineWidth = 2;
    drawRoundRect(lx - 15, ly - 6, 30, 22, 7);
    ctx.stroke();
    if (on) {
      ctx.fillStyle = 'rgba(255, 230, 150, 0.28)';
      ctx.beginPath();
      ctx.arc(lx, ly - 8, 62, 0, Math.PI * 2);
      ctx.fill();
    }
  }); }
  if (owned.includes('floor_lamp_modern')) { withOffset('floor_lamp_modern', () => {
    const def = FURNITURE_DEFAULTS.floor_lamp_modern;
    const lx = def.x, ly = def.y;
    const on = isLampOn('floor_lamp_modern');
    ctx.fillStyle = '#444';
    ctx.fillRect(lx - 8, ly + 20, 16, 90);
    ctx.fillStyle = on ? '#e8f0ff' : '#a0a0a8';
    drawRoundRect(lx - 12, ly - 4, 24, 18, 5);
    ctx.fill();
    if (on) {
      ctx.fillStyle = 'rgba(180, 210, 255, 0.22)';
      ctx.beginPath();
      ctx.arc(lx, ly - 6, 48, 0, Math.PI * 2);
      ctx.fill();
    }
  }); }
  if (owned.includes('cat_tunnel')) { withOffset('cat_tunnel', () => {
    const tx = HOME_ROOM_W + 380, ty = 368;
    ctx.fillStyle = '#c06040';
    ctx.strokeStyle = '#8a4030';
    ctx.lineWidth = 2;
    drawRoundRect(tx - 52, ty - 22, 104, 44, 18);
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = 'rgba(0,0,0,0.15)';
    ctx.lineWidth = 3;
    for (let r = 0; r < 5; r++) {
      ctx.beginPath();
      ctx.arc(tx - 30 + r * 14, ty, 16, 0.2, Math.PI - 0.2);
      ctx.stroke();
    }
    ctx.fillStyle = 'rgba(30,20,15,0.45)';
    drawEllipse(tx, ty + 6, 28, 14);
    ctx.fill();
  }); }
  if (owned.includes('litterbox')) { withOffset('litterbox', () => {
    const lx = 620, ly = 392;
    const d = game.litterboxDirt || 0;
    const clumps = typeof getVisibleLitterClumps === 'function' ? getVisibleLitterClumps() : (game.litterboxClumps | 0);
    ctx.fillStyle = '#555';
    drawRoundRect(lx - 28, ly - 10, 56, 40, 8);
    ctx.fill();
    ctx.strokeStyle = '#333';
    ctx.lineWidth = 2;
    drawRoundRect(lx - 28, ly - 10, 56, 40, 8);
    ctx.stroke();
    ctx.fillStyle = '#d4c4a8';
    drawRoundRect(lx - 24, ly - 6, 48, 30, 5);
    ctx.fill();
    if (d > 0.02) {
      ctx.fillStyle = `rgba(75, 50, 35, ${0.12 + d * 0.5})`;
      drawRoundRect(lx - 22, ly - 4, 44, 24, 4);
      ctx.fill();
    }
    // Visible clumps after a use (readable even when dirt bar is still low)
    if (clumps > 0) {
      const n = Math.min(clumps, 4);
      ctx.fillStyle = '#5c4030';
      for (let ci = 0; ci < n; ci++) {
        const ox = (ci - (n - 1) * 0.5) * 10;
        drawEllipse(lx + ox + (ci % 2) * 4, ly + 4 + ci * 0.5, 5 + ci * 0.5, 3.5);
        ctx.fill();
      }
      ctx.font = '14px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('💩', lx + 18, ly - 2);
    }
    ctx.strokeStyle = 'rgba(0,0,0,0.2)';
    ctx.lineWidth = 1;
    drawRoundRect(lx - 24, ly - 6, 48, 30, 5);
    ctx.stroke();
    // Docked scooper (shown when not being dragged or cleaning)
    if (!game.scoopDragging && !game.litterCleaning) {
      ctx.font = '18px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('🪮', lx + 38, ly + 8);
    }
  }); }
  if (owned.includes('fountain_gold')) { withOffset('fountain_gold', () => {
    const fx = 100, fy = H * 0.58;
    ctx.fillStyle = '#daa520'; drawEllipse(fx, fy, 18, 8); ctx.fill();
    ctx.fillStyle = '#aaddff'; drawEllipse(fx, fy - 2, 14, 5); ctx.fill();
    ctx.fillStyle = '#aaddff'; const dropY = fy - 15 + Math.abs(Math.sin(game.time * 4)) * 10;
    ctx.beginPath(); ctx.arc(fx, dropY, 2, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#b8960f'; ctx.lineWidth = 2; drawEllipse(fx, fy, 18, 8); ctx.stroke();
  }); }
  if (owned.includes('blanket_blue')) { withOffset('blanket_blue', () => {
    ctx.fillStyle = '#6088c0'; ctx.globalAlpha = 0.7;
    ctx.beginPath(); ctx.moveTo(380, H*0.6); ctx.quadraticCurveTo(410, H*0.56, 440, H*0.6); ctx.quadraticCurveTo(430, H*0.64, 400, H*0.66); ctx.quadraticCurveTo(385, H*0.63, 380, H*0.6); ctx.fill();
    ctx.globalAlpha = 1;
  }); }
  if (owned.includes('blanket_pink')) { withOffset('blanket_pink', () => {
    ctx.fillStyle = '#d888a8'; ctx.globalAlpha = 0.7;
    ctx.beginPath(); ctx.moveTo(380, H*0.6); ctx.quadraticCurveTo(410, H*0.56, 440, H*0.6); ctx.quadraticCurveTo(430, H*0.64, 400, H*0.66); ctx.quadraticCurveTo(385, H*0.63, 380, H*0.6); ctx.fill();
    ctx.globalAlpha = 1;
  }); }
  if (owned.includes('hammock_green')) { withOffset('hammock_green', () => {
    const hx = 60, hy = H * 0.3;
    ctx.strokeStyle = '#8a6040'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(hx, hy - 10); ctx.lineTo(hx, hy + 60); ctx.moveTo(hx + 70, hy - 10); ctx.lineTo(hx + 70, hy + 60); ctx.stroke();
    ctx.fillStyle = '#6a6'; ctx.globalAlpha = 0.8;
    ctx.beginPath(); ctx.moveTo(hx, hy); ctx.quadraticCurveTo(hx + 35, hy + 30, hx + 70, hy); ctx.lineTo(hx + 70, hy + 5); ctx.quadraticCurveTo(hx + 35, hy + 35, hx, hy + 5); ctx.closePath(); ctx.fill();
    ctx.globalAlpha = 1;
  }); }
  if (owned.includes('plant_flower')) { withOffset('plant_flower', () => {
    const px = 70, py = H * 0.56;
    ctx.fillStyle = '#c87040'; ctx.beginPath(); ctx.moveTo(px-12,py); ctx.lineTo(px-10,py+18); ctx.lineTo(px+10,py+18); ctx.lineTo(px+12,py); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#b06030'; ctx.fillRect(px-13,py-3,26,5);
    ctx.strokeStyle = '#5a5'; ctx.lineWidth = 2.5; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(px, py-2); ctx.quadraticCurveTo(px-5, py-25, px-3, py-30); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(px, py-2); ctx.quadraticCurveTo(px+5, py-22, px+4, py-28); ctx.stroke();
    ctx.fillStyle = '#f6a'; ctx.beginPath(); ctx.arc(px-3, py-32, 5, 0, Math.PI*2); ctx.fill();
    ctx.fillStyle = '#f44'; ctx.beginPath(); ctx.arc(px+4, py-30, 4, 0, Math.PI*2); ctx.fill();
    ctx.fillStyle = '#ff0'; ctx.beginPath(); ctx.arc(px-3, py-32, 2, 0, Math.PI*2); ctx.fill();
    ctx.beginPath(); ctx.arc(px+4, py-30, 1.5, 0, Math.PI*2); ctx.fill();
    ctx.lineCap = 'butt';
  }); }
  if (owned.includes('rug_blue')) { withOffset('rug_blue', () => {
    ctx.globalAlpha = 0.6;
    ctx.fillStyle = '#4477aa'; drawEllipse(300, H*0.62, 50, 18); ctx.fill();
    ctx.fillStyle = '#5599cc'; drawEllipse(300, H*0.62, 35, 12); ctx.fill();
    ctx.fillStyle = '#77bbee'; drawEllipse(300, H*0.62, 18, 6); ctx.fill();
    ctx.globalAlpha = 1;
  }); }
  if (owned.includes('rug_green')) { withOffset('rug_green', () => {
    ctx.globalAlpha = 0.6;
    ctx.fillStyle = '#448844'; drawEllipse(300, H*0.62, 50, 18); ctx.fill();
    ctx.fillStyle = '#55aa55'; drawEllipse(300, H*0.62, 35, 12); ctx.fill();
    ctx.fillStyle = '#77cc77'; drawEllipse(300, H*0.62, 18, 6); ctx.fill();
    ctx.globalAlpha = 1;
  }); }
  if (owned.includes('toybox_pink')) { withOffset('toybox_pink', () => {
    const tbx = 240, tby = H * 0.54;
    ctx.fillStyle = '#e080a0'; drawRoundRect(tbx, tby, 36, 25, 4); ctx.fill();
    ctx.strokeStyle = '#c06080'; ctx.lineWidth = 2; drawRoundRect(tbx, tby, 36, 25, 4); ctx.stroke();
    ctx.fillStyle = '#fff'; ctx.font = '8px sans-serif'; ctx.textAlign = 'center'; ctx.fillText('TOYS', tbx+18, tby+16);
    ctx.fillStyle = '#66f'; ctx.beginPath(); ctx.arc(tbx+10, tby-3, 5, 0, Math.PI*2); ctx.fill();
  }); }
  if (owned.includes('nightlight_star')) { withOffset('nightlight_star', () => {
    const nx = 540, ny = H * 0.45;
    ctx.fillStyle = '#ddd'; drawEllipse(nx, ny+12, 10, 4); ctx.fill(); ctx.fillRect(nx-3, ny, 6, 12);
    const ga = 0.15 + Math.sin(game.time * 1.5) * 0.08;
    ctx.fillStyle = `rgba(200,220,255,${ga})`; ctx.beginPath(); ctx.arc(nx, ny-5, 30, 0, Math.PI*2); ctx.fill();
    ctx.fillStyle = '#aaccff';
    for (let si = 0; si < 5; si++) { const a = (si/5)*Math.PI*2 - Math.PI/2; const a2 = ((si+0.5)/5)*Math.PI*2 - Math.PI/2;
      ctx.beginPath(); ctx.moveTo(nx + Math.cos(a)*8, ny-5+Math.sin(a)*8); ctx.lineTo(nx + Math.cos(a2)*3.5, ny-5+Math.sin(a2)*3.5); ctx.lineTo(nx + Math.cos(a+Math.PI*2/5)*8, ny-5+Math.sin(a+Math.PI*2/5)*8); ctx.fill(); }
  }); }
  if (owned.includes('painting_sky')) { withOffset('painting_sky', () => {
    const px2 = 350, py2 = H * 0.22;
    ctx.fillStyle = '#8a6040'; ctx.fillRect(px2-2, py2-2, 54, 44);
    ctx.fillStyle = '#87CEEB'; ctx.fillRect(px2, py2, 50, 40);
    ctx.fillStyle = 'rgba(255,255,255,0.8)'; drawEllipse(px2+15, py2+15, 12, 6); ctx.fill(); drawEllipse(px2+22, py2+13, 8, 5); ctx.fill();
    drawEllipse(px2+35, py2+22, 10, 5); ctx.fill(); drawEllipse(px2+40, py2+20, 7, 4); ctx.fill();
    ctx.fillStyle = '#7ec87e'; ctx.fillRect(px2, py2+30, 50, 10);
    ctx.strokeStyle = '#c8a060'; ctx.lineWidth = 1.5; ctx.strokeRect(px2+1, py2+1, 48, 38);
  }); }

  if (owned.includes('couch')) { withOffset('couch', () => {
    const cx = 280, cy = H * 0.54;
    // Back
    ctx.fillStyle = '#b05a50';
    drawRoundRect(cx, cy - 18, 80, 22, 6);
    ctx.fill();
    // Seat
    ctx.fillStyle = '#c87060';
    drawRoundRect(cx, cy + 2, 80, 16, 5);
    ctx.fill();
    // Arms
    ctx.fillStyle = '#a04a40';
    drawRoundRect(cx - 8, cy - 12, 12, 32, 4);
    ctx.fill();
    drawRoundRect(cx + 76, cy - 12, 12, 32, 4);
    ctx.fill();
    // Cushion lines
    ctx.strokeStyle = '#a05848';
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(cx + 27, cy + 3); ctx.lineTo(cx + 27, cy + 16); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(cx + 53, cy + 3); ctx.lineTo(cx + 53, cy + 16); ctx.stroke();
  }); }

  if (owned.includes('couch_blue')) { withOffset('couch_blue', () => {
    const cx = 280, cy = H * 0.54;
    ctx.fillStyle = '#4466aa';
    drawRoundRect(cx, cy - 18, 80, 22, 6);
    ctx.fill();
    ctx.fillStyle = '#5577bb';
    drawRoundRect(cx, cy + 2, 80, 16, 5);
    ctx.fill();
    ctx.fillStyle = '#3355aa';
    drawRoundRect(cx - 8, cy - 12, 12, 32, 4);
    ctx.fill();
    drawRoundRect(cx + 76, cy - 12, 12, 32, 4);
    ctx.fill();
    ctx.strokeStyle = '#4466aa';
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(cx + 27, cy + 3); ctx.lineTo(cx + 27, cy + 16); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(cx + 53, cy + 3); ctx.lineTo(cx + 53, cy + 16); ctx.stroke();
  }); }

  if (owned.includes('cat_sofa')) { withOffset('cat_sofa', () => {
    const cx = 950, cy = 355;
    ctx.fillStyle = '#a07060';
    drawRoundRect(cx, cy - 14, 60, 18, 5); ctx.fill();
    ctx.fillStyle = '#b08070';
    drawRoundRect(cx + 2, cy + 2, 56, 12, 4); ctx.fill();
    ctx.fillStyle = '#906050';
    drawRoundRect(cx - 5, cy - 8, 10, 24, 4); ctx.fill();
    drawRoundRect(cx + 55, cy - 8, 10, 24, 4); ctx.fill();
  }); }
  if (owned.includes('window_perch')) { withOffset('window_perch', () => {
    const px = 1280, py = 310;
    ctx.fillStyle = '#ddd';
    drawRoundRect(px - 30, py, 60, 8, 3); ctx.fill();
    ctx.fillStyle = '#eee';
    drawRoundRect(px - 28, py - 2, 56, 6, 2); ctx.fill();
    // Brackets
    ctx.fillStyle = '#aaa';
    ctx.fillRect(px - 26, py + 8, 4, 16);
    ctx.fillRect(px + 22, py + 8, 4, 16);
  }); }
  if (owned.includes('cat_gym')) { withOffset('cat_gym', () => {
    const gx = 1400, gy = 280;
    ctx.fillStyle = '#c8a060';
    ctx.fillRect(gx - 4, gy, 8, H * 0.35);
    ctx.fillStyle = '#6a4';
    drawRoundRect(gx - 22, gy + H * 0.22, 44, 10, 4); ctx.fill();
    ctx.fillStyle = '#e88aa0';
    drawRoundRect(gx - 18, gy + H * 0.18, 36, 14, 5); ctx.fill();
    ctx.fillStyle = '#6a4';
    drawRoundRect(gx - 20, gy + H * 0.06, 40, 10, 4); ctx.fill();
    ctx.fillStyle = '#7ab';
    drawRoundRect(gx - 16, gy + H * 0.01, 32, 16, 5); ctx.fill();
    // Rings
    ctx.strokeStyle = '#888';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(gx - 14, gy - 4, 5, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.arc(gx + 14, gy - 4, 5, 0, Math.PI * 2); ctx.stroke();
  }); }
  if (owned.includes('scratching_mat')) { withOffset('scratching_mat', () => {
    ctx.fillStyle = '#c8a060';
    drawRoundRect(1700, 380, 50, 14, 4); ctx.fill();
    ctx.strokeStyle = '#a08040';
    ctx.lineWidth = 1;
    for (let rm = 0; rm < 12; rm++) {
      ctx.beginPath(); ctx.moveTo(1702 + rm * 4, 380); ctx.lineTo(1702 + rm * 4, 394); ctx.stroke();
    }
  }); }
  if (owned.includes('teepee')) { withOffset('teepee', () => {
    const tx = 1080, ty = 340;
    ctx.fillStyle = '#c87050';
    ctx.beginPath();
    ctx.moveTo(tx - 28, ty + 30);
    ctx.lineTo(tx, ty - 15);
    ctx.lineTo(tx + 28, ty + 30);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#a05030';
    ctx.lineWidth = 2;
    ctx.stroke();
    // Opening
    ctx.fillStyle = '#4a3020';
    ctx.beginPath();
    ctx.moveTo(tx - 8, ty + 30);
    ctx.lineTo(tx, ty + 8);
    ctx.lineTo(tx + 8, ty + 30);
    ctx.closePath();
    ctx.fill();
    // Pole tops
    ctx.strokeStyle = '#8a6040';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(tx, ty - 15);
    ctx.lineTo(tx, ty - 25);
    ctx.stroke();
  }); }
  if (owned.includes('cat_wheel')) { withOffset('cat_wheel', () => {
    const wx = 1950, wy = 340;
    // Base
    ctx.fillStyle = '#888';
    drawRoundRect(wx - 25, wy + 10, 50, 8, 4); ctx.fill();
    // Wheel
    ctx.strokeStyle = '#aaa';
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(wx, wy, 26, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = '#999';
    ctx.lineWidth = 1.5;
    const wa = game.time * 2;
    for (let ri = 0; ri < 6; ri++) {
      const a = wa + (ri / 6) * Math.PI * 2;
      ctx.beginPath(); ctx.moveTo(wx, wy); ctx.lineTo(wx + Math.cos(a) * 24, wy + Math.sin(a) * 24); ctx.stroke();
    }
    ctx.fillStyle = '#bbb';
    ctx.beginPath(); ctx.arc(wx, wy, 4, 0, Math.PI * 2); ctx.fill();
  }); }
  if (owned.includes('treat_dispenser')) { withOffset('treat_dispenser', () => {
    const dx = 2050, dy = 350;
    ctx.fillStyle = '#6c5ce7';
    drawRoundRect(dx - 10, dy, 20, 24, 4); ctx.fill();
    ctx.fillStyle = '#88f';
    drawRoundRect(dx - 8, dy + 2, 16, 10, 3); ctx.fill();
    ctx.fillStyle = '#5a4ac7';
    ctx.fillRect(dx - 1, dy + 14, 2, 4);
    // Bowl
    ctx.fillStyle = '#ddd';
    ctx.beginPath();
    ctx.ellipse(dx, dy + 26, 10, 4, 0, 0, Math.PI * 2); ctx.fill();
    // Treat
    ctx.fillStyle = '#f80';
    ctx.beginPath();
    ctx.arc(dx, dy + 24, 2, 0, Math.PI * 2); ctx.fill();
  }); }
  if (owned.includes('food_mat')) { withOffset('food_mat', () => {
    ctx.fillStyle = 'rgba(200,160,120,0.5)';
    drawRoundRect(2120, 380, 56, 20, 4); ctx.fill();
    ctx.strokeStyle = 'rgba(180,140,100,0.6)';
    ctx.lineWidth = 1;
    drawRoundRect(2120, 380, 56, 20, 4); ctx.stroke();
  }); }
  if (owned.includes('cat_tree_house')) { withOffset('cat_tree_house', () => {
    const tx = 2200, ty = 260;
    ctx.fillStyle = '#c8a060';
    ctx.fillRect(tx - 5, ty + 40, 10, H * 0.4);
    // House box
    ctx.fillStyle = '#a07050';
    drawRoundRect(tx - 25, ty + 50, 50, 40, 5); ctx.fill();
    ctx.fillStyle = '#8a6040';
    drawRoundRect(tx - 23, ty + 52, 46, 36, 4); ctx.fill();
    // Window
    ctx.fillStyle = '#4af';
    ctx.beginPath(); ctx.arc(tx, ty + 68, 6, 0, Math.PI * 2); ctx.fill();
    // Top perch
    ctx.fillStyle = '#6a4';
    drawRoundRect(tx - 22, ty + 36, 44, 10, 4); ctx.fill();
    ctx.fillStyle = '#e88aa0';
    drawRoundRect(tx - 18, ty + 32, 36, 12, 5); ctx.fill();
    // Roof
    ctx.fillStyle = '#a05040';
    ctx.beginPath();
    ctx.moveTo(tx - 30, ty + 52); ctx.lineTo(tx, ty + 34); ctx.lineTo(tx + 30, ty + 52); ctx.closePath(); ctx.fill();
  }); }
  if (owned.includes('wall_shelves')) { withOffset('wall_shelves', () => {
    const sx = 2300, sy = 200;
    for (let wi = 0; wi < 3; wi++) {
      ctx.fillStyle = '#8a6040';
      ctx.fillRect(sx - 40, sy + wi * 28, 80, 5);
      ctx.fillStyle = '#a07050';
      ctx.fillRect(sx - 38, sy + wi * 28 + 5, 76, 2);
    }
    // Books on shelves
    const bc = ['#e44','#44a','#4a4','#fa0','#a4a'];
    for (let bi = 0; bi < 3; bi++) {
      ctx.fillStyle = bc[bi];
      ctx.fillRect(sx - 32 + bi * 11, sy + bi * 28 + 3, 9, 24);
    }
    // Plant on top shelf
    ctx.fillStyle = '#5a5';
    ctx.beginPath(); ctx.arc(sx + 22, sy + 2, 5, 0, Math.PI * 2); ctx.fill();
  }); }
  if (owned.includes('cat_bridge')) { withOffset('cat_bridge', () => {
    const bx = 2340, by = 190;
    ctx.fillStyle = '#8a6040';
    drawRoundRect(bx - 30, by, 60, 6, 3); ctx.fill();
    ctx.fillStyle = '#a07050';
    drawRoundRect(bx - 28, by - 1, 56, 4, 2); ctx.fill();
    // Rope rails
    ctx.strokeStyle = '#c8a060';
    ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(bx - 28, by - 8); ctx.lineTo(bx + 28, by - 8); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(bx - 26, by - 8); ctx.lineTo(bx - 26, by + 4); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(bx + 26, by - 8); ctx.lineTo(bx + 26, by + 4); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(bx, by - 8); ctx.lineTo(bx, by + 4); ctx.stroke();
  }); }
  if (owned.includes('heated_bed')) { withOffset('heated_bed', () => {
    ctx.fillStyle = '#e04040';
    drawEllipse(900, 365, 30, 12); ctx.fill();
    ctx.fillStyle = '#f06060';
    drawEllipse(900, 364, 24, 8); ctx.fill();
    // Heat lines
    ctx.strokeStyle = 'rgba(255,200,50,0.4)';
    ctx.lineWidth = 1.5;
    const hb = Math.sin(game.time * 3) * 0.3;
    for (let hi = 0; hi < 3; hi++) {
      ctx.beginPath();
      ctx.moveTo(900 - 8 + hi * 8, 344 - hb * 3);
      ctx.quadraticCurveTo(900 - 4 + hi * 8, 332 - hb * 3, 900 + hi * 8, 344 - hb * 3);
      ctx.stroke();
    }
  }); }
  if (owned.includes('couch_pillow')) { withOffset('couch_pillow', () => {
    ctx.fillStyle = '#a070d0';
    drawRoundRect(340 - 12, 328 - 6, 24, 18, 5); ctx.fill();
    ctx.fillStyle = '#b890e0';
    drawRoundRect(340 - 10, 328 - 4, 20, 14, 4); ctx.fill();
    ctx.strokeStyle = '#9060c0';
    ctx.lineWidth = 1;
    drawRoundRect(340 - 10, 328 - 4, 20, 14, 4); ctx.stroke();
  }); }

  // ── Upgrade add-ons ──
  drawFurnitureUpgrades();

  // ── Owned toys on the floor ──
  const toys = game.ownedToys;
  // Toy positions (spread across the floor)
  const toySpots = [
    { x: 340, y: H * 0.61 }, { x: 180, y: H * 0.60 }, { x: 460, y: H * 0.62 },
    { x: 120, y: H * 0.61 }, { x: 280, y: H * 0.63 }, { x: 400, y: H * 0.60 },
    { x: 220, y: H * 0.62 }, { x: 500, y: H * 0.61 },
  ];
  toys.forEach((toyId, i) => {
    const tPos = getToyXY(i);
    const tx = tPos.x, ty = tPos.y;

    if (toyId === 'yarn') {
      ctx.fillStyle = '#e55';
      ctx.beginPath(); ctx.arc(tx, ty, 7, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#c33';
      ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.arc(tx, ty, 4, 0.5, 4); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(tx + 5, ty + 3); ctx.quadraticCurveTo(tx + 12, ty + 8, tx + 15, ty + 2); ctx.stroke();
    }
    if (toyId === 'bell') {
      ctx.fillStyle = '#ffd700';
      ctx.beginPath(); ctx.arc(tx, ty - 3, 6, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#c8a000';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.fillStyle = '#222';
      ctx.beginPath(); ctx.arc(tx, ty, 1.5, 0, Math.PI * 2); ctx.fill();
    }
    if (toyId === 'mousetoy') {
      ctx.fillStyle = '#aaa';
      ctx.beginPath(); ctx.ellipse(tx, ty, 8, 5, 0.2, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#888';
      ctx.beginPath(); ctx.arc(tx - 6, ty - 3, 3, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#222';
      ctx.beginPath(); ctx.arc(tx - 7, ty - 4, 1, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#aaa';
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(tx + 7, ty); ctx.quadraticCurveTo(tx + 14, ty - 5, tx + 16, ty + 2); ctx.stroke();
    }
    if (toyId === 'fish_toy') {
      ctx.fillStyle = '#4ac';
      ctx.beginPath(); ctx.ellipse(tx, ty, 8, 4, 0, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.moveTo(tx + 6, ty); ctx.lineTo(tx + 12, ty - 4); ctx.lineTo(tx + 12, ty + 4); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#222';
      ctx.beginPath(); ctx.arc(tx - 3, ty - 1, 1, 0, Math.PI * 2); ctx.fill();
    }
    if (toyId === 'featherwand') {
      ctx.strokeStyle = '#8a6040';
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(tx, ty); ctx.lineTo(tx + 20, ty - 25); ctx.stroke();
      const featherWave = Math.sin(game.time * 2) * 3;
      ctx.fillStyle = '#e55';
      ctx.beginPath(); ctx.ellipse(tx + 20, ty - 27 + featherWave, 3, 8, 0.3, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#55e';
      ctx.beginPath(); ctx.ellipse(tx + 23, ty - 25 + featherWave, 3, 7, -0.2, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#e5e';
      ctx.beginPath(); ctx.ellipse(tx + 17, ty - 26 + featherWave, 2, 6, 0.5, 0, Math.PI * 2); ctx.fill();
    }
    if (toyId === 'butterfly') {
      const bfly = Math.sin(game.time * 4) * 0.4;
      const bx2 = tx + Math.sin(game.time * 1.5) * 8;
      const by2 = ty - 10 + Math.sin(game.time * 2) * 5;
      ctx.fillStyle = '#f6a';
      ctx.beginPath(); ctx.ellipse(bx2 - 5, by2, 5 + bfly * 3, 4, -0.3, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.ellipse(bx2 + 5, by2, 5 + bfly * 3, 4, 0.3, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#333';
      ctx.beginPath(); ctx.ellipse(bx2, by2, 1.5, 4, 0, 0, Math.PI * 2); ctx.fill();
    }
    if (toyId === 'laser') {
      ctx.fillStyle = '#666';
      drawRoundRect(tx - 3, ty - 2, 16, 6, 2);
      ctx.fill();
      ctx.fillStyle = '#e22';
      ctx.beginPath(); ctx.arc(tx + 14, ty + 1, 2, 0, Math.PI * 2); ctx.fill();
      if (!game.laserActive) {
        // Auto laser dot when not being controlled
        const dotX = tx + 40 + Math.sin(game.time * 3) * 30;
        const dotY = ty - 10 + Math.cos(game.time * 2.3) * 15;
        ctx.fillStyle = 'rgba(255,0,0,0.6)';
        ctx.beginPath(); ctx.arc(dotX, dotY, 3, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = 'rgba(255,100,100,0.2)';
        ctx.beginPath(); ctx.arc(dotX, dotY, 8, 0, Math.PI * 2); ctx.fill();
      }
      // Label hint
      ctx.fillStyle = 'rgba(0,0,0,0.3)'; ctx.font = '8px sans-serif'; ctx.textAlign = 'center';
      ctx.fillText('click & drag!', tx + 5, ty + 12);
    }
    if (toyId === 'rc_car') {
      const carX = tx + Math.sin(game.time * 1.2) * 15;
      const carY = ty + Math.cos(game.time * 0.8) * 5;
      ctx.fillStyle = '#44a';
      drawRoundRect(carX - 10, carY - 4, 20, 8, 3);
      ctx.fill();
      ctx.fillStyle = '#333';
      ctx.beginPath(); ctx.arc(carX - 6, carY + 4, 3, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(carX + 6, carY + 4, 3, 0, Math.PI * 2); ctx.fill();
      // Mouse ears on top
      ctx.fillStyle = '#888';
      ctx.beginPath(); ctx.arc(carX - 4, carY - 5, 3, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(carX + 4, carY - 5, 3, 0, Math.PI * 2); ctx.fill();
    }
    if (toyId === 'crinkle_ball') {
      ctx.fillStyle = '#4a8';
      ctx.beginPath(); ctx.arc(tx, ty, 7, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#3a7';
      ctx.lineWidth = 1.5;
      for (let ci = 0; ci < 5; ci++) {
        const a = (ci / 5) * Math.PI * 2;
        ctx.beginPath(); ctx.arc(tx + Math.cos(a) * 3, ty + Math.sin(a) * 3, 4, 0, Math.PI * 2); ctx.stroke();
      }
    }
    if (toyId === 'bouncy_ball') {
      const bb = Math.sin(game.time * 6) * 4;
      ctx.fillStyle = '#fa0';
      ctx.beginPath(); ctx.arc(tx, ty + bb, 7, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#fc0';
      ctx.beginPath(); ctx.arc(tx - 1, ty + bb - 2, 2, 0, Math.PI * 2); ctx.fill();
    }
    if (toyId === 'catnip_mouse') {
      ctx.fillStyle = '#a08060';
      ctx.beginPath(); ctx.ellipse(tx, ty, 8, 5, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#805040';
      ctx.beginPath(); ctx.arc(tx - 6, ty - 2, 3, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#222';
      ctx.beginPath(); ctx.arc(tx - 7, ty - 3, 1, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#a08060';
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(tx + 6, ty); ctx.quadraticCurveTo(tx + 14, ty - 4, tx + 15, ty + 2); ctx.stroke();
      // Catnip leaf
      ctx.fillStyle = '#5a5';
      ctx.beginPath(); ctx.ellipse(tx - 2, ty - 5, 3, 1.5, 0.5, 0, Math.PI * 2); ctx.fill();
    }
    if (toyId === 'cat_dancer') {
      ctx.strokeStyle = '#888';
      ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(tx, ty); ctx.lineTo(tx + 18, ty - 30); ctx.stroke();
      const dw = Math.sin(game.time * 4) * 4;
      ctx.fillStyle = '#e44';
      ctx.beginPath(); ctx.ellipse(tx + 18 + dw, ty - 32, 3, 7, 0.3, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#4ae';
      ctx.beginPath(); ctx.ellipse(tx + 22 + dw, ty - 30, 3, 6, -0.2, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#e4e';
      ctx.beginPath(); ctx.ellipse(tx + 15 + dw, ty - 31, 2, 5, 0.5, 0, Math.PI * 2); ctx.fill();
    }
    if (toyId === 'treat_puzzle') {
      ctx.fillStyle = '#6c5ce7';
      drawRoundRect(tx - 10, ty - 6, 20, 14, 3); ctx.fill();
      ctx.strokeStyle = '#5a4ac7';
      ctx.lineWidth = 1.5;
      drawRoundRect(tx - 10, ty - 6, 20, 14, 3); ctx.stroke();
      // Puzzle pieces
      ctx.fillStyle = '#f80';
      ctx.beginPath(); ctx.arc(tx - 4, ty - 2, 2.5, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#4ae';
      ctx.beginPath(); ctx.arc(tx + 5, ty + 1, 2.5, 0, Math.PI * 2); ctx.fill();
    }
    if (toyId === 'tunnel_tube') {
      ctx.fillStyle = '#f80';
      drawRoundRect(tx - 14, ty - 5, 28, 12, 6); ctx.fill();
      ctx.strokeStyle = '#d60';
      ctx.lineWidth = 1.5;
      drawRoundRect(tx - 14, ty - 5, 28, 12, 6); ctx.stroke();
      // Inside
      ctx.fillStyle = '#b50';
      drawRoundRect(tx - 10, ty - 2, 20, 6, 4); ctx.fill();
      // Ribs
      ctx.strokeStyle = 'rgba(0,0,0,0.15)';
      ctx.lineWidth = 2;
      for (let ri = 0; ri < 3; ri++) {
        ctx.beginPath(); ctx.moveTo(tx - 8 + ri * 6, ty - 5); ctx.lineTo(tx - 8 + ri * 6, ty + 5); ctx.stroke();
      }
    }
    if (toyId === 'automouse') {
      const amx = tx + Math.sin(game.time * 1.5) * 12;
      const amy = ty + Math.cos(game.time) * 5;
      ctx.fillStyle = '#888';
      drawRoundRect(amx - 8, amy - 4, 16, 8, 3); ctx.fill();
      ctx.fillStyle = '#666';
      ctx.beginPath(); ctx.arc(amx - 7, amy - 3, 3, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#222';
      ctx.beginPath(); ctx.arc(amx - 8, amy - 4, 1, 0, Math.PI * 2); ctx.fill();
      // Wheels
      ctx.fillStyle = '#444';
      ctx.beginPath(); ctx.arc(amx - 5, amy + 4, 2.5, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(amx + 5, amy + 4, 2.5, 0, Math.PI * 2); ctx.fill();
      // Antenna
      ctx.strokeStyle = '#666';
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(amx + 8, amy - 2); ctx.lineTo(amx + 14, amy - 8); ctx.stroke();
      ctx.fillStyle = '#e22';
      ctx.beginPath(); ctx.arc(amx + 14, amy - 8, 1.5, 0, Math.PI * 2); ctx.fill();
    }
  });
}

function drawStarShape(cx, cy, r, color) {
  ctx.fillStyle = color || '#ffd24a';
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const rr = i % 2 === 0 ? r : r * 0.45;
    const a = -Math.PI / 2 + i * Math.PI / 5;
    const x = cx + Math.cos(a) * rr;
    const y = cy + Math.sin(a) * rr;
    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.fill();
}

function drawCrown(cx, topY, r) {
  const baseY = topY + r;
  ctx.fillStyle = '#ffd24a';
  ctx.beginPath();
  ctx.moveTo(cx - r, baseY);
  ctx.lineTo(cx - r, baseY - r * 0.9);
  ctx.lineTo(cx - r * 0.5, baseY - r * 0.4);
  ctx.lineTo(cx, baseY - r * 1.2);
  ctx.lineTo(cx + r * 0.5, baseY - r * 0.4);
  ctx.lineTo(cx + r, baseY - r * 0.9);
  ctx.lineTo(cx + r, baseY);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = '#c89010';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.fillStyle = '#f66';
  ctx.beginPath(); ctx.arc(cx, baseY - r * 0.42, r * 0.16, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#6cf';
  ctx.beginPath(); ctx.arc(cx - r * 0.62, baseY - r * 0.36, r * 0.1, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(cx + r * 0.62, baseY - r * 0.36, r * 0.1, 0, Math.PI * 2); ctx.fill();
}

function drawUpgradeSparkles(x, y, t, count) {
  const n = count || 4;
  for (let i = 0; i < n; i++) {
    const a = t * 1.3 + i * (Math.PI * 2 / n);
    const r = 20 + Math.sin(t * 2 + i) * 5;
    const sx = x + Math.cos(a) * r;
    const sy = y + Math.sin(a) * r * 0.65;
    const s = 2.5 + Math.sin(t * 3 + i) * 1;
    ctx.fillStyle = `rgba(255,222,90,${0.55 + 0.3 * Math.sin(t * 3 + i)})`;
    ctx.beginPath();
    ctx.moveTo(sx, sy - s);
    ctx.lineTo(sx + s * 0.6, sy);
    ctx.lineTo(sx, sy + s);
    ctx.lineTo(sx - s * 0.6, sy);
    ctx.closePath();
    ctx.fill();
  }
}

function drawCatTreeUpgrades(pos, level, t) {
  if (level >= 2) {
    // Side platform with cushion
    ctx.fillStyle = '#8a6040';
    drawRoundRect(pos.x + 34, pos.y + 118, 48, 7, 3); ctx.fill();
    ctx.fillStyle = '#f3b6c8';
    drawEllipse(pos.x + 58, pos.y + 116, 18, 5); ctx.fill();
    ctx.strokeStyle = '#a07848';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(pos.x + 38, pos.y + 125);
    ctx.lineTo(pos.x + 6, pos.y + 150);
    ctx.stroke();
  }
  if (level >= 3) {
    // Second pole with basket
    ctx.fillStyle = '#c8a060';
    ctx.fillRect(pos.x - 56, pos.y + 150, 8, 110);
    ctx.fillStyle = '#b5854f';
    drawRoundRect(pos.x - 78, pos.y + 142, 52, 12, 6); ctx.fill();
    ctx.fillStyle = '#f3b6c8';
    drawEllipse(pos.x - 52, pos.y + 142, 20, 6); ctx.fill();
    ctx.strokeStyle = '#a07848';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(pos.x - 52, pos.y + 154);
    ctx.lineTo(pos.x - 10, pos.y + 178);
    ctx.stroke();
  }
  if (level >= 4) {
    // Sky lookout above the roof
    ctx.fillStyle = '#c8a060';
    ctx.fillRect(pos.x - 4, pos.y - 24, 8, 60);
    ctx.fillStyle = '#8a6040';
    drawRoundRect(pos.x - 40, pos.y - 32, 80, 7, 3); ctx.fill();
    ctx.fillStyle = '#f3b6c8';
    drawRoundRect(pos.x - 34, pos.y - 38, 68, 8, 4); ctx.fill();
    ctx.strokeStyle = '#a07848';
    ctx.lineWidth = 2;
    for (let i = 0; i < 4; i++) {
      const rx = pos.x - 34 + i * 22;
      ctx.beginPath(); ctx.moveTo(rx, pos.y - 38); ctx.lineTo(rx, pos.y - 50); ctx.stroke();
    }
    ctx.beginPath(); ctx.moveTo(pos.x - 36, pos.y - 50); ctx.lineTo(pos.x + 36, pos.y - 50); ctx.stroke();
    // Flag
    ctx.strokeStyle = '#8a6040';
    ctx.beginPath(); ctx.moveTo(pos.x + 30, pos.y - 50); ctx.lineTo(pos.x + 30, pos.y - 68); ctx.stroke();
    const wave = Math.sin(t * 3) * 3;
    ctx.fillStyle = '#f66';
    ctx.beginPath();
    ctx.moveTo(pos.x + 30, pos.y - 68);
    ctx.lineTo(pos.x + 48 + wave, pos.y - 64);
    ctx.lineTo(pos.x + 30, pos.y - 60);
    ctx.closePath(); ctx.fill();
  }
  if (level >= 3) drawUpgradeSparkles(pos.x, pos.y + 10, t, level >= 8 ? 6 : 4);
}

function drawCatTreeHighUpgrades(pos, level, t) {
  if (level >= 5) {
    // Banner flag on the side platform
    const poleX = pos.x + 70;
    const topY = pos.y + 70;
    ctx.strokeStyle = '#8a6040';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(poleX, pos.y + 118); ctx.lineTo(poleX, topY); ctx.stroke();
    const wave = Math.sin(t * 3 + 0.6) * 3;
    ctx.fillStyle = '#6ac';
    ctx.beginPath();
    ctx.moveTo(poleX, topY);
    ctx.lineTo(poleX + 28 + wave, topY + 8);
    ctx.lineTo(poleX, topY + 16);
    ctx.closePath(); ctx.fill();
  }
  if (level >= 6) {
    // Hanging plant under the side platform
    const px = pos.x + 52;
    ctx.fillStyle = '#c07050';
    drawRoundRect(px - 7, pos.y + 124, 14, 9, 3); ctx.fill();
    ctx.strokeStyle = '#4a8a4a';
    ctx.lineWidth = 1.5;
    for (let i = 0; i < 3; i++) {
      const vx = px - 4 + i * 4;
      ctx.beginPath();
      ctx.moveTo(vx, pos.y + 133);
      ctx.quadraticCurveTo(vx - 5, pos.y + 148, vx + 2, pos.y + 162);
      ctx.stroke();
    }
    ctx.fillStyle = '#5a5';
    for (let i = 0; i < 4; i++) {
      ctx.beginPath();
      ctx.arc(px - 6 + (i % 2) * 9, pos.y + 140 + i * 6, 3, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  if (level >= 7) {
    // Star mobile above the lookout
    const barY = Math.max(H * 0.10, pos.y - 92);
    const barW = 52;
    ctx.strokeStyle = 'rgba(180,150,100,0.6)';
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(pos.x, barY); ctx.lineTo(pos.x, pos.y - 50); ctx.stroke();
    ctx.strokeStyle = '#c8a060';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(pos.x - barW / 2, barY); ctx.lineTo(pos.x + barW / 2, barY); ctx.stroke();
    const colors = ['#f6a', '#6cf', '#fd6'];
    for (let i = 0; i < 3; i++) {
      const sx = pos.x - barW / 2 + (i + 1) * (barW / 4);
      const sw = Math.sin(t * 2 + i * 1.7) * 4;
      const sy = barY + 18 + Math.sin(t * 2 + i) * 3;
      ctx.strokeStyle = '#b09060';
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(sx, barY); ctx.lineTo(sx + sw, sy - 6); ctx.stroke();
      drawStarShape(sx + sw, sy, 5, colors[i]);
    }
  }
  if (level >= 8) {
    // Warm glow around the tree house
    ctx.save();
    ctx.globalAlpha = 0.3 + 0.12 * Math.sin(t * 2);
    ctx.strokeStyle = '#ffd45a';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.ellipse(pos.x, pos.y + 65, 46, 42, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }
  if (level >= 9) {
    // Gold star topper
    const starY = Math.max(H * 0.10, pos.y - 58);
    drawStarShape(pos.x, starY, 11, '#ffd24a');
    ctx.strokeStyle = '#c89010';
    ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.arc(pos.x, starY, 11, 0, Math.PI * 2); ctx.stroke();
  }
  if (level >= 10) {
    // Rainbow aura
    ctx.save();
    const colors = ['#f66', '#fa0', '#fd4', '#6d6', '#6cf', '#a6f'];
    for (let i = 0; i < colors.length; i++) {
      ctx.strokeStyle = colors[i];
      ctx.globalAlpha = 0.45;
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.arc(pos.x, pos.y + 40, 90 + i * 5, Math.PI * 1.05, Math.PI * 1.95);
      ctx.stroke();
    }
    ctx.restore();
    drawUpgradeSparkles(pos.x, pos.y - 20, t, 8);
  }
}

function drawUpgradeExtras(pos, fp, mount, level, t) {
  const oy = fp.oy || 0;
  const centerY = pos.y + oy;
  const boxTop = centerY - fp.h / 2;
  const boxBottom = centerY + fp.h / 2;
  const halfW = fp.w / 2;
  const tall = fp.h >= 90;
  const sideBaseY = tall ? H * 0.69 : Math.min(H * 0.69, boxBottom);

  if (level >= 5) {
    if (mount === 'wall') {
      // Mini framed picture beside the item
      const px = pos.x + halfW + 20;
      const py = centerY;
      ctx.fillStyle = '#8a6040';
      drawRoundRect(px - 13, py - 12, 26, 24, 3); ctx.fill();
      ctx.fillStyle = '#fff8e8';
      drawRoundRect(px - 10, py - 9, 20, 18, 2); ctx.fill();
      ctx.fillStyle = '#f4a442';
      ctx.beginPath(); ctx.arc(px, py + 3, 6, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.moveTo(px - 5, py + 1); ctx.lineTo(px - 2, py - 5); ctx.lineTo(px + 1, py + 1); ctx.fill();
      ctx.beginPath(); ctx.moveTo(px + 1, py + 1); ctx.lineTo(px + 4, py - 5); ctx.lineTo(px + 7, py + 1); ctx.fill();
      ctx.fillStyle = '#222';
      ctx.beginPath(); ctx.arc(px - 2, py + 4, 1.2, 0, Math.PI * 2); ctx.arc(px + 2, py + 4, 1.2, 0, Math.PI * 2); ctx.fill();
    } else {
      // Potted plant beside the item
      const px = pos.x + halfW + 18;
      const baseY = sideBaseY - 4;
      ctx.fillStyle = '#c07050';
      drawRoundRect(px - 8, baseY - 10, 16, 12, 3); ctx.fill();
      ctx.strokeStyle = '#4a8a4a';
      ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(px, baseY - 10); ctx.lineTo(px, baseY - 24); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(px, baseY - 18); ctx.quadraticCurveTo(px - 8, baseY - 22, px - 10, baseY - 28); ctx.stroke();
      ctx.fillStyle = '#5a5';
      ctx.beginPath(); ctx.arc(px - 6, baseY - 22, 5, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(px + 4, baseY - 25, 6, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(px, baseY - 31, 5, 0, Math.PI * 2); ctx.fill();
    }
  }
  if (level >= 6) {
    if (mount === 'wall') {
      // Hanging plant from the extra ledge
      const ledgeY = pos.y + Math.min(26, fp.h * 0.25);
      const px = pos.x - halfW + 16;
      ctx.fillStyle = '#c07050';
      drawRoundRect(px - 6, ledgeY - 2, 12, 9, 2); ctx.fill();
      ctx.strokeStyle = '#4a8a4a';
      ctx.lineWidth = 1.5;
      for (let i = 0; i < 3; i++) {
        const vx = px - 3 + i * 3;
        ctx.beginPath();
        ctx.moveTo(vx, ledgeY + 7);
        ctx.quadraticCurveTo(vx - 4, ledgeY + 15, vx + 1, ledgeY + 24);
        ctx.stroke();
      }
      ctx.fillStyle = '#5a5';
      for (let i = 0; i < 4; i++) {
        ctx.beginPath(); ctx.arc(px - 4 + (i % 2) * 7, ledgeY + 12 + i * 4, 2.5, 0, Math.PI * 2); ctx.fill();
      }
    } else {
      // Second cushion + paw print
      const px = pos.x - halfW - 18;
      const baseY = sideBaseY - 6;
      ctx.fillStyle = 'rgba(170,230,190,0.85)';
      drawEllipse(px, baseY, 14, 6); ctx.fill();
      ctx.strokeStyle = 'rgba(90,170,120,0.9)';
      ctx.lineWidth = 1.5;
      drawEllipse(px, baseY, 14, 6); ctx.stroke();
      ctx.fillStyle = '#3a8a5a';
      ctx.beginPath(); ctx.arc(px, baseY, 2.4, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(px - 4, baseY - 4, 1.5, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(px, baseY - 5.5, 1.5, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(px + 4, baseY - 4, 1.5, 0, Math.PI * 2); ctx.fill();
    }
  }
  if (level >= 7) {
    // Hanging star mobile above the item
    const barY = Math.max(H * 0.10, boxTop - 44);
    const barW = Math.min(76, Math.max(44, fp.w * 0.9));
    const x1 = pos.x - barW / 2;
    const x2 = pos.x + barW / 2;
    ctx.strokeStyle = 'rgba(180,150,100,0.55)';
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(x1, barY); ctx.lineTo(x1, boxTop); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(x2, barY); ctx.lineTo(x2, boxTop); ctx.stroke();
    ctx.strokeStyle = '#c8a060';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(x1, barY); ctx.lineTo(x2, barY); ctx.stroke();
    const colors = ['#f6a', '#6cf', '#fd6'];
    for (let i = 0; i < 3; i++) {
      const sx = x1 + (i + 1) * (barW / 4);
      const sw = Math.sin(t * 2 + i * 1.7) * 4;
      const sy = barY + 18 + Math.sin(t * 2 + i) * 3;
      ctx.strokeStyle = '#b09060';
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(sx, barY); ctx.lineTo(sx + sw, sy - 6); ctx.stroke();
      drawStarShape(sx + sw, sy, 5, colors[i]);
    }
  }
  if (level >= 8) {
    // Soft glow outline
    ctx.save();
    ctx.globalAlpha = 0.3 + 0.12 * Math.sin(t * 2);
    ctx.strokeStyle = '#ffd45a';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.ellipse(pos.x, centerY, halfW + 22, fp.h / 2 + 22, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }
  if (level >= 9) {
    drawCrown(pos.x, Math.max(H * 0.10, boxTop - 22), 11);
  }
  if (level >= 10) {
    // Rainbow aura + extra sparkles
    ctx.save();
    const colors = ['#f66', '#fa0', '#fd4', '#6d6', '#6cf', '#a6f'];
    for (let i = 0; i < colors.length; i++) {
      ctx.strokeStyle = colors[i];
      ctx.globalAlpha = 0.45;
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.arc(pos.x, centerY, halfW + 30 + i * 5, Math.PI * 1.05, Math.PI * 1.95);
      ctx.stroke();
    }
    ctx.restore();
    drawUpgradeSparkles(pos.x, centerY, t, 8);
  }
}

function drawFurnitureUpgradeParts(id, level) {
  const pos = getFurnitureXY(id);
  const fp = getFurnitureFootprint(id);
  const mount = getFurnitureMount(id);
  const t = game.time || 0;
  const oy = fp.oy || 0;
  const boxBottom = pos.y + oy + fp.h / 2;
  const boxTop = pos.y + oy - fp.h / 2;

  if (id === 'cat_tree_house') {
    drawCatTreeUpgrades(pos, level, t);
    if (level >= 5) drawCatTreeHighUpgrades(pos, level, t);
    return;
  }

  if (mount === 'wall') {
    if (level >= 2) {
      // Extra ledge with a tiny plant
      const ledgeY = pos.y + Math.min(26, fp.h * 0.25);
      ctx.fillStyle = '#a07050';
      drawRoundRect(pos.x - 34, ledgeY, 68, 5, 2); ctx.fill();
      ctx.fillStyle = '#8a6040';
      ctx.fillRect(pos.x - 28, ledgeY + 5, 5, 8);
      ctx.fillRect(pos.x + 23, ledgeY + 5, 5, 8);
      ctx.fillStyle = '#d07850';
      drawRoundRect(pos.x + 12, ledgeY - 8, 12, 8, 2); ctx.fill();
      ctx.fillStyle = '#5a5';
      ctx.beginPath(); ctx.arc(pos.x + 18, ledgeY - 12, 5, 0, Math.PI * 2); ctx.fill();
    }
    if (level >= 3) {
      // String lights
      const y = pos.y - Math.min(50, fp.h * 0.6);
      ctx.strokeStyle = 'rgba(120,90,60,0.8)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(pos.x - 44, y);
      ctx.quadraticCurveTo(pos.x, y + 12, pos.x + 44, y);
      ctx.stroke();
      const colors = ['#f66', '#ff0', '#6cf', '#8f6'];
      for (let i = 0; i < 7; i++) {
        const px = pos.x - 40 + i * 13.4;
        const py = y + 8 - Math.sin((i / 6) * Math.PI) * 9;
        ctx.fillStyle = colors[i % colors.length];
        ctx.beginPath(); ctx.arc(px, py, 2.5, 0, Math.PI * 2); ctx.fill();
      }
    }
    if (level >= 4) drawUpgradeSparkles(pos.x, boxTop + fp.h / 2, t, 5);
    if (level >= 5) drawUpgradeExtras(pos, fp, mount, level, t);
    return;
  }

  if (level >= 2) {
    // Cushion near the item's base
    ctx.fillStyle = 'rgba(255,210,120,0.55)';
    drawEllipse(pos.x, pos.y + 8, 28, 8); ctx.fill();
    ctx.strokeStyle = 'rgba(220,170,60,0.85)';
    ctx.lineWidth = 2;
    drawEllipse(pos.x, pos.y + 8, 28, 8); ctx.stroke();
  }
  if (level >= 3) {
    // Play arch with dangling toy
    const baseY = pos.y + 6;
    ctx.strokeStyle = '#c8a060';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(pos.x - 22, baseY);
    ctx.quadraticCurveTo(pos.x, baseY - 62, pos.x + 22, baseY);
    ctx.stroke();
    const sw = Math.sin(t * 2 + pos.x * 0.01) * 5;
    ctx.strokeStyle = '#b09060';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(pos.x + sw * 0.3, baseY - 58);
    ctx.lineTo(pos.x + sw, baseY - 32);
    ctx.stroke();
    ctx.fillStyle = '#f6a';
    ctx.beginPath(); ctx.arc(pos.x + sw, baseY - 27, 5, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#fce';
    ctx.beginPath(); ctx.arc(pos.x + sw - 1.5, baseY - 29, 1.5, 0, Math.PI * 2); ctx.fill();
  }
  if (level >= 4) drawUpgradeSparkles(pos.x, Math.max(boxTop, boxBottom - 48), t, 5);
  if (level >= 5) drawUpgradeExtras(pos, fp, mount, level, t);
}

function drawFurnitureUpgrades() {
  if (!Array.isArray(game.furniture)) return;
  for (const id of game.furniture) {
    const level = getFurnitureLevel(id);
    if (level <= 1) continue;
    drawFurnitureUpgradeParts(id, level);
  }
}

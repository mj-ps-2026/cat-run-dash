// ============================================================
// CAT RUN DASH - Input Handling (keyboard + multi-touch)
// Depends on: canvas, W, H, game (globals)
// ============================================================

const keys = {};
const mouse = { x: 0, y: 0, clicked: false, down: false, press: null };

const touchCtrl = {
  isTouch: false,
  joyId: null,
  joyCX: 0, joyCY: 0,
  joyDX: 0, joyDY: 0,
  joyActive: false,
  dashId: null,
  dashActive: false,
  walkScratchId: null,
  chaseScratchId: null,
  uiId: null,
  uiStartX: 0, uiStartY: 0,
  uiMoved: false,
  scrollLastY: 0,
  careScrollMode: false,
  careScrollStartX: 0,
  careScroll0: 0,
};

const JOY_BASE_X = 110, JOY_BASE_Y = 500;
const JOY_RADIUS = 55, JOY_MAX = 50, JOY_DEAD = 8, JOY_THRESH = 0.3;
const DASH_BTN_X = 710, DASH_BTN_Y = 500, DASH_BTN_R = 45;
const WALK_SCRATCH_TOUCH_X = 10, WALK_SCRATCH_TOUCH_Y = H - 50, WALK_SCRATCH_TOUCH_W = 120, WALK_SCRATCH_TOUCH_H = 44;
const CHASE_SCRATCH_TOUCH_X = 600, CHASE_SCRATCH_TOUCH_Y = 500, CHASE_SCRATCH_TOUCH_R = 48;

// --- Keyboard ---
document.addEventListener('keydown', e => { keys[e.code] = true; });
document.addEventListener('keyup', e => { keys[e.code] = false; });

// Keep the original grab point and track motion between animation frames.
function isCareControlAt(x, y) {
  return hitBox(x, y, 10, 10, 110, 32)
    || hitBox(x, y, 125, 10, 35, 32)
    || hitBox(x, y, 165, 10, 72, 32)
    || hitBox(x, y, 10, 50, 110, 38)
    || hitBox(x, y, 10, 95, 110, 22)
    || hitBox(x, y, 10, 130, 125, 36)
    || hitBox(x, y, 10, 175, 125, 36)
    || hitBox(x, y, W - 120, 10, 110, 35)
    || (y >= H - 85 && y <= H - 30);
}

function beginUiPress(p) {
  const scroll = game.homeScrollX || 0;
  const screen = game.screen;
  const onFurniture = screen === 'care' && getFurnitureHitboxes().some(b =>
    hitBox(p.x + scroll, p.y, b.x, b.y, b.w, b.h));
  mouse.x = p.x;
  mouse.y = p.y;
  mouse.clicked = false;
  mouse.down = true;
  mouse.press = {
    x: p.x, y: p.y, scroll, screen, moved: false, cancelled: false,
    handled: false,
    pan: screen === 'care' && p.y < H * 0.30 && !isCareControlAt(p.x, p.y) && !onFurniture,
  };
}

function moveUiPress(p) {
  mouse.x = p.x;
  mouse.y = p.y;
  const press = mouse.press;
  if (!mouse.down || !press) return;
  if (Math.hypot(p.x - press.x, p.y - press.y) > 6) press.moved = true;
  if (press.pan && press.moved && game.screen === 'care') {
    const maxS = Math.max(0, HOME_TOTAL_W - W);
    game.homeScrollX = Math.max(0, Math.min(maxS, press.scroll - (p.x - press.x)));
  }
}

function finishUiPress(p, cancelled = false) {
  if (!mouse.down || !mouse.press) return;
  moveUiPress(p);
  const press = mouse.press;
  press.cancelled = cancelled;
  mouse.down = false;
  const inside = p.x >= 0 && p.x <= W && p.y >= 0 && p.y <= H;
  const tapOnly = press.screen === 'care' || press.screen === 'store';
  mouse.clicked = !cancelled && inside && press.screen === game.screen && (!tapOnly || !press.moved);
}

// --- Mouse ---
canvas.addEventListener('mousedown', e => {
  if (e.button !== 0 || touchCtrl.uiId !== null) return;
  touchCtrl.isTouch = false;
  beginUiPress(touchToCanvas(e, canvas.getBoundingClientRect()));
});
canvas.addEventListener('mousemove', e => {
  if (touchCtrl.uiId !== null) return;
  moveUiPress(touchToCanvas(e, canvas.getBoundingClientRect()));
});
window.addEventListener('mousemove', e => {
  if (mouse.down && touchCtrl.uiId === null && e.target !== canvas) {
    moveUiPress(touchToCanvas(e, canvas.getBoundingClientRect()));
  }
});
window.addEventListener('mouseup', e => {
  if (e.button === 0 && touchCtrl.uiId === null) {
    finishUiPress(touchToCanvas(e, canvas.getBoundingClientRect()));
  }
});
window.addEventListener('blur', () => {
  finishUiPress({ x: mouse.x, y: mouse.y }, true);
  touchCtrl.uiId = null;
  touchCtrl.dashId = null;
  touchCtrl.dashActive = false;
  touchCtrl.walkScratchId = null;
  touchCtrl.chaseScratchId = null;
  for (const key of Object.keys(keys)) keys[key] = false;
});

// --- Touch helpers ---
function touchToCanvas(t, rect) {
  return {
    x: (t.clientX - rect.left) * (W / rect.width),
    y: (t.clientY - rect.top) * (H / rect.height),
  };
}

function wantsJoystick() {
  return false;
}

function wantsDashButton() {
  return (game.screen === 'chase' && !game.chase.won && !game.chase.lost) || game.screen === 'backyard';
}

function wantsWalkScratchButton() {
  if (game.screen === 'backyard') return true;
  return game.screen === 'walk' && !game.walk.caught && !game.walk.choosingCompanion && game.walk.dogs.length > 0;
}

function wantsChaseScratchButton() {
  return game.screen === 'chase' && !game.chase.won && !game.chase.lost;
}

// --- Multi-touch ---
canvas.addEventListener('touchstart', e => {
  e.preventDefault();
  touchCtrl.isTouch = true;
  const rect = canvas.getBoundingClientRect();

  for (const t of e.changedTouches) {
    const p = touchToCanvas(t, rect);

    // Walk: Scratch button (hold F)
    if (wantsWalkScratchButton() && touchCtrl.walkScratchId === null &&
        hitBox(p.x, p.y, WALK_SCRATCH_TOUCH_X, WALK_SCRATCH_TOUCH_Y, WALK_SCRATCH_TOUCH_W, WALK_SCRATCH_TOUCH_H)) {
      touchCtrl.walkScratchId = t.identifier;
      keys['KeyF'] = true;
      continue;
    }

    // Chase: Scratch button (hold F)
    if (wantsChaseScratchButton() && touchCtrl.chaseScratchId === null &&
        Math.hypot(p.x - CHASE_SCRATCH_TOUCH_X, p.y - CHASE_SCRATCH_TOUCH_Y) < CHASE_SCRATCH_TOUCH_R + 18) {
      touchCtrl.chaseScratchId = t.identifier;
      keys['KeyF'] = true;
      continue;
    }

    // Dash button zone (chase + backyard)
    if (wantsDashButton() && touchCtrl.dashId === null &&
        Math.hypot(p.x - DASH_BTN_X, p.y - DASH_BTN_Y) < DASH_BTN_R + 20) {
      touchCtrl.dashId = t.identifier;
      touchCtrl.dashActive = true;
      keys['Space'] = true;
      continue;
    }

    // One finger owns the UI gesture; other fingers cannot steal a drag.
    if (touchCtrl.uiId !== null || mouse.down) continue;
    touchCtrl.uiId = t.identifier;
    touchCtrl.scrollLastY = p.y;
    beginUiPress(p);
  }
}, { passive: false });

canvas.addEventListener('touchmove', e => {
  e.preventDefault();
  const rect = canvas.getBoundingClientRect();

  for (const t of e.changedTouches) {
    const p = touchToCanvas(t, rect);

    // UI touch (handles steering + store scroll + care sky pan)
    if (t.identifier === touchCtrl.uiId) {
      moveUiPress(p);
      if (game.screen === 'store' && mouse.press && mouse.press.moved) {
        game.storeScroll += (touchCtrl.scrollLastY - p.y) * 1.5;
      }
      touchCtrl.scrollLastY = p.y;
    }
  }
}, { passive: false });

function handleTouchEnd(e) {
  e.preventDefault();
  for (const t of e.changedTouches) {
    // Dash release
    if (t.identifier === touchCtrl.dashId) {
      touchCtrl.dashId = null;
      touchCtrl.dashActive = false;
      keys['Space'] = false;
      continue;
    }
    if (t.identifier === touchCtrl.walkScratchId) {
      touchCtrl.walkScratchId = null;
      keys['KeyF'] = false;
      continue;
    }
    if (t.identifier === touchCtrl.chaseScratchId) {
      touchCtrl.chaseScratchId = null;
      keys['KeyF'] = false;
      continue;
    }
    // UI release — register click (for buttons/walk/chase steering)
    if (t.identifier === touchCtrl.uiId) {
      const rect = canvas.getBoundingClientRect();
      const p = touchToCanvas(t, rect);
      finishUiPress(p, e.type === 'touchcancel');
      touchCtrl.uiId = null;
    }
  }
}
canvas.addEventListener('touchend', handleTouchEnd, { passive: false });
canvas.addEventListener('touchcancel', handleTouchEnd, { passive: false });

// --- Mouse wheel (store scroll) ---
canvas.addEventListener('wheel', e => {
  if (game.screen === 'store') {
    e.preventDefault();
    game.storeScroll += e.deltaY * 0.5;
  } else if (game.screen === 'care') {
    e.preventDefault();
    const maxS = Math.max(0, HOME_TOTAL_W - W);
    game.homeScrollX = Math.max(0, Math.min(maxS, (game.homeScrollX || 0) + (e.deltaY + e.deltaX) * 0.85));
  }
}, { passive: false });

// --- Virtual controls drawing (called from chase draw) ---
function drawTouchControls() {
  if (!touchCtrl.isTouch) return;

  // Dash button (chase + backyard)
  if (wantsDashButton()) {
    const ready = game.screen === 'chase'
      ? game.chase.dashCooldown <= 0
      : (game.backyard.dashCooldown || 0) <= 0;
    ctx.globalAlpha = ready ? 0.35 : 0.12;
    ctx.fillStyle = ready ? '#ffcc44' : '#666';
    ctx.beginPath();
    ctx.arc(DASH_BTN_X, DASH_BTN_Y, DASH_BTN_R, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.globalAlpha = ready ? 0.85 : 0.35;
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 18px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('DASH', DASH_BTN_X, DASH_BTN_Y + 6);
    ctx.globalAlpha = 1;
  }
}

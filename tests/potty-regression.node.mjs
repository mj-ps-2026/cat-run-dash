import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

// Load the game's real scripts in their browser order. Only graphics, audio,
// storage, and wall-clock timers are stubbed; care controls and AI run normally.
function gameSession({litter = {x: 620, y: 392}} = {}) {
  const noop = () => {};
  const gradient = { addColorStop: noop };
  const ctx = new Proxy({}, {
    get(obj, key) {
      if (key in obj) return obj[key];
      if (key === 'measureText') return text => ({width: String(text).length * 8});
      if (key === 'createLinearGradient' || key === 'createRadialGradient') return () => gradient;
      return noop;
    },
  });
  const canvas = {getContext: () => ctx, style: {}, addEventListener: noop};
  const audioCtx = class {
    createOscillator() { return {frequency: {}, connect: noop, start: noop, stop: noop}; }
    createGain() { return {gain: {setValueAtTime: noop, exponentialRampToValueAtTime: noop}, connect: noop}; }
  };
  const storage = new Map();
  const context = vm.createContext({
    console, window: {innerWidth: 800, innerHeight: 600, addEventListener: noop, AudioContext: audioCtx},
    document: {getElementById: () => canvas, addEventListener: noop},
    localStorage: {getItem: key => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value)},
    navigator: {maxTouchPoints: 0}, setTimeout: noop, setInterval: noop, clearInterval: noop,
  });
  const run = script => vm.runInContext(script, context);
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  for (const [,path] of html.matchAll(/<script src="([^"]+)"/g)) {
    if (path === 'js/main.js') continue;
    run(readFileSync(new URL('../' + path, import.meta.url), 'utf8'));
  }
  run(`
    Math.random = () => 0.5;
    bgMusic.enabled = false;
    game.screen = 'care';
    game.currentCat = createCatInstance(0);
    game.money = 500;
    game.furniture = ['foodbowl', 'foodbowl_blue'];
    game.furniturePos = {foodbowl: {x: 450, y: 370}, foodbowl_blue: {x: 725, y: 372}};
    initCatAI();
    game.catAI.x = 725; game.catAI.y = 370;
    game.catAI.nextStateTimer = 99;
  `);
  if (litter) run(`game.furniture.push('litterbox'); game.furniturePos.litterbox = ${JSON.stringify(litter)};`);
  const click = (x,y) => run(`
    mouse.x = ${x}; mouse.y = ${y}; mouse.clicked = true; mouse.down = false;
    if (game.screen === 'store') drawStore();
    else drawCare(0);
    mouse.clicked = false; mouse.press = null;
  `);
  const feed = (x,y) => { click(117,542); assert.equal(run('game.careMode'), 'feed'); click(x,y); };
  const advance = (seconds, until = 'false') => run(`
    (() => {
      for (let t = 0; t < ${seconds}; t += 0.05) {
        game.time += 0.05;
        updateCare(0.05);
        if (${until}) return true;
      }
      return false;
    })()
  `);
  function visit({floor = false, seconds = 35} = {}) {
    const initial = run(floor ? 'game.floorPoops.length' : 'game.litterboxClumps');
    assert.ok(advance(seconds, "game.catAI.state === 'pooping'"), 'cat never started its potty animation');
    if (!floor) assert.ok(run("Math.hypot(game.catAI.x - getFurnitureXY('litterbox').x, game.catAI.y - (getFurnitureXY('litterbox').y + 10)) <= 5"), 'cat did not reach the actual box');
    assert.ok(advance(5, (floor ? 'game.floorPoops.length' : 'game.litterboxClumps') + ' > ' + initial), 'cat never deposited waste');
    assert.equal(run(floor ? 'game.floorPoops.length' : 'game.litterboxClumps'), initial + 1);
  }
  return {run, click, feed, advance, visit};
}

for (const [name,x,y,credit] of [
  ['floor food',740,450,1], ['regular bowl',450,370,2], ['blue bowl bonus',725,372,2],
]) {
  test(name + ' earns credit and uses the actual litter box once', () => {
    const g = gameSession();
    g.run(`game.catAI.x = ${x}; game.catAI.y = ${y} - 10;`);
    g.feed(x,y);
    assert.equal(g.run('game.placedFood.inBowl'), credit === 2);
    g.visit();
    assert.equal(g.run('game.care.feed'), credit);
    assert.equal(g.run('game.placedFood'), null);
    assert.equal(g.run('game.litterboxDirt'), 0.07);
    assert.equal(g.run('game.floorPoops.length'), 0);
    assert.equal(g.run('game.catAI._poopCountPending'), 0);
  });
}

test('instant store bonus food needs a potty visit even at maximum feed credit', () => {
  const g = gameSession();
  g.run('game.care.feed = MAX_PER_ACTIVITY;');
  g.click(65,69);
  assert.equal(g.run('game.screen'), 'store');
  g.click(354,199); // Tuna Can, +2 feed
  assert.equal(g.run('game.money'), 496);
  g.click(55,24);
  assert.equal(g.run('game.screen'), 'care');
  g.visit();
  assert.equal(g.run('game.catAI._poopCountPending'), 0);
});

test('eating directly at an owned bowl without care credit still triggers potty', () => {
  const g = gameSession();
  g.run('game.catAI.x = 580');
  g.click(725,372);
  assert.equal(g.run('game.catAI._queuedBehavior'), 'eating');
  g.visit();
  assert.equal(g.run('game.care.feed'), 0);
});

test('a potty trip survives redirection and follows a moved litter box across the house', () => {
  const g = gameSession({litter: {x: 4300, y: 405}});
  g.feed(725,372);
  assert.ok(g.advance(10, "game.catAI._queuedBehavior === 'pooping'"));
  g.click(300,410); // Interrupt the walk.
  g.run('game.furniturePos.litterbox = {x: 4700, y: 405}');
  g.visit();
  assert.equal(g.run('game.floorPoops.length'), 0);
  assert.equal(g.run('game.care.feed'), 2);
});

test('moving the box mid-trip retargets the cat before it deposits waste', () => {
  const g = gameSession({litter: {x: 950, y: 392}});
  g.feed(725,372);
  assert.ok(g.advance(10, "game.catAI._queuedBehavior === 'pooping'"));
  g.run('game.furniturePos.litterbox = {x: 1200, y: 405}');
  g.visit();
});

test('without a box, one completed meal leaves a floor mess', () => {
  const g = gameSession({litter: null});
  g.feed(725,372);
  g.visit({floor: true});
  assert.equal(g.run('game.litterboxClumps'), 0);
  assert.equal(g.run('game.catAI._poopCountPending'), 0);
});

test('an interrupted meal resumes before it earns credit and then triggers potty', () => {
  const g = gameSession();
  g.feed(450,370);
  g.click(300,410); // Redirect while the cat is walking to food.
  assert.equal(g.run('game.care.feed'), 0);
  g.visit({seconds: 70});
  assert.equal(g.run('game.care.feed'), 2);
  assert.equal(g.run('game.placedFood'), null);
});

test('a trip interrupted by the chill zone resumes at home', () => {
  const g = gameSession();
  g.feed(725,372);
  assert.ok(g.advance(10, "game.catAI._queuedBehavior === 'pooping'"));
  g.click(65,148);
  assert.equal(g.run('game.screen'), 'timeout');
  g.run('updateTimeout(0.05)');
  assert.equal(g.run('game.litterboxClumps'), 0);
  g.run("game.screen = 'care'");
  g.visit();
});

test('a pending potty visit is restored from a save without duplicating a deposit', () => {
  const g = gameSession();
  g.feed(725,372);
  assert.ok(g.advance(10, "game.catAI._queuedBehavior === 'pooping'"));
  g.run('loadGame()');
  assert.equal(g.run('game.catAI._poopCountPending'), 1);
  g.visit();
  g.run('loadGame()');
  assert.equal(g.run('game.catAI._poopCountPending'), 0);
  assert.equal(g.run('game.litterboxClumps'), 1);
});

test('a litter box at the draggable left edge remains reachable', () => {
  const g = gameSession({litter: {x:30,y:405}});
  g.feed(725,372);
  g.visit();
});

test('a night beginning during a potty trip does not cancel it', () => {
  const g = gameSession();
  g.feed(725,372);
  assert.ok(g.advance(10, "game.catAI._queuedBehavior === 'pooping'"));
  g.run('game.nightTimer = 300');
  g.visit();
});

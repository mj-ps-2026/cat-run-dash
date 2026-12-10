import { test, expect } from '@playwright/test';

const url = 'http://127.0.0.1:5173';
const fixture = {
  screen: 'care', money: 500, currentCat: { id: 'cat_1', breed: 0, stage: 0, name: 'Test Cat' },
  furniture: ['catbed_green', 'foodbowl_blue', 'floor_lamp_brass', 'painting_sky', 'scratchpost_dark'],
  furniturePos: { catbed_green: { x: 450, y: 350 }, foodbowl_blue: { x: 725, y: 372 },
    floor_lamp_brass: { x: 560, y: 340 }, painting_sky: { x: 365, y: 145 },
    scratchpost_dark: { x: 250, y: 300 } },
  care: { feed: 0, play: 0, brush: 0, water: 0, walk: 0, gather: 0 },
};

async function ready(page) {
  await page.addInitScript(save => {
    if (!localStorage.getItem('catRunDash_save')) localStorage.setItem('catRunDash_save', JSON.stringify(save));
  }, fixture);
  await page.goto(url);
  await expect.poll(() => page.evaluate(() => game.screen)).toBe('care');
  await page.evaluate(() => {
    bgMusic.enabled = false;
    game.catAI.state = 'idle';
    game.catAI.nextStateTimer = 99;
    game.catAI.x = 725;
    game.catAI.y = 440;
  });
}
async function point(page, x, y) {
  const r = await page.locator('canvas').boundingBox();
  return { x: r.x + x * r.width / 800, y: r.y + y * r.height / 600 };
}
async function click(page, x, y) {
  const p = await point(page, x, y);
  await page.mouse.click(p.x, p.y);
}
async function drag(page, x1, y1, x2, y2) {
  const a = await point(page, x1, y1), b = await point(page, x2, y2);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 4 });
  await page.mouse.up();
}
async function position(page, id) {
  return page.evaluate(id => game.furniturePos[id], id);
}

test.use({ viewport: { width: 1000, height: 680 } });

test('feed on the visible right-hand floor and receive care credit', async ({page}) => {
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await ready(page);
  await click(page, 117, 542);
  await expect.poll(() => page.evaluate(() => game.careMode)).toBe('feed');
  await click(page, 740, 450);
  await expect.poll(() => page.evaluate(() => game.placedFood)).toMatchObject({ x: expect.closeTo(740, -1), y: expect.closeTo(450, -1), inBowl: false });
  await expect.poll(() => page.evaluate(() => game.care.feed), { timeout: 10000 }).toBe(1);
  expect(errors).toEqual([]);
});

test('drag a visible color variant and wall decoration; save exact layout across reload', async ({page}) => {
  await ready(page);
  // These are the actual artwork locations, not dynamically sampled hitbox centers.
  await drag(page, 450, 345, 600, 375);
  await expect.poll(() => position(page, 'catbed_green')).toMatchObject({ x: expect.closeTo(600, -1), y: expect.closeTo(380, -1) });
  await drag(page, 365, 135, 430, 155);
  await expect.poll(() => position(page, 'painting_sky')).toMatchObject({ x: expect.closeTo(430, -1), y: expect.closeTo(165, -1) });
  await expect.poll(() => page.evaluate(() => game.dragging)).toBeNull();
  const bed = await position(page, 'catbed_green');
  const painting = await position(page, 'painting_sky');
  await page.reload();
  await expect.poll(() => position(page, 'catbed_green')).toEqual(bed);
  await expect.poll(() => position(page, 'painting_sky')).toEqual(painting);
});

test('tap toggles a lamp instead of moving it even when cat mood is low', async ({page}) => {
  await ready(page);
  await click(page, 560, 305);
  await expect.poll(() => page.evaluate(() => isLampOn('floor_lamp_brass'))).toBe(false);
  expect(await position(page, 'floor_lamp_brass')).toEqual({x:560, y:340});
});

test('a press that starts in empty space does not pick up furniture en route', async ({page}) => {
  await ready(page);
  await drag(page, 340, 410, 450, 350);
  expect(await position(page, 'catbed_green')).toEqual({x:450, y:350});
});

test('furniture can be dragged while a care mode is active', async ({page}) => {
  await ready(page);
  await click(page, 117, 542);
  await expect.poll(() => page.evaluate(() => game.careMode)).toBe('feed');
  await drag(page, 450, 345, 600, 375);
  await expect.poll(() => position(page, 'catbed_green')).toMatchObject({x:expect.closeTo(600, -1), y:expect.closeTo(380, -1)});
  await expect.poll(() => page.evaluate(() => game.dragging)).toBeNull();
  expect(await page.evaluate(() => game.careMode)).toBe('feed');
  await click(page, 740, 450);
  await expect.poll(() => page.evaluate(() => game.careMode)).toBeNull();
  await click(page, 343, 542);
  await expect.poll(() => page.evaluate(() => game.careMode)).toBe('brush');
  await drag(page, 600, 375, 450, 345);
  await expect.poll(() => position(page, 'catbed_green')).toMatchObject({x:expect.closeTo(450, -1), y:expect.closeTo(350, -1)});
  expect(await page.evaluate(() => game.careMode)).toBe('brush');
});

test('brushing the cat still takes priority over furniture underneath', async ({page}) => {
  await ready(page);
  await page.evaluate(() => { game.catAI.x = 450; game.catAI.y = 345; });
  await click(page, 343, 542);
  await expect.poll(() => page.evaluate(() => game.careMode)).toBe('brush');
  const a = await point(page, 450, 345), b = await point(page, 480, 345);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  for (let i = 0; i < 4; i++) {
    await page.mouse.move(b.x, b.y);
    await page.waitForTimeout(40);
    await page.mouse.move(a.x, a.y);
    await page.waitForTimeout(40);
  }
  await page.mouse.up();
  await expect.poll(() => page.evaluate(() => game.care.brush)).toBeGreaterThan(0);
  expect(await position(page, 'catbed_green')).toEqual({x:450, y:350});
});

test('touch tap feeds into a blue bowl and touch drag moves furniture in a scaled canvas', async ({browser}) => {
  const context = await browser.newContext({ hasTouch: true, isMobile: true, viewport: {width: 390, height: 844} });
  const page = await context.newPage();
  try {
    await ready(page);
    let p = await point(page, 117, 542);
    await page.touchscreen.tap(p.x, p.y);
    await expect.poll(() => page.evaluate(() => game.careMode)).toBe('feed');
    p = await point(page, 725, 372);
    await page.touchscreen.tap(p.x, p.y);
    await expect.poll(() => page.evaluate(() => game.placedFood?.inBowl)).toBe(true);
    const session = await context.newCDPSession(page);
    const a = await point(page, 450, 345), b = await point(page, 600, 375);
    await session.send('Input.dispatchTouchEvent', {type:'touchStart', touchPoints:[{...a,id:1}]});
    await session.send('Input.dispatchTouchEvent', {type:'touchMove', touchPoints:[{...b,id:1}]});
    await session.send('Input.dispatchTouchEvent', {type:'touchEnd', touchPoints:[]});
    await expect.poll(() => position(page, 'catbed_green')).toMatchObject({x:expect.closeTo(600, -1), y:expect.closeTo(380, -1)});
    await expect.poll(() => page.evaluate(() => game.dragging)).toBeNull();
    p = await point(page, 343, 542);
    await page.touchscreen.tap(p.x, p.y);
    await expect.poll(() => page.evaluate(() => game.careMode)).toBe('brush');
    await session.send('Input.dispatchTouchEvent', {type:'touchStart', touchPoints:[{...b,id:2}]});
    await page.waitForTimeout(50);
    await session.send('Input.dispatchTouchEvent', {type:'touchMove', touchPoints:[{...a,id:2}]});
    await page.waitForTimeout(50);
    await session.send('Input.dispatchTouchEvent', {type:'touchEnd', touchPoints:[]});
    await expect.poll(() => position(page, 'catbed_green')).toMatchObject({x:expect.closeTo(450, -1), y:expect.closeTo(350, -1)});
    expect(await page.evaluate(() => game.careMode)).toBe('brush');
  } finally {
    await context.close();
  }
});

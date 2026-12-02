// T15 (T10 amendment DF) on the integrated build: the title's DIFFICULTY row, the rebuild it causes, and HARD in play.
import type { Page } from 'playwright/test';
import { LAUNCH_AT, linkSpyScript, nodeWait, openApp } from './lib/app';
import { expect, saveShot, test } from '../support/pw';

test.beforeEach(({}, info) => { test.skip(info.project.name !== 'gpu', 'gpu only'); });

interface Read { mode: number; y: number; warp: number; rebuilds: number; links: number; tick: number }

async function read(page: Page): Promise<Read> {
  return page.evaluate(() => {
    const e = window.__mvE2e!;
    return { mode: e.sim.mode, y: e.sim.y, warp: e.sim.warpSerial, rebuilds: e.counters.rebuilds, links: window.__mvLinks ?? -1, tick: e.sim.tick };
  });
}

async function centreOf(page: Page, sel: string): Promise<{ x: number; y: number }> {
  const b = (await page.locator(sel).boundingBox())!;
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
}

test('T15-E1: a DIFFICULTY press on the title rebuilds the road with no warp and no program link; LAUNCH locks it', async ({ page }, info) => {
  await page.addInitScript(linkSpyScript);
  const log = await openApp(page, '&tier=3');
  await nodeWait(500);
  const before = await read(page);
  expect(before.mode).toBe(0);
  await saveShot(page, info, 't15-title-normal-1920x1080');

  const hard = await centreOf(page, '[data-mv="difficulty-hard"]');
  await page.mouse.click(hard.x, hard.y);
  await expect.poll(async () => (await read(page)).rebuilds, { message: 'the layers rebuilt', timeout: 5000 }).toBeGreaterThan(before.rebuilds);
  await nodeWait(500);
  const after = await read(page);
  expect(after.mode, 'a choice is not a launch').toBe(0);
  expect(after.warp, 'no warp, so bests still count').toBe(0);
  expect(after.links, 'no program linked').toBe(before.links);
  await expect(page.locator('[data-mv="difficulty-hard"]')).toHaveAttribute('aria-pressed', 'true');
  expect(await page.evaluate(() => JSON.parse(window.localStorage.getItem('mv.settings.v1') ?? '{}') as { difficulty?: string })).toMatchObject({ difficulty: 'hard' });
  await saveShot(page, info, 't15-title-hard-1920x1080');

  // LAUNCH, where it always was, starts the run on HARD; the title and its row are then gone.
  await page.mouse.click(LAUNCH_AT.x, LAUNCH_AT.y);
  await expect.poll(async () => (await read(page)).mode, { timeout: 5000 }).toBe(1);
  // HARD's ceiling: hold up until the ship stops climbing.
  await page.keyboard.down('ArrowUp');
  await nodeWait(1500);
  const top = await read(page);
  expect(top.y, 'HARD lets the ship climb to 20').toBe(20);
  await saveShot(page, info, 't15-hard-chase-y20');
  await page.keyboard.up('ArrowUp');
  expect(log.of('error')).toEqual([]);
});

test('T15-E2: ?difficulty=hard plays HARD in every camera, the ship in frame at its ceiling', async ({ page }, info) => {
  const log = await openApp(page, '&tier=3&difficulty=hard');
  await nodeWait(300);
  await page.mouse.click(LAUNCH_AT.x, LAUNCH_AT.y);
  await expect.poll(async () => (await read(page)).mode, { timeout: 5000 }).toBe(1);
  await page.keyboard.down('ArrowUp');
  await nodeWait(1500);
  expect((await read(page)).y).toBe(20);
  for (const name of ['cockpit', 'nose']) {
    await page.keyboard.press('KeyC');
    await nodeWait(1200);
    await saveShot(page, info, `t15-hard-${name}-y20`);
  }
  await page.keyboard.up('ArrowUp');
  // Down to the floor: the camera follows the ship down too.
  await page.keyboard.press('KeyC');
  await page.keyboard.down('ArrowDown');
  await nodeWait(1500);
  await saveShot(page, info, 't15-hard-chase-floor');
  await page.keyboard.up('ArrowDown');
  expect(log.of('error')).toEqual([]);
});

test('T15-E3: ?difficulty=normal keeps the ceiling at 14', async ({ page }) => {
  await openApp(page, '&tier=3&difficulty=normal');
  await nodeWait(300);
  await page.mouse.click(LAUNCH_AT.x, LAUNCH_AT.y);
  await expect.poll(async () => (await read(page)).mode, { timeout: 5000 }).toBe(1);
  await page.keyboard.down('ArrowUp');
  await nodeWait(1500);
  expect((await read(page)).y).toBe(14);
  await page.keyboard.up('ArrowUp');
});

test('T15-E4: ?difficulty=easy, a screenshot of the gentler road', async ({ page }, info) => {
  const log = await openApp(page, '&tier=3&difficulty=easy');
  await nodeWait(300);
  await page.mouse.click(LAUNCH_AT.x, LAUNCH_AT.y);
  await expect.poll(async () => (await read(page)).mode, { timeout: 5000 }).toBe(1);
  await nodeWait(2500);
  await saveShot(page, info, 't15-easy-chase');
  expect(log.of('error')).toEqual([]);
});

test('T15-E5: on HARD a fence reaches over a ship at the ceiling of 20, since a fence hits at any height', async ({ page }, info) => {
  const log = await openApp(page, '&tier=3&difficulty=hard');
  await nodeWait(300);
  await page.mouse.click(LAUNCH_AT.x, LAUNCH_AT.y);
  await expect.poll(async () => (await read(page)).mode, { timeout: 5000 }).toBe(1);
  await page.keyboard.down('ArrowUp');
  await nodeWait(1500);
  expect((await read(page)).y).toBe(20);
  // The HARD world at the default seed has a fence at chunk 23, z 22.6; this frame stands 44 u short of it.
  await page.evaluate(() => { const mv = window.__mv!; mv.manual(true); mv.renderAt(22, 42, 28800); mv.renderAt(22, 42, 28800); });
  await saveShot(page, info, 't15-hard-fence-y20');
  // Where the fence's top lands on screen, read from the live camera and the props material, so the picture can be checked.
  const probe = await page.evaluate(() => {
    const e = window.__mvE2e!;
    const ctx = e.host.ctx;
    let scale = -1;
    ctx.scene.traverse((o) => {
      const m = (o as unknown as { material?: { uniforms?: Record<string, { value: unknown }> } }).material;
      const u = m?.uniforms?.['uFenceScale'];
      if (u !== undefined && typeof u.value === 'number') scale = u.value;
    });
    const cam = ctx.camera;
    cam.updateMatrixWorld(true);
    const v = cam.position.clone();
    const ndc = (y: number, d: number): number => v.set(0, y, -d).project(cam).y;
    return { scale, camY: cam.position.y, top21: ndc(21, 44.6), top15: ndc(15, 44.6) };
  });
  console.log(`FENCE probe ${JSON.stringify(probe)}`);
  expect(probe.scale).toBeCloseTo(21 / 15, 9);
  await page.keyboard.up('ArrowUp');
  expect(log.of('error')).toEqual([]);
});

test('T15-E6: the title with the DIFFICULTY row at 640 and 400 px wide, for viewing', async ({ page }, info) => {
  for (const v of [{ width: 640, height: 700 }, { width: 400, height: 820 }]) {
    await page.setViewportSize(v);
    const log = await openApp(page, '&tier=3');
    await nodeWait(500);
    await saveShot(page, info, `t15-title-${v.width}x${v.height}`);
    expect(log.of('error')).toEqual([]);
  }
});

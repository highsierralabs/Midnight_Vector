// T07's amendment DS and T08's amendment MS, end to end on a normal visit with real clicks: the soundtrack chosen on the
// title or in the cruise card is the score the audio engine plays. The page has no probe for the engine, so the row reads
// what only one score does: the dark bass makes a WaveShaperNode for every note, and the first score makes none after
// the graph's own two.
import type { Page } from 'playwright/test';
import { SETTINGS_KEY } from '../../src/ui/storage';
import { expect, test } from '../support/pw';
import { clickLaunch, nodeWait } from './lib/app';

test.use({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
test.beforeEach(({}, info) => { test.skip(info.project.name !== 'gpu', 'gpu only'); });

declare global {
  interface Window { __mvShapers?: number }
}

/** Counts WaveShaperNodes made on a live AudioContext. The kit's own shaper is on an OfflineAudioContext and is not counted. */
function shaperCounterScript(): void {
  window.__mvShapers = 0;
  const base = BaseAudioContext.prototype.createWaveShaper;
  BaseAudioContext.prototype.createWaveShaper = function counted(this: BaseAudioContext): WaveShaperNode {
    if (this instanceof AudioContext) window.__mvShapers = (window.__mvShapers ?? 0) + 1;
    return base.call(this);
  };
}

/** The graph's soft clip and safety clip (src/audio/graph.ts). */
const GRAPH_SHAPERS = 2;
/** A bar is 2.4 s and the scheduler looks .12 s ahead, so a change is in force by then, with room for a slow frame. */
const BAR_AND_WINDOW_MS = 3200;

const MODE = (page: Page) => page.locator('html');
const shapers = (page: Page): Promise<number> => page.evaluate(() => window.__mvShapers ?? -1);
const storedTrack = (page: Page): Promise<unknown> => page.evaluate((k) => {
  const raw = localStorage.getItem(k);
  return raw === null ? null : (JSON.parse(raw) as { track?: unknown }).track ?? null;
}, SETTINGS_KEY);

async function open(page: Page): Promise<string[]> {
  const problems: string[] = [];
  page.on('console', (m) => { if (m.type() === 'error' || (m.type() === 'warning' && m.text().startsWith('audio:'))) problems.push(m.text()); });
  page.on('pageerror', (e) => { problems.push(e.message); });
  await page.addInitScript(shaperCounterScript);
  await page.goto('/?tier=3');
  await expect(MODE(page)).toHaveAttribute('data-mv-boot', 'running', { timeout: 30_000 });
  return problems;
}

test('by default the first score plays: the graph makes its two shapers and no note makes another', async ({ page }) => {
  const problems = await open(page);
  await expect(page.locator('[data-mv="music-synthwave"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('[data-mv="music-darksynth"]')).toHaveAttribute('aria-pressed', 'false');
  expect(await shapers(page)).toBe(0);
  await clickLaunch(page);
  await expect(MODE(page)).toHaveAttribute('data-mv-mode', 'play');
  await expect.poll(() => shapers(page), { timeout: 10_000 }).toBe(GRAPH_SHAPERS);
  await nodeWait(6000);                       // two and a half bars of the first score's bass
  console.log(`music default: ${await shapers(page)} shapers after 6 s of the first score`);
  expect(await shapers(page)).toBe(GRAPH_SHAPERS);
  expect(problems).toEqual([]);
});

test('DARKSYNTH on the title plays the dark score from the first bar, the cruise card changes it within a bar, and a reload remembers it', async ({ page }) => {
  test.setTimeout(120_000);
  const problems = await open(page);
  await page.locator('[data-mv="music-darksynth"]').click();
  await expect(page.locator('[data-mv="music-darksynth"]')).toHaveAttribute('aria-pressed', 'true');
  expect(await storedTrack(page)).toBe('darksynth');
  expect(await shapers(page), 'choosing a soundtrack makes nothing audio before LAUNCH').toBe(0);

  await clickLaunch(page);
  await expect(MODE(page)).toHaveAttribute('data-mv-mode', 'play');
  // Eight bass notes a bar at the start of a run, so ten shapers is the graph's two and one bar of the dark bass.
  await expect.poll(() => shapers(page), { timeout: 15_000 }).toBeGreaterThanOrEqual(GRAPH_SHAPERS + 8);
  const first = await shapers(page);

  // The cruise card's button steps to the first score: after a bar and a window, no note makes a shaper.
  await page.keyboard.press('Escape');
  await expect(MODE(page)).toHaveAttribute('data-mv-mode', 'cruise');
  const button = page.locator('[data-mv="track"]');
  await expect(button).toHaveText('DARKSYNTH');
  await button.click();
  await expect(button).toHaveText('SYNTHWAVE');
  expect(await storedTrack(page)).toBe('synthwave');
  await nodeWait(BAR_AND_WINDOW_MS);
  const quietA = await shapers(page);
  await nodeWait(3000);
  const quietB = await shapers(page);
  expect(quietA).toBeGreaterThanOrEqual(first);
  expect(quietB, 'the first score makes no shaper').toBe(quietA);

  // And back: the dark bass again within a bar.
  await button.click();
  await expect(button).toHaveText('DARKSYNTH');
  await expect.poll(() => shapers(page), { timeout: BAR_AND_WINDOW_MS + 5000 }).toBeGreaterThanOrEqual(quietB + 4);
  console.log(`music change: ${first} shapers in the dark score, ${quietA} then ${quietB} over 3 s of the first score, ${await shapers(page)} after returning`);

  // The title shows the card's choice, and a reload starts in it.
  await page.reload();
  await expect(MODE(page)).toHaveAttribute('data-mv-boot', 'running', { timeout: 30_000 });
  await expect(page.locator('[data-mv="music-darksynth"]')).toHaveAttribute('aria-pressed', 'true');
  expect(await shapers(page)).toBe(0);
  await clickLaunch(page);
  await expect.poll(() => shapers(page), { timeout: 15_000 }).toBeGreaterThanOrEqual(GRAPH_SHAPERS + 8);
  expect(problems).toEqual([]);
});

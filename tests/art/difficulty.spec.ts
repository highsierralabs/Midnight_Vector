// T15 (T11 amendment DF): HARD raises the chase camera with the ship (FOLLOW_Y_HIGH .55 against .15), which DI-118 had kept
// low for the far-terrain sparkle, S1far. This spec measures S1far, cruise with props hidden as motion.spec.ts gates it, in
// the six biomes, on NORMAL at the art pose and on HARD with the DEMO ship high on a HARD gate. Report only: section 1 of
// plans/T15-difficulty.md says the HARD frame is measured and reported, not gated. NORMAL is gated by motion.spec.ts.
import type { Page, TestInfo } from 'playwright/test';
import { BIOME_NAMES } from '../../src/contracts/index';
import { test, expect } from '../support/pw';
import { buildCombos } from './support/combos';
import { ART_SEED, goto, harnessUrl, openHarness } from './support/capture';
import { runSequence, type SeqArgs } from './support/temporalPage';
import { LIMITS, BANDS, CRUISE_DU, SPARKLE_THRESH, TICKS_PER_FRAME } from './support/thresholds';

const SEED = ART_SEED;
const NO_PROPS: SeqArgs['layers'] = [['sky', true], ['terrain', true], ['props', false], ['fx', true]];
/** The HARD high band is [15, 18); the DEMO pilot is stepped until it flies at 17 or above. */
const HIGH_Y = 17;

function args(chunk: number, local: number, tick: number): SeqArgs {
  return {
    chunk, local, tick, frames: 48, du: CRUISE_DU, dticks: TICKS_PER_FRAME, post: 'full', layers: NO_PROPS, feel: null,
    sparkleBands: [[...BANDS.farFloor]], diffBands: [], thresh: SPARKLE_THRESH, heat: false, heatGain: 8,
    slitRows: [], slitCols: [], blocks: false, curvesEvery: 0, stripBox: null, stripAt: 0, stripCount: 0, keepFramesAt: [],
  };
}

async function measure(page: Page, info: TestInfo, difficulty: 'normal' | 'hard', high: boolean): Promise<{ y: number; far: number[] }> {
  await openHarness(page, info, { seed: SEED, tier: 3, period: 0 }, `${harnessUrl({ seed: SEED, tier: 3, period: 0 })}&difficulty=${difficulty}`);
  const pose = await page.evaluate(({ high, HIGH_Y }) => {
    const e = window.__mvE2e!;
    const lab = (window as unknown as { __mvLab: { stepToTick(t: number): number } }).__mvLab;
    if (high) {
      // Steady and high: the pilot is at rest near the top of its climb, so the frames that follow share one pose.
      for (let i = 0; i < 60_000 && !(e.sim.y >= HIGH_Y && Math.abs(e.sim.y - e.sim.prevY) < 0.01); i++) lab.stepToTick(e.sim.tick + 1);
    }
    return { y: e.sim.prevY, tick: e.sim.tick };
  }, { high, HIGH_Y });
  const combos = buildCombos(SEED);
  const far: number[] = [];
  for (let b = 0; b < 6; b++) {
    const s = combos.pairs.filter((p) => p.biome === b).sort((x, y) => x.z0 - y.z0)[0]!.tile;
    await goto(page, s);
    const r = await page.evaluate(runSequence, args(s.chunk, s.local, s.tick));
    far.push(r.sparkle[0]!);
  }
  return { y: pose.y, far };
}

test('T15: S1far, cruise with props hidden, NORMAL at the art pose against HARD high on a gate (printed, not gated)', async ({ page }, info) => {
  test.setTimeout(900_000);
  const normal = await measure(page, info, 'normal', false);
  const hard = await measure(page, info, 'hard', true);
  const pct = (v: number): string => `${(v * 100).toFixed(3)}%`;
  for (let b = 0; b < 6; b++) {
    console.log(`T15 S1far ${BIOME_NAMES[b]}: normal (ship y ${normal.y.toFixed(2)}) ${pct(normal.far[b]!)}, hard (ship y ${hard.y.toFixed(2)}) ${pct(hard.far[b]!)}`);
  }
  const worst = (a: number[]): number => Math.max(...a);
  console.log(`T15 S1far worst: normal ${pct(worst(normal.far))}, hard ${pct(worst(hard.far))}; NORMAL's gate is ${pct(LIMITS.S1far.value)}`);
  expect(hard.y, 'the HARD pose is high').toBeGreaterThanOrEqual(HIGH_Y);
  for (const v of [...normal.far, ...hard.far]) expect(Number.isFinite(v)).toBe(true);
});

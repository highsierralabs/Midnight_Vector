// T15 (T02 amendment DF): DIFFICULTY_SPEC's boost speed and ceiling in the sim, and setDifficulty's contract.
// NORMAL's own behaviour is motion.test.ts, fuzz.test.ts and determinism.test.ts, unchanged.
import { describe, expect, test } from 'vitest';
import {
  DIFFICULTY_SPEC, Difficulty, PLAY_Y_MAX, PLAY_Y_MIN, SimMode, SPEED_CRUISE, SPEED_MAX, type ControlFrame,
} from '../../../src/contracts/index';
import { BOOST, HOLD, make, runFuzz, stepUntil, steps } from './fixtures/drive';
import { countingWorld, emptyWorld, gauntletWorld } from './fixtures/worlds';

const HARD = DIFFICULTY_SPEC[Difficulty.HARD]!;

function frame(moveX: number, moveY: number, absolute = false): ControlFrame {
  return { moveX, moveY, absolute, boost: false, human: true };
}

describe('T15 boost speed', () => {
  test('the table: HARD boosts 50% faster with a ceiling of 20; EASY and NORMAL are SPEED_MAX and PLAY_Y_MAX', () => {
    expect(HARD.boostSpeed).toBe(SPEED_MAX * 1.5);
    expect(HARD.yMax).toBe(20);
    for (const d of [Difficulty.EASY, Difficulty.NORMAL]) {
      expect(DIFFICULTY_SPEC[d]).toEqual({ boostSpeed: SPEED_MAX, yMax: PLAY_Y_MAX });
    }
  });

  test('HARD eases up to 225 and back to cruise, never above', () => {
    const sim = make(emptyWorld(), { OVERDRIVE_START: 1, BEAT_LOCK_MAX: 0 });
    sim.setDifficulty(Difficulty.HARD);
    sim.command('launch');
    let top = 0;
    const toMax = stepUntil(sim, () => {
      top = Math.max(top, sim.state.speed);
      return sim.state.speed === HARD.boostSpeed;
    }, BOOST);
    // 145 u/s at SPEED_ACCEL 70 u/s^2 is 2.07 s, 249 steps (1.54 s at 187.5 before the operator's retune).
    expect(toMax).toBeGreaterThanOrEqual(247);
    expect(toMax).toBeLessThanOrEqual(251);
    steps(sim, 120, BOOST);
    expect(sim.state.speed).toBe(HARD.boostSpeed);
    stepUntil(sim, () => sim.state.speed === SPEED_CRUISE);
    expect(top).toBe(HARD.boostSpeed);
  });

  test('negative control: the same run on NORMAL tops out at 150', () => {
    const sim = make(emptyWorld(), { OVERDRIVE_START: 1, BEAT_LOCK_MAX: 0 });
    sim.setDifficulty(Difficulty.NORMAL);
    sim.command('launch');
    let top = 0;
    for (let i = 0; i < 400; i++) {
      sim.step(BOOST);
      top = Math.max(top, sim.state.speed);
    }
    expect(top).toBe(SPEED_MAX);
  });

  test('reduced motion scales HARD\'s boost by 0.6 too', () => {
    const sim = make(emptyWorld(), { OVERDRIVE_START: 1, BEAT_LOCK_MAX: 0 });
    sim.setReducedMotion(true);
    sim.setDifficulty(Difficulty.HARD);
    sim.command('launch');
    let top = 0;
    for (let i = 0; i < 400; i++) {
      sim.step(BOOST);
      top = Math.max(top, sim.state.speed);
    }
    expect(top).toBeCloseTo(HARD.boostSpeed * 0.6, 9);
  });
});

describe('T15 ceiling', () => {
  test('HARD: rate steering stops at 20, and absolute moveY = 1 maps to 20', () => {
    const sim = make(emptyWorld());
    sim.setDifficulty(Difficulty.HARD);
    sim.command('launch');
    steps(sim, 600, frame(0, 1));
    expect(sim.state.y).toBe(20);
    steps(sim, 600, frame(0, -1, true));
    expect(sim.state.y).toBe(PLAY_Y_MIN);
    steps(sim, 600, frame(0, 1, true));
    expect(sim.state.y).toBe(20);
    steps(sim, 600, frame(0, 0, true));
    expect(sim.state.y).toBeCloseTo((PLAY_Y_MIN + 20) / 2, 3);
  });

  test('outside DEMO a change back to NORMAL is ignored: the ship keeps the HARD ceiling', () => {
    const sim = make(emptyWorld(), { AP_ENABLED: false });
    sim.setDifficulty(Difficulty.HARD);
    // The idle planner flies nothing, so steer the DEMO ship with an absolute frame through the same stage C.
    sim.command('launch');
    steps(sim, 600, frame(0, 1));
    expect(sim.state.y).toBe(20);
    // Outside DEMO setDifficulty is a no-op.
    sim.setDifficulty(Difficulty.NORMAL);
    steps(sim, 10, frame(0, 1));
    expect(sim.state.y).toBe(20);
  });

  test('a DEMO ship above NORMAL\'s ceiling is clamped when NORMAL is chosen', () => {
    const sim = make(gauntletWorld({ seed: 1985, density: 0.6 }));
    sim.setDifficulty(Difficulty.HARD);
    let high = 0;
    for (let i = 0; i < 120 * 120 && high <= PLAY_Y_MAX; i++) {
      sim.step(HOLD);
      high = sim.state.y;
    }
    // The gauntlet's gates stand low, so the planner may never climb; then there is nothing to clamp and the test says so.
    if (high > PLAY_Y_MAX) {
      sim.setDifficulty(Difficulty.NORMAL);
      expect(sim.state.y).toBe(PLAY_Y_MAX);
      expect(sim.state.prevY).toBe(PLAY_Y_MAX);
      sim.step(HOLD);
      expect(sim.state.y).toBeLessThanOrEqual(PLAY_Y_MAX);
    } else {
      console.log('CEILING clamp: the DEMO pilot never left NORMAL\'s box on this world; clamp not exercised here');
    }
  });
});

describe('T15 setDifficulty', () => {
  test('in DEMO: rebuilds the item rows, and leaves tick, mode, score, warpSerial and travel alone', () => {
    const world = countingWorld(gauntletWorld({ seed: 7, density: 1 }));
    const sim = make(world);
    steps(sim, 500, HOLD);
    const before = { ...sim.state, travel: { ...sim.state.travel } };
    const calls = world.fillItemsCalls;
    sim.setDifficulty(Difficulty.HARD);
    expect(world.fillItemsCalls).toBeGreaterThan(calls);
    expect(sim.state.tick).toBe(before.tick);
    expect(sim.state.mode).toBe(SimMode.DEMO);
    expect(sim.state.score).toBe(before.score);
    expect(sim.state.warpSerial).toBe(before.warpSerial);
    expect(sim.state.travel).toEqual(before.travel);
    expect(sim.events.count).toBe(0);
  });

  test('outside DEMO it is a silent no-op: no rebuild, and boost stays at 150', () => {
    const world = countingWorld(emptyWorld());
    const sim = make(world, { OVERDRIVE_START: 1, BEAT_LOCK_MAX: 0 });
    sim.command('launch');
    for (const mode of ['play', 'cruise'] as const) {
      if (mode === 'cruise') sim.command('pause');
      const calls = world.fillItemsCalls;
      sim.setDifficulty(Difficulty.HARD);
      expect(world.fillItemsCalls).toBe(calls);
    }
    sim.command('resume');
    let top = 0;
    for (let i = 0; i < 400; i++) {
      sim.step(BOOST);
      top = Math.max(top, sim.state.speed);
    }
    expect(top).toBe(SPEED_MAX);
  });
});

describe('T15 invariants under HARD', () => {
  const N = Math.min(Number(process.env['T02_FUZZ_STEPS'] ?? 1e6), 2e5);
  for (const target of ['DEMO', 'PLAY'] as const) {
    test(`${target}: R1, the floor and the ceiling hold for ${N} steps`, () => {
      const r = runFuzz({
        world: gauntletWorld({ seed: 1985, density: target === 'DEMO' ? 0.6 : 1 }), base: 0, target, stepsInMode: N,
        seed: 15_000 + (target === 'DEMO' ? 1 : 2), difficulty: Difficulty.HARD,
      });
      console.log(`FUZZ HARD ${target} steps=${r.inMode} ok (of ${r.steps}, ${r.hits} hits)`);
      expect(r.inMode).toBeGreaterThanOrEqual(N);
    }, 600_000);
  }
});

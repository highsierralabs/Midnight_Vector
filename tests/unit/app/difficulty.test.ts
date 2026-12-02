// T15 (T10 amendment DF): the world switch, HARD's camera framing, and the autopilot on the real EASY and HARD worlds.
import { PerspectiveCamera, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import {
  CAMERA_FAR, CAMERA_FOV, CAMERA_NEAR, CAMERA_PITCH, CAMERA_Y, DEFAULT_SEED, DIFFICULTY_SPEC, Difficulty, PLAY_Y_MAX, PLAY_Y_MIN,
  SHIP_FORWARD,
} from '../../../src/contracts/index';
import { FOLLOW_Y, FOLLOW_Y_HIGH, followGainY } from '../../../src/app/follow';
import { createDifficultyWorld } from '../../../src/app/worlds';
import { buildShipBody } from '../../../src/render/props/ship';
import { createWorld } from '../../../src/world/index';
import { measureAutopilot } from '../sim/fixtures/metrics';
import { newItemRow } from '../world/support/rows';

const SHIP = buildShipBody().position;
/** Section 6.1's pitch range for the ship body, as follow.test.ts poses it. */
const PITCH_MAX = 0.22;
/** NORMAL's own worst: the ship's top at y 14 with FOLLOW_Y, nose up. HARD must frame its ceiling no worse. */
const NORMAL_WORST = 0.9;

/** The ship body's highest (top) or lowest NDC y, at height y, pitched, with the camera following y at gain g. Aspect does not enter: three's FOV is vertical. */
function ndcY(y: number, g: number, pitch: number, top: boolean): number {
  const cam = new PerspectiveCamera(CAMERA_FOV, 16 / 9, CAMERA_NEAR, CAMERA_FAR);
  cam.position.set(0, CAMERA_Y + g * (y - 6), 0);
  cam.rotation.set(CAMERA_PITCH, 0, 0);
  cam.updateMatrixWorld(true);
  cam.updateProjectionMatrix();
  const v = new Vector3();
  const cp = Math.cos(pitch), sp = Math.sin(pitch);
  let out = top ? -Infinity : Infinity;
  for (let i = 0; i < SHIP.length; i += 3) {
    const lx = SHIP[i]!, ly1 = SHIP[i + 1]!, lz0 = SHIP[i + 2]!;
    const ly = cp * ly1 + sp * lz0;
    const lz = -sp * ly1 + cp * lz0;
    v.set(lx, y + ly, -SHIP_FORWARD + lz).project(cam);
    out = top ? Math.max(out, v.y) : Math.min(out, v.y);
  }
  return out;
}

function worstOver(yMax: number, g: number): { top: number; bottom: number } {
  let top = -Infinity, bottom = Infinity;
  for (let y = PLAY_Y_MIN; y <= yMax + 1e-9; y += 0.5) {
    for (const p of [0, PITCH_MAX, -PITCH_MAX]) {
      top = Math.max(top, ndcY(y, g, p, true));
      bottom = Math.min(bottom, ndcY(y, g, p, false));
    }
  }
  return { top, bottom };
}

describe('T15 camera framing', () => {
  it('EASY and NORMAL keep FOLLOW_Y exactly; HARD uses FOLLOW_Y_HIGH', () => {
    expect(followGainY(Difficulty.EASY)).toBe(FOLLOW_Y);
    expect(followGainY(Difficulty.NORMAL)).toBe(FOLLOW_Y);
    expect(followGainY(Difficulty.HARD)).toBe(FOLLOW_Y_HIGH);
  });

  it('the whole ship stays in frame from y 2 to HARD\'s 20, no higher on screen than NORMAL\'s own worst', () => {
    const normal = worstOver(PLAY_Y_MAX, FOLLOW_Y);
    const hard = worstOver(DIFFICULTY_SPEC[Difficulty.HARD]!.yMax, FOLLOW_Y_HIGH);
    console.log(`FRAMING NDC y normal top=${normal.top.toFixed(3)} bottom=${normal.bottom.toFixed(3)}; hard top=${hard.top.toFixed(3)} bottom=${hard.bottom.toFixed(3)}`);
    expect(normal.top).toBeLessThan(NORMAL_WORST);
    expect(hard.top).toBeLessThan(NORMAL_WORST);
    expect(hard.bottom).toBeGreaterThan(-NORMAL_WORST);
  });

  it('negative control: NORMAL\'s gain at HARD\'s ceiling puts the ship out of frame', () => {
    const r = worstOver(DIFFICULTY_SPEC[Difficulty.HARD]!.yMax, FOLLOW_Y);
    expect(r.top).toBeGreaterThan(1);
  });
});

describe('T15 world switch', () => {
  it('starts NORMAL, byte-identical to createWorld; set() changes only fillItems', () => {
    const dw = createDifficultyWorld(DEFAULT_SEED, 0);
    const plain = createWorld({ seed: DEFAULT_SEED, periodChunks: 0 });
    const hard = createWorld({ seed: DEFAULT_SEED, periodChunks: 0, difficulty: Difficulty.HARD });
    const a = newItemRow();
    const b = newItemRow();
    expect(dw.difficulty).toBe(Difficulty.NORMAL);
    for (let c = 0; c < 600; c++) {
      dw.world.fillItems(c, a);
      plain.fillItems(c, b);
      expect(a.data).toEqual(b.data);
    }
    const height = dw.world.height, props = dw.world.fillProps, zone = dw.world.zoneAt, bend = dw.world.bendAt;
    dw.set(Difficulty.HARD);
    expect(dw.difficulty).toBe(Difficulty.HARD);
    let differs = 0;
    for (let c = 0; c < 600; c++) {
      dw.world.fillItems(c, a);
      hard.fillItems(c, b);
      expect(a.data).toEqual(b.data);
      plain.fillItems(c, b);
      if (a.count !== b.count || a.data.some((x, i) => x !== b.data[i])) differs++;
    }
    expect(differs).toBeGreaterThan(100);
    // The terrain, props, zones and bend are the base world's own functions in every difficulty.
    expect(dw.world.height).toBe(height);
    expect(dw.world.fillProps).toBe(props);
    expect(dw.world.zoneAt).toBe(zone);
    expect(dw.world.bendAt).toBe(bend);
    dw.set(Difficulty.NORMAL);
    for (let c = 0; c < 100; c++) {
      dw.world.fillItems(c, a);
      plain.fillItems(c, b);
      expect(a.data).toEqual(b.data);
    }
  });
});

describe('T15 the autopilot on the real world', () => {
  for (const d of [Difficulty.EASY, Difficulty.HARD]) {
    it(`threads at least 80% of gates on ${d === Difficulty.EASY ? 'EASY' : 'HARD'}, and never holds still over 1 s`, () => {
      const m = measureAutopilot(createWorld({ seed: DEFAULT_SEED, periodChunks: 0, difficulty: d }), 600, undefined, d);
      console.log(`AUTOPILOT ${d === Difficulty.EASY ? 'EASY' : 'HARD'} real world: thread ${m.threadPct.toFixed(1)}% of ${m.gates}, hit ${m.hitPct.toFixed(2)}% of ${m.hazards}, still ${m.maxStillS.toFixed(2)} s`);
      expect(m.gates).toBeGreaterThan(200);
      expect(m.threadPct).toBeGreaterThanOrEqual(80);
      expect(m.maxStillS).toBeLessThanOrEqual(1);
    }, 180_000);
  }
});

// T15 (T01 amendment DF): the item rows of EASY and HARD. NORMAL's own tests are items.test.ts, unchanged.
import { describe, expect, it } from 'vitest';
import {
  Difficulty, ITEM_KIND_COUNT, ITEM_SPEC, ITEM_STRIDE, ItemField, ItemKind, PLAY_HALF_X, PLAY_Y_MIN,
  DIFFICULTY_SPEC, type ItemRow,
} from '../../../src/contracts/index';
import { createWorld } from '../../../src/world/index';
import { createItems } from '../../../src/world/items';
import { LANE_SPEC, laneHeight, laneNode, type LaneSpec } from '../../../src/world/lanes';
import { createZones } from '../../../src/world/zones';
import { fnv1a, itemBytes, newItemRow } from './support/rows';

const SEED = 1985;
const LONG = 180_000;
const SHIP_R = 2;
const zones = createZones(SEED, 0);
const fill = [
  createItems(SEED, 0, zones, Difficulty.EASY),
  createItems(SEED, 0, zones, Difficulty.NORMAL),
  createItems(SEED, 0, zones, Difficulty.HARD),
];
const FENCE_LANE_MAX = [28, 28, 34];

function pathX(spec: LaneSpec, chunk: number, zLocal: number): number {
  const n = Math.floor(chunk / 3);
  const t = (zLocal + (chunk - 3 * n) * 64) / 192;
  const g0 = laneNode(SEED, n, spec);
  return g0 + (laneNode(SEED, n + 1, spec) - g0) * t;
}
function pathY(spec: LaneSpec, chunk: number, zLocal: number): number {
  const n = Math.floor(chunk / 3);
  const t = (zLocal + (chunk - 3 * n) * 64) / 192;
  const h0 = laneHeight(SEED, n, spec);
  return h0 + (laneHeight(SEED, n + 1, spec) - h0) * t;
}

/** items.test.ts's pathHits, on the straight path of a given lane spec. */
function pathHits(spec: LaneSpec, row: ItemRow, chunk: number): string[] {
  const out: string[] = [];
  for (let i = 0; i < row.count; i++) {
    const o = i * ITEM_STRIDE;
    const kind = row.data[o + ItemField.KIND]!;
    const x = row.data[o + ItemField.X]!;
    const y = row.data[o + ItemField.Y]!;
    const z = row.data[o + ItemField.Z_LOCAL]!;
    const r = row.data[o + ItemField.RADIUS]!;
    const a = row.data[o + ItemField.A]!;
    const b = row.data[o + ItemField.B]!;
    const px = pathX(spec, chunk, z);
    const py = pathY(spec, chunk, z);
    if (kind === ItemKind.GATE) {
      if (Math.hypot(px - x, py - y) > r) out.push(`gate missed at ${chunk}`);
    } else if (kind === ItemKind.FENCE) {
      if (Math.abs(px - a) > b - SHIP_R) out.push(`fence gap missed at ${chunk}`);
    } else if (kind === ItemKind.SPIKE) {
      if (Math.hypot(px - x, py - y) <= r + SHIP_R) out.push(`spike hit at ${chunk}`);
    } else if (kind === ItemKind.DRONE) {
      const dx = Math.max(Math.abs(px - x) - a, 0);
      if (Math.hypot(dx, py - y) <= r + SHIP_R) out.push(`drone hit at ${chunk}`);
    } else if (kind === ItemKind.TRAFFIC) {
      for (let d = 0; d <= a; d += 8) {
        const span = z + d;
        const rowChunk = chunk + Math.floor(span / 64);
        const local = span - Math.floor(span / 64) * 64;
        if (Math.hypot(pathX(spec, rowChunk, local) - x, pathY(spec, rowChunk, local) - y) <= r + SHIP_R) out.push(`traffic hit at ${chunk}`);
      }
    }
  }
  return out;
}

function schemaProblems(d: Difficulty, row: ItemRow): string[] {
  const out: string[] = [];
  const kinds = new Int32Array(ITEM_KIND_COUNT);
  for (let i = 0; i < row.count; i++) {
    const o = i * ITEM_STRIDE;
    const kind = row.data[o + ItemField.KIND]!;
    kinds[kind] = kinds[kind]! + 1;
    const x = row.data[o + ItemField.X]!;
    const a = row.data[o + ItemField.A]!;
    if (Math.abs(x) > PLAY_HALF_X + 2) out.push(`kind ${kind} outside the play window`);
    if (kind === ItemKind.DRONE && Math.abs(x) + a > 40 + 1e-5) out.push('drone swing outside the window');
    if (kind === ItemKind.FENCE && Math.abs(a) > FENCE_LANE_MAX[d]!) out.push('fence gap centre');
    if (kind === ItemKind.GATE && row.data[o + ItemField.A] === 0) {
      const y = row.data[o + ItemField.Y]!;
      if (y < 8 - 1e-6 || y > DIFFICULTY_SPEC[d]!.yMax) out.push(`gate height ${y}`);
    }
  }
  for (let k = 0; k < ITEM_KIND_COUNT; k++) if (kinds[k]! > ITEM_SPEC[k]!.perChunk) out.push(`perChunk of kind ${k}`);
  return out;
}

function hazardsIn(d: Difficulty, firstZone: number): number {
  const row = newItemRow();
  let n = 0;
  for (let c = firstZone * 100; c < (firstZone + 6) * 100; c++) {
    fill[d]!(c, row);
    for (let i = 0; i < row.count; i++) {
      const k = row.data[i * ITEM_STRIDE + ItemField.KIND];
      if (k === ItemKind.SPIKE || k === ItemKind.FENCE || k === ItemKind.DRONE || k === ItemKind.TRAFFIC) n++;
    }
  }
  return n;
}

describe('T15 lanes', () => {
  it('NORMAL is the lane from before T15', () => {
    expect(LANE_SPEC[Difficulty.NORMAL]).toEqual({ amp: 26, yLow: 8, bandLow: 2, yHigh: 11, bandHigh: 2 });
    for (let n = -30; n < 3000; n++) {
      expect(laneNode(SEED, n, LANE_SPEC[Difficulty.NORMAL])).toBe(laneNode(SEED, n));
      expect(laneHeight(SEED, n, LANE_SPEC[Difficulty.NORMAL])).toBe(laneHeight(SEED, n));
    }
  });

  it('steps between consecutive gates: EASY under NORMAL under HARD, sideways and in height', () => {
    const N = 20_000;
    const mean = (spec: LaneSpec, f: (s: LaneSpec, n: number) => number): number => {
      let s = 0;
      for (let n = 0; n < N; n++) s += Math.abs(f(spec, n + 1) - f(spec, n));
      return s / N;
    };
    const side = (s: LaneSpec, n: number): number => laneNode(SEED, n, s);
    const up = (s: LaneSpec, n: number): number => laneHeight(SEED, n, s);
    const [e, m, h] = [LANE_SPEC[0]!, LANE_SPEC[1]!, LANE_SPEC[2]!];
    console.log(`LANE mean step x easy=${mean(e, side).toFixed(2)} normal=${mean(m, side).toFixed(2)} hard=${mean(h, side).toFixed(2)}`
      + ` y easy=${mean(e, up).toFixed(2)} normal=${mean(m, up).toFixed(2)} hard=${mean(h, up).toFixed(2)}`);
    expect(mean(e, side)).toBeLessThan(mean(m, side));
    expect(mean(h, side)).toBeGreaterThan(mean(m, side));
    expect(mean(e, up)).toBeLessThan(mean(m, up));
    expect(mean(h, up)).toBeGreaterThan(mean(m, up));
  });

  it('every height step lies in its difficulty\'s range, and every gate inside the ship\'s reach', () => {
    const range = [[0.5, 2.5], [1, 5], [5, 10]] as const;
    for (const d of [Difficulty.EASY, Difficulty.HARD]) {
      const spec = LANE_SPEC[d]!;
      for (const base of [0, 2 ** 40 + 1, -31]) {
        for (let n = base; n < base + 5000; n++) {
          const step = Math.abs(laneHeight(SEED, n + 1, spec) - laneHeight(SEED, n, spec));
          expect(step).toBeGreaterThanOrEqual(range[d]![0]);
          expect(step).toBeLessThanOrEqual(range[d]![1]);
          const x = laneNode(SEED, n, spec);
          expect(Math.abs(x)).toBeLessThanOrEqual(spec.amp);
          // The ship's centre reaches 40 sideways and yMax up: a gate of radius 8 is threadable at its nearest point.
          expect(Math.abs(x) - 8).toBeLessThan(PLAY_HALF_X);
          expect(laneHeight(SEED, n, spec) - 8).toBeLessThan(DIFFICULTY_SPEC[d]!.yMax);
          expect(laneHeight(SEED, n, spec) + 8).toBeGreaterThan(PLAY_Y_MIN);
        }
      }
    }
  });
});

describe('T15 item rows', () => {
  it('NORMAL by option is byte-identical to the default world', () => {
    const a = newItemRow();
    const b = newItemRow();
    const byDefault = createWorld({ seed: SEED, periodChunks: 0 });
    const byOption = createWorld({ seed: SEED, periodChunks: 0, difficulty: Difficulty.NORMAL });
    for (let c = -50; c < 3000; c++) {
      byDefault.fillItems(c, a);
      byOption.fillItems(c, b);
      expect(b.count).toBe(a.count);
      expect(b.data).toEqual(a.data);
    }
  });

  it('createWorld refuses a difficulty that is not 0, 1 or 2', () => {
    expect(() => createWorld({ seed: 1, periodChunks: 0, difficulty: 3 as Difficulty })).toThrow(RangeError);
  });

  it('the schema holds for EASY and HARD', () => {
    const row = newItemRow();
    const problems = new Set<string>();
    for (const d of [Difficulty.EASY, Difficulty.HARD]) {
      for (const zone of [0, 12, 40]) {
        for (let c = zone * 100; c < zone * 100 + 3000; c++) {
          fill[d]!(c, row);
          for (const p of schemaProblems(d, row)) problems.add(`${d}: ${p}`);
        }
      }
    }
    expect([...problems]).toEqual([]);
  }, LONG);

  it('solvable road on EASY and HARD: the straight path threads every gate and touches nothing', () => {
    const row = newItemRow();
    for (const d of [Difficulty.EASY, Difficulty.HARD]) {
      const hits: string[] = [];
      let records = 0;
      for (const zone of [0, 6, 12, 40]) {
        for (let c = zone * 100; c < zone * 100 + 3000; c++) {
          fill[d]!(c, row);
          records += row.count;
          hits.push(...pathHits(LANE_SPEC[d]!, row, c));
        }
      }
      expect(records, `difficulty ${d}`).toBeGreaterThan(20_000);
      expect(hits.slice(0, 20), `difficulty ${d}`).toEqual([]);
    }
  }, LONG);

  it('negative control: HARD\'s rows fail on NORMAL\'s path, and with NORMAL\'s fence limit', () => {
    const row = newItemRow();
    let missedGates = 0;
    let missedFences = 0;
    for (let c = 1200; c < 4200; c++) {
      fill[Difficulty.HARD]!(c, row);
      for (const h of pathHits(LANE_SPEC[Difficulty.NORMAL]!, row, c)) if (h.startsWith('gate')) missedGates++;
      for (let i = 0; i < row.count; i++) {
        const o = i * ITEM_STRIDE;
        if (row.data[o + ItemField.KIND] === ItemKind.FENCE) {
          row.data[o + ItemField.A] = Math.max(Math.min(row.data[o + ItemField.A]!, 28), -28);
        }
      }
      for (const h of pathHits(LANE_SPEC[Difficulty.HARD]!, row, c)) if (h.startsWith('fence')) missedFences++;
    }
    console.log(`NEGATIVE hard rows: gates missed on normal path=${missedGates}, fences missed at normal limit=${missedFences}`);
    expect(missedGates).toBeGreaterThan(20);   // 47 at first run: a radius-8 gate forgives much of the wider swing
    expect(missedFences).toBeGreaterThan(0);
  }, LONG);

  it('EASY holds 45 to 55% of NORMAL\'s hazards; HARD holds NORMAL\'s within 5%', () => {
    for (const zone of [12, 36]) {
      const [e, m, h] = [hazardsIn(0, zone), hazardsIn(1, zone), hazardsIn(2, zone)];
      console.log(`HAZARDS block from zone ${zone}: easy=${e} normal=${m} hard=${h}`);
      expect(e / m).toBeGreaterThanOrEqual(0.45);
      expect(e / m).toBeLessThanOrEqual(0.55);
      expect(Math.abs(h - m) / m).toBeLessThanOrEqual(0.05);
    }
  }, LONG);

  it('gates and shards are where NORMAL has them, in number', () => {
    const row = newItemRow();
    for (const d of [Difficulty.EASY, Difficulty.HARD]) {
      for (let c = 0; c < 1500; c++) {
        fill[d]!(c, row);
        let gates = 0;
        let shards = 0;
        for (let i = 0; i < row.count; i++) {
          const k = row.data[i * ITEM_STRIDE + ItemField.KIND];
          if (k === ItemKind.GATE) gates++;
          if (k === ItemKind.SHARD) shards++;
        }
        expect(gates, `chunk ${c}`).toBe(c % 3 === 0 || c % 100 === 0 ? 1 : 0);
        fill[Difficulty.NORMAL]!(c, row);
        let normalShards = 0;
        for (let i = 0; i < row.count; i++) if (row.data[i * ITEM_STRIDE + ItemField.KIND] === ItemKind.SHARD) normalShards++;
        expect(shards, `chunk ${c}`).toBe(normalShards);
      }
    }
  });
});

describe('T15 item golden', () => {
  it('a digest of 200 rows per difficulty, per engine', () => {
    const row = newItemRow();
    const got: number[] = [];
    for (const d of [Difficulty.EASY, Difficulty.HARD]) {
      let near = 0x811c9dc5;
      for (let i = 0; i < 200; i++) {
        fill[d]!(i * 7 + 3, row);
        near = fnv1a(itemBytes(row), near);
      }
      got.push(near);
    }
    console.log(`GOLDEN T15 items easy=${got[0]} hard=${got[1]}`);
    expect(got).toEqual(T15_GOLDEN);
  });
});

/** Recorded at first green, 2026-12-02. They may change only by a Decision log entry in plans/T01-world.md saying why. */
const T15_GOLDEN = [74352070, 3375661718];

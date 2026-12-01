// Amendment SH (A41 to A46): the shard burst's pool, in Node. Pure state and arithmetic: spawn, age, expiry, the wrap past
// eight live bursts, a tick that goes backwards, the depth in the three cameras, reduced motion's constants, determinism, and
// the static instance buffer. Each row was shown failing against a mutant of burst.ts before it passed (plan section 9, SH).
import { describe, expect, it } from 'vitest';
import { CAMERA_NEAR, SHIP_FORWARD } from '../../../src/contracts/index';
import {
  BURST_AHEAD, BURST_CHIPS, BURST_DEAD, BURST_FIRST_DEPTH, BURST_INST_STRIDE, BURST_INSTANCES, BURST_LAG, BURST_LIFE_TICKS,
  BURST_PER_SLOT, BURST_REDUCED_SCALE, BURST_SLOT_STRIDE, BURST_SLOTS,
  buildBurstInstances, burstSeed, clearBursts, createBurstPool, spawnBurst, syncBursts, writeBursts, type BurstPool,
} from '../../../src/render/props/burst';
import { BURST_LOOK, burstConstants, createBurstUniforms } from '../../../src/render/props/material';
import { SHIP_HALF_LENGTH } from '../../../src/render/props/ship';
import fragSource from '../../../src/render/props/glsl/burst.frag.glsl?raw';
import vertSource from '../../../src/render/props/glsl/burst.vert.glsl?raw';

const CHASE = { depth: SHIP_FORWARD };
const COCKPIT = { depth: 0 };
const NOSE = { depth: -SHIP_HALF_LENGTH };

function out(): Float32Array {
  return new Float32Array(BURST_SLOTS * BURST_SLOT_STRIDE);
}

/** One frame as the layer runs it: sync, the frame's spawns, then the write. Returns the live count. */
function frame(
  pool: BurstPool, tick: number, alpha: number, o: Float32Array,
  spawns: readonly (readonly [number, number, number, number])[] = [], plane: { depth: number } = CHASE,
): number {
  syncBursts(pool, tick);
  for (const [x, y, chunk, index] of spawns) spawnBurst(pool, tick, x, y, chunk, index);
  return writeBursts(pool, { tick, alpha }, plane, o);
}

const age = (o: Float32Array, slot: number): number => o[slot * BURST_SLOT_STRIDE + 3]!;
const depth = (o: Float32Array, slot: number): number => o[slot * BURST_SLOT_STRIDE + 2]!;

describe('A41 spawn, age and expiry', () => {
  it('a fresh pool is dead in every slot', () => {
    const pool = createBurstPool();
    const o = out();
    expect(frame(pool, 100, 0.5, o)).toBe(0);
    for (let i = 0; i < BURST_SLOTS; i++) expect(age(o, i)).toBe(BURST_DEAD);
  });

  it('a spawn is one live slot at the shard\'s x and y, with age alpha / LIFE on its own frame', () => {
    const pool = createBurstPool();
    const o = out();
    expect(frame(pool, 100, 0.25, o, [[-6, 8, 1000, 3]])).toBe(1);
    expect(o[0]).toBe(-6);
    expect(o[1]).toBe(8);
    expect(age(o, 0)).toBeCloseTo(0.25 / BURST_LIFE_TICKS, 6);
    for (let i = 1; i < BURST_SLOTS; i++) expect(age(o, i)).toBe(BURST_DEAD);
  });

  it('age is (tick + alpha - start) / LIFE, and the life is under half a second at 120 ticks a second', () => {
    expect(BURST_LIFE_TICKS / 120).toBeLessThan(0.5);
    expect(BURST_LIFE_TICKS / 120).toBeGreaterThan(0.3);
    const pool = createBurstPool();
    const o = out();
    frame(pool, 100, 0, o, [[0, 6, 5, 0]]);
    for (const [tick, alpha] of [[100, 0.5], [101, 0], [113, 0.75], [126, 0], [151, 0.99]] as const) {
      expect(frame(pool, tick, alpha, o)).toBe(1);
      expect(age(o, 0)).toBeCloseTo((tick + alpha - 100) / BURST_LIFE_TICKS, 5);
      expect(age(o, 0)).toBeLessThan(1);
    }
  });

  it('at age 1 the slot is dead, stays dead, and the pool reports none live', () => {
    const pool = createBurstPool();
    const o = out();
    frame(pool, 100, 0, o, [[0, 6, 5, 0]]);
    expect(frame(pool, 100 + BURST_LIFE_TICKS - 1, 0.9, o)).toBe(1);
    expect(frame(pool, 100 + BURST_LIFE_TICKS, 0, o)).toBe(0);
    expect(age(o, 0)).toBe(BURST_DEAD);
    expect(pool.live).toBe(0);
    // The same tick drawn again, as a scripted frame may: still dead, not reborn.
    expect(frame(pool, 100 + BURST_LIFE_TICKS, 0, o)).toBe(0);
    expect(frame(pool, 100 + BURST_LIFE_TICKS + 500, 0, o)).toBe(0);
  });
});

describe('A42 more bursts than slots', () => {
  it('nine spawns leave eight live, and the ninth took the first one\'s slot', () => {
    const pool = createBurstPool();
    const o = out();
    const spawns: [number, number, number, number][] = [];
    for (let i = 0; i < BURST_SLOTS + 1; i++) spawns.push([i + 1, 10 + i, 7, i]);
    expect(frame(pool, 40, 0, o, spawns)).toBe(BURST_SLOTS);
    // Slot 0 holds the ninth (x 9), and slots 1 to 7 the second to the eighth.
    expect(o[0]).toBe(BURST_SLOTS + 1);
    for (let i = 1; i < BURST_SLOTS; i++) expect(o[i * BURST_SLOT_STRIDE]).toBe(i + 1);
  });

  it('with every slot live the next spawn replaces the oldest', () => {
    const pool = createBurstPool();
    const o = out();
    for (let i = 0; i < BURST_SLOTS; i++) frame(pool, 40 + i, 0, o, [[i, 6, 7, i]]);
    frame(pool, 40 + BURST_SLOTS, 0, o, [[99, 6, 7, 9]]);
    let youngest = 1;
    let at = -1;
    for (let i = 0; i < BURST_SLOTS; i++) if (age(o, i) < youngest) { youngest = age(o, i); at = i; }
    // The youngest slot is the one just written, and it is slot 0, where the oldest was.
    expect(o[at * BURST_SLOT_STRIDE]).toBe(99);
    expect(at).toBe(0);
  });
});

describe('A43 a tick that goes backwards, and clear', () => {
  it('a lower tick than the last one seen clears every slot before anything is drawn', () => {
    const pool = createBurstPool();
    const o = out();
    frame(pool, 500, 0, o, [[1, 6, 7, 0], [2, 6, 7, 1], [3, 6, 7, 2]]);
    expect(frame(pool, 510, 0, o)).toBe(3);
    // Ten ticks back is still inside all three lives: without the guard they would draw at a wrong age.
    expect(frame(pool, 505, 0, o)).toBe(0);
    for (let i = 0; i < BURST_SLOTS; i++) expect(age(o, i)).toBe(BURST_DEAD);
    // And the pool works again from there.
    expect(frame(pool, 506, 0, o, [[4, 6, 7, 3]])).toBe(1);
    expect(o[0]).toBe(4);
  });

  it('a burst spawned on the frame of the rewind itself survives', () => {
    const pool = createBurstPool();
    const o = out();
    frame(pool, 500, 0, o, [[1, 6, 7, 0]]);
    expect(frame(pool, 20, 0, o, [[2, 6, 7, 1]])).toBe(1);
    expect(o[0]).toBe(2);
  });

  it('clearBursts kills every slot and starts again at slot 0', () => {
    const pool = createBurstPool();
    const o = out();
    frame(pool, 500, 0, o, [[1, 6, 7, 0], [2, 6, 7, 1]]);
    clearBursts(pool);
    expect(pool.live).toBe(0);
    expect(frame(pool, 500, 0.5, o)).toBe(0);
    expect(frame(pool, 501, 0, o, [[5, 6, 7, 2]])).toBe(1);
    expect(o[0]).toBe(5);
  });
});

describe('A44 where the burst is, in the three cameras, and reduced motion', () => {
  it('in chase it starts just ahead of the ship plane and falls back BURST_LAG over its life, never reaching the eye', () => {
    const pool = createBurstPool();
    const o = out();
    frame(pool, 0, 0, o, [[0, 6, 7, 0]], CHASE);
    expect(depth(o, 0)).toBeCloseTo(SHIP_FORWARD + BURST_AHEAD, 5);
    let last = depth(o, 0);
    for (let t = 1; t < BURST_LIFE_TICKS; t++) {
      frame(pool, t, 0, o, [], CHASE);
      expect(depth(o, 0)).toBeLessThan(last);
      last = depth(o, 0);
    }
    expect(last).toBeGreaterThan(SHIP_FORWARD + BURST_AHEAD - BURST_LAG);
    expect(last).toBeLessThan(SHIP_FORWARD + BURST_AHEAD - 0.9 * BURST_LAG);
    expect(last).toBeGreaterThan(CAMERA_NEAR + 1);
  });

  for (const [name, plane] of [['cockpit', COCKPIT], ['nose', NOSE]] as const) {
    it(`in the ${name} view it starts BURST_FIRST_DEPTH ahead of the eye and stays ahead of the near plane`, () => {
      const pool = createBurstPool();
      const o = out();
      frame(pool, 0, 0, o, [[0, 6, 7, 0]], plane);
      expect(depth(o, 0)).toBeCloseTo(BURST_FIRST_DEPTH, 5);
      for (let t = 1; t < BURST_LIFE_TICKS; t++) {
        frame(pool, t, 0.5, o, [], plane);
        expect(depth(o, 0)).toBeGreaterThanOrEqual(CAMERA_NEAR + 1);
        expect(depth(o, 0)).toBeLessThan(BURST_FIRST_DEPTH);
      }
    });
  }

  it('the depth follows the ship plane as the camera moves between views', () => {
    const pool = createBurstPool();
    const o = out();
    frame(pool, 0, 0, o, [[0, 6, 7, 0]], CHASE);
    frame(pool, 10, 0, o, [], { depth: 10 });
    const at10 = depth(o, 0);
    frame(pool, 10, 0, o, [], { depth: 12 });
    expect(depth(o, 0) - at10).toBeCloseTo(2, 5);
  });

  it('reduced motion is a smaller burst with no tumble, by the layer\'s two style floats and the vertex program', () => {
    expect(BURST_REDUCED_SCALE).toBeCloseTo(0.4, 6);
    const u = createBurstUniforms(new Float32Array(BURST_SLOTS));
    expect(Array.from(u.uBurstStyle.value)).toEqual([1, 1]);
    // The radius, the spread along the view and the drop all take the scale; the turn and the tumble take the spin flag.
    expect(vertSource).toContain('float scale = uBurstStyle.x, spin = uBurstStyle.y;');
    expect(vertSource).toContain('float reach = BURST_RADIUS * mix(.35, 1., s1) * scale;');
    expect(vertSource).toContain('BURST_DEEP * e * scale');
    expect(vertSource).toContain('off.y -= BURST_DROP * age * age * scale;');
    expect(vertSource).toContain('spin * TAU * age');
    expect(vertSource).toContain('float glint = mix(1., face * face, spin);');
  });
});

describe('A45 determinism and purity', () => {
  it('the same frames give the same floats twice over', () => {
    const run = (): number[] => {
      const pool = createBurstPool();
      const o = out();
      const all: number[] = [];
      for (let t = 0; t < 90; t++) {
        const spawns: [number, number, number, number][] = t % 7 === 0 ? [[(t % 5) - 2, 6 + (t % 3), 1000 + t, t % 12]] : [];
        frame(pool, t, (t * 0.37) % 1, o, spawns);
        all.push(...o, ...pool.seed);
      }
      return all;
    };
    expect(run()).toEqual(run());
  });

  it('the seed is in [0, 1), finite far out, and differs by chunk, by index and by slot', () => {
    for (const chunk of [0, 1, 4095, 4096, 976562500, 2 ** 47, 2 ** 47 + 5]) {
      for (let index = 0; index < 12; index++) {
        for (let slot = 0; slot < BURST_SLOTS; slot++) {
          const s = burstSeed(chunk, index, slot);
          expect(Number.isFinite(s)).toBe(true);
          expect(s).toBeGreaterThanOrEqual(0);
          expect(s).toBeLessThan(1);
        }
      }
    }
    expect(burstSeed(5, 0, 0)).not.toBe(burstSeed(6, 0, 0));
    expect(burstSeed(5, 0, 0)).not.toBe(burstSeed(5, 1, 0));
    expect(burstSeed(5, 0, 0)).not.toBe(burstSeed(5, 0, 1));
    expect(burstSeed(5, 3, 2)).toBe(burstSeed(5, 3, 2));
  });

  it('the pool stores the seed as a float32 still under 1, in the array the program reads', () => {
    const pool = createBurstPool();
    const u = createBurstUniforms(pool.seed);
    expect(u.uBurstSeed.value).toBe(pool.seed);
    for (let i = 0; i < 400; i++) {
      spawnBurst(pool, i, 0, 6, i * 37, i % 12);
      for (let s = 0; s < BURST_SLOTS; s++) expect(pool.seed[s]!).toBeLessThan(1);
    }
  });

  it('a new block of uniforms starts with every slot dead', () => {
    const u = createBurstUniforms(new Float32Array(BURST_SLOTS));
    expect(u.uBurst.value.length).toBe(BURST_SLOTS * BURST_SLOT_STRIDE);
    for (let i = 0; i < BURST_SLOTS; i++) expect(age(u.uBurst.value, i)).toBe(BURST_DEAD);
  });
});

describe('A46 the static instance buffer and the programs\' constants', () => {
  it('holds BURST_SLOTS times BURST_PER_SLOT instances: per slot the chips 0 to 11, then one ring', () => {
    const a = buildBurstInstances();
    expect(a.length).toBe(BURST_INSTANCES * BURST_INST_STRIDE);
    expect(BURST_INSTANCES).toBe(BURST_SLOTS * BURST_PER_SLOT);
    expect(BURST_CHIPS).toBeGreaterThanOrEqual(12);
    expect(BURST_CHIPS).toBeLessThanOrEqual(14);
    const rings = new Array<number>(BURST_SLOTS).fill(0);
    for (let n = 0; n < BURST_INSTANCES; n++) {
      const o = n * BURST_INST_STRIDE;
      const slot = a[o]!;
      const k = a[o + 1]!;
      expect(slot).toBe(Math.floor(n / BURST_PER_SLOT));
      expect(k).toBe(n % BURST_PER_SLOT);
      if (k === BURST_CHIPS) rings[slot]!++;
      for (const s of [a[o + 2]!, a[o + 3]!]) {
        expect(s).toBeGreaterThanOrEqual(0);
        expect(s).toBeLessThan(1);
      }
    }
    expect(rings).toEqual(new Array<number>(BURST_SLOTS).fill(1));
  });

  it('no two chips of a slot share both seeds', () => {
    const a = buildBurstInstances();
    for (let s = 0; s < BURST_SLOTS; s++) {
      const seen = new Set<string>();
      for (let k = 0; k < BURST_CHIPS; k++) {
        const o = (s * BURST_PER_SLOT + k) * BURST_INST_STRIDE;
        seen.add(`${a[o + 2]!.toFixed(4)},${a[o + 3]!.toFixed(4)}`);
      }
      expect(seen.size).toBe(BURST_CHIPS);
    }
  });

  it('the constants the programs are built with name the pool\'s sizes and every look value', () => {
    const c = burstConstants();
    expect(c).toContain(`#define BURST_SLOTS ${BURST_SLOTS}\n`);
    expect(c).toContain(`#define BURST_CHIPS ${BURST_CHIPS.toFixed(5)}\n`);
    for (const key of Object.keys(BURST_LOOK)) expect(c).toContain(`#define BURST_${key} `);
    expect(c.endsWith('\n')).toBe(true);
    expect(c).not.toContain('\\n');
  });

  it('the programs keep the rules: age alone moves them, light goes through emit, and no banned name or early fragment exit', () => {
    for (const src of [vertSource, fragSource]) {
      expect(src).not.toMatch(/\buTime\b/);
      expect(src).not.toMatch(/\bmodelMatrix\b/);
      expect(src).not.toMatch(/cameraPosition/);
      expect(src).not.toMatch(/phaseAt/);
    }
    expect(vertSource).toContain('uniform vec4 uBurst[BURST_SLOTS];');
    expect(vertSource).toContain('p = bendV(p);');
    expect(vertSource).toContain('gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.);');
    expect(fragSource).toContain('gl_FragColor = vec4(emit(tint, L), 1.);');
    expect(fragSource).toContain('uPal[6]');
    expect(fragSource).not.toMatch(/\bdiscard\b/);
    expect(fragSource).not.toMatch(/\breturn\b/);
    // Everything is out by the end of the life: a chip's light and its size reach nothing at age 1, and the ring and the core sooner.
    expect(fragSource).toContain('* mix(.25, 1., smoothstep(0., .14, age)) * (1. - smoothstep(.35, 1., age));');
    expect(vertSource).toContain('(1. - smoothstep(.5, 1., age))');
    expect(fragSource).toContain('* (1. - smoothstep(.08, .55, age));');
    expect(fragSource).toContain('* (1. - smoothstep(0., .26, age));');
  });
});

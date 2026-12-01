// Amendment SH: the burst a taken shard leaves. Pure, no three. A fixed pool of BURST_SLOTS bursts, each BURST_CHIPS chips and
// one ring, drawn by one instanced mesh whose instance buffer is built once here and never written again. What changes per
// burst is a few floats per slot, which the layer hands to the program as uniforms: where the shard was (x and y, which are
// small), how far ahead of the camera plane the burst is now, its age and its seed. Nothing here is an absolute distance:
// the burst rides with the ship plane and falls back from it, because a point fixed in the world passes the camera in about a
// tenth of a second at speed. Age is a function of the tick alone, so a scripted frame reproduces any moment of it.
import { CAMERA_NEAR } from '../../contracts/index';

export const BURST_SLOTS = 8;
export const BURST_CHIPS = 12;
/** The chips, then the ring, whose chip index is BURST_CHIPS. */
export const BURST_PER_SLOT = BURST_CHIPS + 1;
export const BURST_INSTANCES = BURST_SLOTS * BURST_PER_SLOT;
/** Floats per instance: slot, chip index, two seeds in [0, 1). */
export const BURST_INST_STRIDE = 4;
/** Floats per slot in the uniform block: x, y, depth ahead of the camera plane, age in [0, 1) or BURST_DEAD. */
export const BURST_SLOT_STRIDE = 4;
export const BURST_DEAD = -1;
/** 120 ticks per second: .43 s. */
export const BURST_LIFE_TICKS = 52;
/** A burst starts this far ahead of the ship plane, in u, so the hull does not cover its first frames. */
export const BURST_AHEAD = 0.6;
/** In first person the ship plane is the camera plane or behind it, so a burst starts at least this far ahead of the eye. */
export const BURST_FIRST_DEPTH = 7;
/** How far a burst falls back toward the camera over its life, in u. */
export const BURST_LAG = 4.5;
/** Reduced motion: the radius is this share of the full one, and nothing tumbles. */
export const BURST_REDUCED_SCALE = 0.4;

export interface BurstPool {
  /** The tick a slot was spawned at, or NaN while it is dead. */
  readonly start: Float64Array;
  readonly x: Float32Array;
  readonly y: Float32Array;
  /** Per slot, in [0, 1). The layer hands this very array to the program. */
  readonly seed: Float32Array;
  /** The slot the next spawn takes. Round robin, so with every slot live it is the oldest. */
  next: number;
  /** The last tick seen, or -Infinity before the first. */
  lastTick: number;
  /** Slots live at the last write. */
  live: number;
}

export function createBurstPool(): BurstPool {
  return {
    start: new Float64Array(BURST_SLOTS).fill(NaN),
    x: new Float32Array(BURST_SLOTS),
    y: new Float32Array(BURST_SLOTS),
    seed: new Float32Array(BURST_SLOTS),
    next: 0,
    lastTick: -Infinity,
    live: 0,
  };
}

/** The static instance buffer: per slot BURST_CHIPS chips and a ring, each with its slot, its index and two fixed seeds. */
export function buildBurstInstances(): Float32Array {
  const out = new Float32Array(BURST_INSTANCES * BURST_INST_STRIDE);
  for (let s = 0; s < BURST_SLOTS; s++) {
    for (let k = 0; k < BURST_PER_SLOT; k++) {
      const n = s * BURST_PER_SLOT + k;
      const o = n * BURST_INST_STRIDE;
      // The plastic sequence: two well spread values per instance, with no generator and no state.
      const a = 0.5 + (n + 1) * 0.7548776662466927;
      const b = 0.5 + (n + 1) * 0.5698402909980532;
      out[o] = s;
      out[o + 1] = k;
      out[o + 2] = a - Math.floor(a);
      out[o + 3] = b - Math.floor(b);
      // A float32 just under 1 can round up to it.
      if (out[o + 2]! >= 1) out[o + 2] = 0;
      if (out[o + 3]! >= 1) out[o + 3] = 0;
    }
  }
  return out;
}

/** In [0, 1), from the shard's row, its index in the row and the slot. The row is reduced by %, never by a bit operation. */
export function burstSeed(chunk: number, index: number, slot: number): number {
  const c = ((chunk % 4096) + 4096) % 4096;
  const s = c * 0.6180339887498949 + index * 0.3819660112501051 + slot * 0.2360679774997897 + 0.137;
  return s - Math.floor(s);
}

/** Every slot dead. For a rebuild, a camera jump and a tick that went backwards. */
export function clearBursts(pool: BurstPool): void {
  pool.start.fill(NaN);
  pool.next = 0;
  pool.live = 0;
}

/** Once per frame, before any spawn: a tick lower than the last one seen is a rewind, and no burst survives it. */
export function syncBursts(pool: BurstPool, tick: number): void {
  if (tick < pool.lastTick) clearBursts(pool);
  pool.lastTick = tick;
}

/** A shard at (x, y) was taken on this tick. Takes the next slot, which is the oldest once all are live. */
export function spawnBurst(pool: BurstPool, tick: number, x: number, y: number, chunk: number, index: number): void {
  const i = pool.next;
  pool.next = i + 1 < BURST_SLOTS ? i + 1 : 0;
  pool.start[i] = tick;
  pool.x[i] = x;
  pool.y[i] = y;
  pool.seed[i] = burstSeed(chunk, index, i);
  if (pool.seed[i]! >= 1) pool.seed[i] = 0;
}

/**
 * Writes every slot's four floats and returns how many are live. v and plane are read by field, so no double crosses the
 * call. A slot at age 1 or more dies here. depth is where the burst is ahead of the camera plane now: BURST_AHEAD past the
 * ship plane, or BURST_FIRST_DEPTH ahead of the eye where that is nearer, less the fall back, which grows with age.
 */
export function writeBursts(
  pool: BurstPool, v: { readonly tick: number; readonly alpha: number }, plane: { readonly depth: number }, out: Float32Array,
): number {
  const now = v.tick + v.alpha;
  const ahead = plane.depth + BURST_AHEAD;
  const base = ahead > BURST_FIRST_DEPTH ? ahead : BURST_FIRST_DEPTH;
  let live = 0;
  for (let i = 0; i < BURST_SLOTS; i++) {
    const o = i * BURST_SLOT_STRIDE;
    const start = pool.start[i]!;
    let age = BURST_DEAD;
    // NaN fails every comparison, so a dead slot stays dead.
    if (start <= now) {
      const a = (now - start) / BURST_LIFE_TICKS;
      if (a < 1) {
        age = a;
        live++;
      } else {
        pool.start[i] = NaN;
      }
    } else if (start > now) {
      pool.start[i] = NaN;
    }
    const fall = age > 0 ? BURST_LAG * age * (0.35 + 0.65 * age) : 0;
    const depth = base - fall;
    out[o] = pool.x[i]!;
    out[o + 1] = pool.y[i]!;
    // Never inside the near plane, whatever a later tuning does to the numbers above.
    out[o + 2] = depth > CAMERA_NEAR + 1 ? depth : CAMERA_NEAR + 1;
    out[o + 3] = age;
  }
  pool.live = live;
  return live;
}

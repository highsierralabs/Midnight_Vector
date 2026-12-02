// src/world/index.ts -- the world's only factory. Every other module sees it through WorldSource.
import { Difficulty, type WorldOptions, type WorldSource } from '../contracts/index';
import { KEEPOUT_K, PLACE, QUOTA, SAG } from './biomes';
import { createHeight } from './height';
import { createItems } from './items';
import { createNoise } from './noise';
import { createScatter } from './scatter';
import { createZones } from './zones';

/**
 * Throws RangeError on a non-integer seed, or on a periodChunks that is negative, non-integer or not a multiple of 8 (section 4.4 needs period * 64 / 512 integral).
 * T15: difficulty changes only fillItems; height, props, zones and bend are the same in every difficulty. Omitted, it is NORMAL.
 */
export function createWorld(o: WorldOptions): WorldSource {
  const { seed, periodChunks } = o;
  const difficulty = o.difficulty ?? Difficulty.NORMAL;
  if (difficulty !== Difficulty.EASY && difficulty !== Difficulty.NORMAL && difficulty !== Difficulty.HARD) {
    throw new RangeError(`createWorld: difficulty must be 0, 1 or 2, got ${String(difficulty)}`);
  }
  if (!Number.isInteger(seed)) throw new RangeError(`createWorld: seed must be an integer, got ${seed}`);
  if (!Number.isInteger(periodChunks) || periodChunks < 0 || periodChunks % 8 !== 0) {
    throw new RangeError(`createWorld: periodChunks must be a non-negative multiple of 8, got ${periodChunks}`);
  }
  const noise = createNoise(seed, periodChunks);
  const zones = createZones(seed, periodChunks);
  const height = createHeight(noise, zones, periodChunks);
  const fillProps = createScatter(seed, periodChunks, { quota: QUOTA, place: PLACE, sag: SAG, keepoutK: KEEPOUT_K }, height, zones);
  const fillItems = createItems(seed, periodChunks, zones, difficulty);
  return {
    seed,
    height: height.at,
    fillProps,
    fillItems,
    zoneAt: zones.zoneAt,
    bendAt: zones.bendAt,
  };
}

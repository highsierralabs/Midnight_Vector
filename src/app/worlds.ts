// T15. One WorldSource for the whole app, whose item rows follow the difficulty in force. Each difficulty is its own pure
// world, (seed, period, difficulty), built on first use. Only fillItems differs between them, so height, props, zones and
// bend stay the base world's own functions: the terrain's per-sample path gains no indirection, and the props layer, the
// sim and the terrain all hold the same object they held before T15.
import { Difficulty, type ItemRow, type WorldSource } from '../contracts/index';
import { createWorld } from '../world/index';

export interface DifficultyWorld {
  /** The object every consumer holds. Its fillItems reads the current difficulty's rows. */
  readonly world: WorldSource;
  readonly difficulty: Difficulty;
  /**
   * Points fillItems at d. Rows already filled are stale from here: the caller rebuilds the sim's (Sim.setDifficulty)
   * and every layer's (the loop's rebuildPending) before the next draw.
   */
  set(d: Difficulty): void;
}

export function createDifficultyWorld(seed: number, periodChunks: number): DifficultyWorld {
  const base = createWorld({ seed, periodChunks });
  const fills: ((chunk: number, out: ItemRow) => void)[] = [base.fillItems, base.fillItems, base.fillItems];
  const built = [false, true, false];
  let current: Difficulty = Difficulty.NORMAL;
  let fill = base.fillItems;
  const world: WorldSource = {
    seed: base.seed,
    height: base.height,
    fillProps: base.fillProps,
    fillItems(chunk: number, out: ItemRow): void {
      fill(chunk, out);
    },
    zoneAt: base.zoneAt,
    bendAt: base.bendAt,
  };
  return {
    world,
    get difficulty() { return current; },
    set(d: Difficulty): void {
      if (!built[d]) {
        fills[d] = createWorld({ seed, periodChunks, difficulty: d }).fillItems;
        built[d] = true;
      }
      current = d;
      fill = fills[d]!;
    },
  };
}

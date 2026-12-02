// The URL switches, read here and nowhere else (plan section 4). Pure: the caller passes the search string and a warn.
import { DEFAULT_SEED, DIFFICULTY_NAMES, Difficulty, type Tier } from '../contracts/index';

export interface AppParams {
  readonly seed: number;
  /** ?harness: loads src/harness and the test hook after boot. */
  readonly harness: boolean;
  /** WorldOptions.periodChunks. 1024 under ?harness unless ?period overrides it, 0 (aperiodic) otherwise. */
  readonly period: number;
  /** ?tier=0..4: CreateGovernor.forced, and no boot timing. null when absent or bad. */
  readonly tier: Tier | null;
  /** T14. ?crt=0|1 forces the CRT screen over the player's choice. Under ?harness with no ?crt, false. null: the player's choice. */
  readonly crt: boolean | null;
  /** T05 amendment SH. ?shatter=0|1: a taken shard leaves a burst. True, except under ?harness with no ?shatter, where it is false. */
  readonly shatter: boolean;
  /**
   * T15. ?difficulty=easy|normal|hard forces the difficulty over the player's choice. null: the player's choice, which is
   * NORMAL on a fresh store, so a harness run in a fresh browser context measures NORMAL without a force (unlike ?crt,
   * whose fresh default is on), and the title's DIFFICULTY row stays testable end to end.
   */
  readonly difficulty: Difficulty | null;
}

export const HARNESS_PERIOD = 1024;
const INT = /^-?\d+$/;
const NON_NEGATIVE_INT = /^\d+$/;
const TIER = /^[0-4]$/;
const CRT = /^[01]$/;
const SHATTER = /^[01]$/;

/** A bad value warns once and falls back, so createWorld's RangeError cannot fire from a URL. */
export function parseParams(search: string, warn: (msg: string) => void = (m) => { console.warn(m); }): AppParams {
  const q = new URLSearchParams(search);
  const harness = q.has('harness');

  let seed: number = DEFAULT_SEED;
  const rawSeed = q.get('seed');
  if (rawSeed !== null) {
    const n = Number(rawSeed);
    if (INT.test(rawSeed) && Number.isSafeInteger(n)) seed = n;
    else warn(`MV: ?seed=${rawSeed} is not a safe integer; using ${DEFAULT_SEED}`);
  }

  let period = harness ? HARNESS_PERIOD : 0;
  const rawPeriod = q.get('period');
  if (rawPeriod !== null) {
    if (!harness) {
      warn('MV: ?period is honoured only with ?harness; ignored');
    } else {
      const n = Number(rawPeriod);
      if (NON_NEGATIVE_INT.test(rawPeriod) && Number.isSafeInteger(n) && n % 8 === 0) period = n;
      else warn(`MV: ?period=${rawPeriod} must be a non-negative multiple of 8; using ${HARNESS_PERIOD}`);
    }
  }

  let tier: Tier | null = null;
  const rawTier = q.get('tier');
  if (rawTier !== null) {
    if (TIER.test(rawTier)) tier = Number(rawTier) as Tier;
    else warn(`MV: ?tier=${rawTier} must be 0 to 4; ignored`);
  }

  // T14: the harness's gates and references were drawn for the plain frame, so it starts with the CRT off.
  let crt: boolean | null = harness ? false : null;
  const rawCrt = q.get('crt');
  if (rawCrt !== null) {
    if (CRT.test(rawCrt)) crt = rawCrt === '1';
    else warn(`MV: ?crt=${rawCrt} must be 0 or 1; ignored`);
  }

  // T05 amendment SH: for the same reason the harness starts with no shard burst, which no gate or reference was drawn with.
  let shatter = !harness;
  const rawShatter = q.get('shatter');
  if (rawShatter !== null) {
    if (SHATTER.test(rawShatter)) shatter = rawShatter === '1';
    else warn(`MV: ?shatter=${rawShatter} must be 0 or 1; ignored`);
  }

  let difficulty: Difficulty | null = null;
  const rawDifficulty = q.get('difficulty');
  if (rawDifficulty !== null) {
    const i = (DIFFICULTY_NAMES as readonly string[]).indexOf(rawDifficulty);
    if (i >= 0) difficulty = i as Difficulty;
    else warn(`MV: ?difficulty=${rawDifficulty} must be easy, normal or hard; ignored`);
  }

  return { seed, harness, period, tier, crt, shatter, difficulty };
}

// A5: every row and bad value of the URL table.
import { describe, expect, it } from 'vitest';
import { DEFAULT_SEED, Difficulty } from '../../../src/contracts/index';
import { parseParams } from '../../../src/app/params';

function parse(search: string): { p: ReturnType<typeof parseParams>; warns: string[] } {
  const warns: string[] = [];
  const p = parseParams(search, (m) => { warns.push(m); });
  return { p, warns };
}

describe('parseParams', () => {
  it('defaults: seed DEFAULT_SEED, aperiodic, no harness, no tier, no warning', () => {
    const { p, warns } = parse('');
    expect(p).toEqual({ seed: DEFAULT_SEED, harness: false, period: 0, tier: null, crt: null, shatter: true, difficulty: null });
    expect(warns).toEqual([]);
  });

  it('?harness gives period 1024; ?harness&period=0 is aperiodic; ?period=n is honoured under harness', () => {
    expect(parse('?harness').p).toEqual({ seed: DEFAULT_SEED, harness: true, period: 1024, tier: null, crt: false, shatter: false, difficulty: null });
    expect(parse('?harness&period=0').p.period).toBe(0);
    expect(parse('?harness&period=2048').p.period).toBe(2048);
    expect(parse('?harness&period=8').p.period).toBe(8);
  });

  it('?period without ?harness is ignored, with one warning', () => {
    const { p, warns } = parse('?period=0');
    expect(p.period).toBe(0);
    expect(p.harness).toBe(false);
    expect(warns.length).toBe(1);
    expect(parse('?period=2048').p.period).toBe(0);
  });

  it('?seed takes any safe integer, negative included', () => {
    expect(parse('?seed=42').p.seed).toBe(42);
    expect(parse('?seed=-7').p.seed).toBe(-7);
    expect(parse('?seed=9007199254740991').p.seed).toBe(9007199254740991);
  });

  for (const bad of ['1e400', '1.5', '', 'abc', '9007199254740993', '0x10', ' 5', '1e3']) {
    it(`?seed=${JSON.stringify(bad)} warns once and uses the default`, () => {
      const { p, warns } = parse(`?seed=${encodeURIComponent(bad)}`);
      expect(p.seed).toBe(DEFAULT_SEED);
      expect(warns.length).toBe(1);
    });
  }

  for (const bad of ['1e400', '1.5', '-8', '7', '', 'x', '12']) {
    it(`?harness&period=${JSON.stringify(bad)} warns once and uses 1024`, () => {
      const { p, warns } = parse(`?harness&period=${encodeURIComponent(bad)}`);
      expect(p.period).toBe(1024);
      expect(warns.length).toBe(1);
    });
  }

  it('?tier=0..4 forces that tier, in any mode', () => {
    for (const t of [0, 1, 2, 3, 4] as const) {
      expect(parse(`?tier=${t}`).p.tier).toBe(t);
      expect(parse(`?harness&tier=${t}`).p.tier).toBe(t);
    }
  });

  for (const bad of ['5', '-1', '1.5', '', 'x', '03', '1e400']) {
    it(`?tier=${JSON.stringify(bad)} warns once and is ignored`, () => {
      const { p, warns } = parse(`?tier=${encodeURIComponent(bad)}`);
      expect(p.tier).toBeNull();
      expect(warns.length).toBe(1);
    });
  }

  it('combines every switch', () => {
    const { p, warns } = parse('?harness&period=0&seed=11&tier=2&crt=1&difficulty=hard');
    expect(p).toEqual({ seed: 11, harness: true, period: 0, tier: 2, crt: true, shatter: false, difficulty: Difficulty.HARD });
    expect(warns).toEqual([]);
  });

  it('T14: ?crt=0|1 forces the CRT in any mode; ?harness alone forces it off; absent otherwise follows the player', () => {
    expect(parse('').p.crt).toBeNull();
    expect(parse('?crt=1').p.crt).toBe(true);
    expect(parse('?crt=0').p.crt).toBe(false);
    expect(parse('?harness').p.crt).toBe(false);
    expect(parse('?harness&crt=1').p.crt).toBe(true);
    expect(parse('?harness&crt=0').p.crt).toBe(false);
  });

  for (const bad of ['2', 'on', '', 'true', '01']) {
    it(`T14: ?crt=${JSON.stringify(bad)} warns once and is ignored`, () => {
      const plain = parse(`?crt=${encodeURIComponent(bad)}`);
      expect(plain.p.crt).toBeNull();
      expect(plain.warns.length).toBe(1);
      const harness = parse(`?harness&crt=${encodeURIComponent(bad)}`);
      expect(harness.p.crt).toBe(false);
      expect(harness.warns.length).toBe(1);
    });
  }

  it('T05 amendment SH: ?shatter=0|1 forces the burst in any mode; ?harness alone turns it off; absent otherwise it is on', () => {
    expect(parse('').p.shatter).toBe(true);
    expect(parse('?shatter=1').p.shatter).toBe(true);
    expect(parse('?shatter=0').p.shatter).toBe(false);
    expect(parse('?harness').p.shatter).toBe(false);
    expect(parse('?harness&shatter=1').p.shatter).toBe(true);
    expect(parse('?harness&shatter=0').p.shatter).toBe(false);
    expect(parse('?harness&shatter=1').warns).toEqual([]);
  });

  for (const bad of ['2', 'on', '', 'true', '01']) {
    it(`T05 amendment SH: ?shatter=${JSON.stringify(bad)} warns once and is ignored`, () => {
      const plain = parse(`?shatter=${encodeURIComponent(bad)}`);
      expect(plain.p.shatter).toBe(true);
      expect(plain.warns.length).toBe(1);
      const harness = parse(`?harness&shatter=${encodeURIComponent(bad)}`);
      expect(harness.p.shatter).toBe(false);
      expect(harness.warns.length).toBe(1);
    });
  }
});


describe('T15 ?difficulty', () => {
  it('names easy, normal and hard; a bad value warns and leaves the player\'s choice, with or without ?harness', () => {
    expect(parse('?difficulty=easy').p.difficulty).toBe(Difficulty.EASY);
    expect(parse('?difficulty=normal').p.difficulty).toBe(Difficulty.NORMAL);
    expect(parse('?difficulty=hard').p.difficulty).toBe(Difficulty.HARD);
    expect(parse('?harness&difficulty=easy').p.difficulty).toBe(Difficulty.EASY);
    for (const bad of ['HARD', '2', '', 'insane']) {
      const plain = parse(`?difficulty=${bad}`);
      expect(plain.p.difficulty).toBeNull();
      expect(plain.warns.length).toBe(1);
      expect(parse(`?harness&difficulty=${bad}`).p.difficulty).toBeNull();
    }
  });
});

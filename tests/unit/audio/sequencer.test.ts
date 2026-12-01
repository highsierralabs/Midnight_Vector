// A3: the whole step walk against a fake sink and clock, including an hour.
import { describe, expect, it } from 'vitest';
import { anchorClock, createBeatClock, stepAtOrAfter, timeOfStep, type BeatClock } from '../../../src/audio/clock';
import {
  Layer, SOURCES_PER_NOTE, createBarPattern, chordAt, padSources, patternFor, resumeSources, stepSources, worstResume,
  type BarPattern, type SectorMusic,
} from '../../../src/audio/composer';
import { darkChordAt, darkPatternFor } from '../../../src/audio/dark';
import { createSequencer, type Sequencer, type VoiceSink } from '../../../src/audio/sequencer';
import { BAR_S, CHORDS, STEP_S, padTonic } from '../../../src/audio/theory';

function prng(seed: number): () => number {
  let a = seed | 0;
  return () => {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface Call { kind: string; t: number; now: number; layer?: number; midi?: number; bar?: number; pad0?: number; durS?: number }

/** DS: setTrack calls are kept apart from the notes, so the rows that count notes read as they did. */
interface TrackCall { track: number; now: number; notesBefore: number }

function recorder(state: { now: number }): { sink: VoiceSink; calls: Call[]; tracks: TrackCall[] } {
  const calls: Call[] = [];
  const tracks: TrackCall[] = [];
  const sink: VoiceSink = {
    setTrack(track) { tracks.push({ track, now: state.now, notesBefore: calls.length }); },
    oneShot(layer, t) { calls.push({ kind: 'oneShot', layer, t, now: state.now }); },
    bass(t, midi) { calls.push({ kind: 'bass', t, midi, now: state.now }); },
    padChord(t, p: Readonly<BarPattern>, durS) {
      let pad0 = -1;
      for (let i = 0; i < p.count; i++) if (p.layer[i] === Layer.PAD) { pad0 = p.midi[i]!; break; }
      calls.push({ kind: 'pad', t, now: state.now, bar: p.bar, pad0, durS });
    },
    arp(t, midi) { calls.push({ kind: 'arp', t, midi, now: state.now }); },
    lead(t, midi) { calls.push({ kind: 'lead', t, midi, now: state.now }); },
  };
  return { sink, calls, tracks };
}

function setup(o: { windowS?: number; beat?: number; sync?: number; track?: number } = {}): {
  clock: BeatClock; seq: Sequencer; calls: Call[]; tracks: TrackCall[]; state: { now: number };
} {
  const clock = createBeatClock();
  anchorClock(clock, o.beat ?? 0, 0);
  const state = { now: 0 };
  const { sink, calls, tracks } = recorder(state);
  const seq = createSequencer(clock, sink, o.windowS !== undefined ? { windowS: o.windowS } : {});
  seq.sync = o.sync ?? 16;
  if (o.track !== undefined) seq.track = o.track;
  seq.restart(0);
  return { clock, seq, calls, tracks, state };
}

function run(seq: Sequencer, state: { now: number }, from: number, to: number, dt = 0.025): void {
  for (let t = from; t <= to; t += dt) {
    state.now = t;
    seq.tick(t);
  }
}

describe('A3 one simulated hour', () => {
  it('tick 25 ms with jitter up to 40 ms: 24000 steps each once, in order, lead in range, skipped 0', () => {
    const { seq, calls, state, clock } = setup({ sync: 16 });
    const rand = prng(7);
    let t = 0;
    let worstLead = 0;
    let minLead = Infinity;
    let prevT = -Infinity;
    let prevLayerStep = new Map<number, number>();
    let repeats = 0;
    let disorder = 0;
    while (t < 3600) {
      state.now = t;
      calls.length = 0;
      seq.tick(t);
      for (const c of calls) {
        const lead = c.t - c.now;
        if (lead > worstLead) worstLead = lead;
        if (lead < minLead) minLead = lead;
        if (c.t < prevT - 1e-9) disorder += 1;
        prevT = c.t;
        if (c.layer === undefined) continue;
        const step = stepAtOrAfter(clock, c.t - 1e-6);
        if (prevLayerStep.get(c.layer) === step) repeats += 1;
        prevLayerStep.set(c.layer, step);
      }
      if (prevLayerStep.size > 64) prevLayerStep = new Map();
      t += 0.025 + rand() * 0.04;
    }
    const s = seq.stats;
    console.log(`A3 hour: scheduled ${s.scheduled}, late ${s.late}, skipped ${s.skipped}, lead ${minLead.toFixed(4)} to ${worstLead.toFixed(4)} s`);
    expect(Math.abs(s.scheduled - 24000)).toBeLessThanOrEqual(1);
    expect(s.skipped).toBe(0);
    expect(s.late).toBe(0);
    expect(minLead).toBeGreaterThanOrEqual(0);
    expect(worstLead).toBeLessThanOrEqual(0.12 + 0.025);
    expect(repeats).toBe(0);
    expect(disorder).toBe(0);
  });

  it('negative control: window 10 ms with the same tick and jitter gives skipped above 0', () => {
    const { seq, state } = setup({ windowS: 0.01, sync: 16 });
    const rand = prng(7);
    let t = 0;
    while (t < 3600) {
      state.now = t;
      seq.tick(t);
      t += 0.025 + rand() * 0.04;
    }
    console.log(`A3 control, jitter: scheduled ${seq.stats.scheduled}, late ${seq.stats.late}, skipped ${seq.stats.skipped}`);
    expect(seq.stats.skipped).toBeGreaterThan(0);
  });

  it('with no jitter, window 10 ms stops at late: lateness stays under the 30 ms limit', () => {
    const { seq, state } = setup({ windowS: 0.01, sync: 16 });
    run(seq, state, 0, 60);
    expect(seq.stats.skipped).toBe(0);
    expect(seq.stats.late).toBeGreaterThan(0);
  });
});

describe('A3 suspend and restart', () => {
  it('10 s away with the sim running: nothing for a step in the gap, at most 3 steps and one recovered pad in the first 300 ms', () => {
    const { clock, seq, calls, state } = setup({ sync: 16 });
    run(seq, state, 0, 30);
    const scheduledBefore = seq.stats.scheduled;
    calls.length = 0;
    const back = 40;
    anchorClock(clock, back / 0.6, back);
    seq.restart(back);
    run(seq, state, back, back + 0.3);
    const steps = new Set(calls.filter((c) => c.kind !== 'pad').map((c) => Math.round(c.t * 1e4)));
    const pads = calls.filter((c) => c.kind === 'pad');
    console.log(`A3 resume: ${steps.size} steps, ${pads.length} pad chords, ${calls.length} calls in 300 ms`);
    expect(steps.size).toBeLessThanOrEqual(3);
    expect(pads.length).toBeLessThanOrEqual(1);
    expect(seq.stats.scheduled - scheduledBefore).toBeLessThanOrEqual(3);
    for (const c of calls) expect(c.t).toBeGreaterThanOrEqual(back);
  });

  it('the recovered chord runs only to the bar line, so a bar is never left with no harmony', () => {
    const { clock, seq, calls, state } = setup({ sync: 16 });
    run(seq, state, 0, 30);
    calls.length = 0;
    const back = 40.1;   // mid-bar
    anchorClock(clock, back / 0.6, back);
    seq.restart(back);
    run(seq, state, back, back + 0.2);
    const pad = calls.find((c) => c.kind === 'pad');
    expect(pad).toBeDefined();
    const bar = Math.floor(stepAtOrAfter(clock, pad!.t) / 16);
    const end = timeOfStep(clock, (bar + 1) * 16);
    expect(pad!.t + pad!.durS!).toBeCloseTo(end, 6);
    expect(pad!.durS!).toBeLessThan(BAR_S);
  });

  it('frozen sim (a hidden tab): resuming at the same beat repeats nothing', () => {
    const { clock, seq, calls, state } = setup({ sync: 16 });
    run(seq, state, 0, 10);
    const lastNonPad = Math.max(...calls.filter((c) => c.kind !== 'pad').map((c) => stepAtOrAfter(clock, c.t - 1e-6)));
    calls.length = 0;
    anchorClock(clock, 10 / 0.6, 20);
    seq.restart(20);
    run(seq, state, 20, 21);
    for (const c of calls.filter((x) => x.kind !== 'pad')) {
      expect(stepAtOrAfter(clock, c.t - 1e-6)).toBeGreaterThan(lastNonPad);
    }
  });
});

// ---- A21's bound, restated in structure by DI-59, against the real sequencer ----

/** Counts sources the way voices.ts starts them, by SOURCES_PER_NOTE. A21 checks that table on the real voices. */
function sourceCounter(): { sink: VoiceSink; n: { v: number } } {
  const n = { v: 0 };
  const sink: VoiceSink = {
    setTrack() { /* the count is the same in either score */ },
    oneShot(layer) { n.v += SOURCES_PER_NOTE[layer]!; },
    bass() { n.v += SOURCES_PER_NOTE[Layer.BASS]!; },
    padChord(_t, p: Readonly<BarPattern>) {
      for (let i = 0; i < p.count; i++) if (p.layer[i] === Layer.PAD) n.v += SOURCES_PER_NOTE[Layer.PAD]!;
    },
    arp() { n.v += SOURCES_PER_NOTE[Layer.ARP]!; },
    lead() { n.v += SOURCES_PER_NOTE[Layer.LEAD]!; },
  };
  return { sink, n };
}

/**
 * A second of music, a suspend, then a resume whose first step is `step` of form bar `bar`, 20 ms after now, as the
 * engine does it: anchor, restart, one tick with the same now, then the 25 ms timer for 300 ms. Sources counted.
 */
function resumeCount(sector: number, key: number, bar: number, step: number, windowS?: number): number {
  const clock = createBeatClock();
  anchorClock(clock, 0, 0);
  const { sink, n } = sourceCounter();
  const seq = createSequencer(clock, sink, windowS !== undefined ? { windowS } : {});
  seq.sync = 16;
  seq.zoneIndex = sector;
  seq.zoneKey = key;
  seq.restart(0);
  for (let i = 0; i <= 40; i++) seq.tick(i * 0.025);
  const target = (64 + bar) * 16 + step;   // formOrigin is 0 here, so this is form bar `bar`
  const back = 100;
  anchorClock(clock, target / 4 - 0.02 / 0.6, back);
  seq.restart(back);
  n.v = 0;
  for (let i = 0; i <= 12; i++) seq.tick(back + i * 0.025);
  if (seq.formOrigin !== 0) throw new Error(`formOrigin ${seq.formOrigin}`);
  return n.v;
}

describe('A21 resume bound (DI-59)', () => {
  const a = createBarPattern();
  const b = createBarPattern();
  const sectorOf = (index: number, key: number): SectorMusic => ({ index, key, fillNext: false, entered: false });

  it('the pure count equals what the sequencer starts, at all 32 form bars x 6 sectors x 16 first steps', () => {
    let worst = { bar: -1, step: -1, sector: -1, sources: -1 };
    let mismatches = 0;
    for (let sector = 0; sector < 6; sector++) {
      for (let bar = 0; bar < 32; bar++) {
        for (let step = 0; step < 16; step++) {
          const bound = resumeSources(bar, step, sectorOf(sector, 0), 16, a, b);
          const got = resumeCount(sector, 0, bar, step);
          if (got !== bound) mismatches += 1;
          if (bound > worst.sources) worst = { bar, step, sector, sources: bound };
        }
      }
    }
    const w = worstResume(16, 0);
    console.log(`A21 bound: worst ${w.sources} sources at form bar ${w.bar}, step ${w.step}, sector ${w.sector}, key 0; mismatches ${mismatches} of 3072`);
    expect(mismatches).toBe(0);
    expect(w).toEqual({ ...worst, key: 0 });
  });

  it('key 0 reaches the worst count over all 12 keys, so the browser test resumes at key 0', () => {
    const byKey = Array.from({ length: 12 }, (_, k) => worstResume(16, k).sources);
    console.log(`A21 worst by key: ${byKey.join(',')}`);
    expect(byKey[0]).toBe(Math.max(...byKey));
  });

  it('negative control: a scheduler that looked one step further exceeds the bound wherever that step plays', () => {
    let exceeded = 0;
    let silentFourth = 0;
    for (let sector = 0; sector < 6; sector++) {
      for (let bar = 0; bar < 32; bar++) {
        for (let step = 0; step < 16; step++) {
          const bound = resumeSources(bar, step, sectorOf(sector, 0), 16, a, b);
          const got = resumeCount(sector, 0, bar, step, 0.27);
          // The fourth step and, if it is a downbeat, its chord.
          const fourth = step + 3;
          const p = patternFor(fourth >= 16 ? bar + 1 : bar, sectorOf(sector, 0), 16, a);
          const extra = stepSources(p, fourth % 16) + (fourth === 16 ? padSources(p) : 0);
          if (extra === 0) silentFourth += 1;
          else if (got > bound) exceeded += 1;
          expect(got).toBe(bound + extra);
        }
      }
    }
    const w = worstResume(16, 0);
    const atWorst = resumeCount(w.sector, 0, w.bar, w.step, 0.27);
    console.log(`A21 control, window 270 ms: exceeds the bound at ${exceeded} of ${3072 - silentFourth} positions whose fourth step plays (${silentFourth} have a silent fourth step); at the worst ${atWorst} against ${w.sources}`);
    expect(exceeded).toBe(3072 - silentFourth);
    expect(atWorst).toBeGreaterThan(w.sources);
  });
});

describe('A3 late policy', () => {
  it('up to 30 ms late starts now and counts late; later skips and counts skipped', () => {
    const { seq, calls, state } = setup({ sync: 16 });
    state.now = 0;
    seq.tick(0);   // schedules step 0 (t = 0), which is on time
    expect(seq.stats.scheduled).toBe(1);
    calls.length = 0;
    // Step 1 is at .15. Tick at .17: 20 ms late.
    state.now = 0.17;
    seq.tick(0.17);
    expect(seq.stats.late).toBe(1);
    for (const c of calls) {
      if (Math.abs(c.t - 0.17) < 1e-9) continue;
      expect(c.t).toBeGreaterThan(0.17);
    }
    calls.length = 0;
    // Next is step 2 at .30, then step 3 at .45, then step 4 at .60.
    const before = seq.stats.skipped;
    state.now = 0.5;
    seq.tick(0.5);   // step 2 is 200 ms late and step 3 is 50 ms late, so both skip. Step 4 plays on time.
    expect(seq.stats.skipped).toBe(before + 2);
    expect(calls.length).toBeGreaterThan(0);
    expect(calls.every((c) => c.t >= 0.5)).toBe(true);
  });

  it('a pad chord missed mid-bar is started for the remainder', () => {
    const { seq, calls, state } = setup({ sync: 16 });
    run(seq, state, 0, 2.2);
    calls.length = 0;
    // Bar 1 begins at 2.4. Jump past its first steps with no re-anchor: its downbeat is skipped.
    state.now = 2.7;
    seq.tick(2.7);
    const pad = calls.find((c) => c.kind === 'pad');
    expect(pad).toBeDefined();
    expect(pad!.durS!).toBeCloseTo(4.8 - pad!.t, 6);
    expect(pad!.bar).toBe(1);
    expect(seq.stats.skipped).toBeGreaterThan(0);
  });

  it('far behind with no re-anchor, the walk jumps instead of stepping through every miss', () => {
    const { seq, calls, state } = setup({ sync: 16 });
    run(seq, state, 0, 1);
    calls.length = 0;
    state.now = 7200;
    seq.tick(7200);
    expect(calls.every((c) => c.t >= 7200)).toBe(true);
    expect(calls.filter((c) => c.kind === 'pad')).toHaveLength(1);
  });
});

describe('A3 sector changes', () => {
  // No bar in these 30 s after the first is form position 0 or 16, so any later crash is the sector's.
  const START_BAR = 4;
  const START_T = 0;

  for (let offset = 0; offset < 64; offset++) {
    it(`change at offset ${offset} steps: fill, then a switch on a phrase line, within 5 bars`, () => {
      const { seq, calls, state } = setup({ sync: 16, beat: START_BAR * 4 });
      seq.zoneIndex = 0;
      seq.zoneKey = 0;
      const changeAt = START_T + offset * STEP_S;
      let t = START_T;
      let done = false;
      for (; t <= changeAt + 20; t += 0.025) {
        if (!done && t >= changeAt) {
          seq.zoneIndex = 1;
          seq.zoneKey = 7;
          done = true;
        }
        state.now = t;
        seq.tick(t);
      }
      expect(seq.stats.sectorChanges).toBe(1);
      const risers = calls.filter((c) => c.layer === Layer.RISER);
      // Form origin is START_BAR, so relative bars are t / 2.4, and the crash at t = 0 is form position 0's own.
      const crashes = calls.filter((c) => c.layer === Layer.CRASH && c.t > 0);
      expect(crashes).toHaveLength(1);
      const switchT = crashes[0]!.t;
      const switchBar = Math.round(switchT / BAR_S);
      expect(switchBar % 4).toBe(0);                 // on a phrase line
      expect(risers.some((r) => Math.abs(r.t - (switchT - BAR_S)) < 1e-6)).toBe(true);   // the fill bar precedes it
      expect(switchT - changeAt).toBeLessThanOrEqual(5 * BAR_S + 0.12 + 1e-6);
      // Every pad chord before the switch is in the old key, every one from it on is in the new key.
      for (const c of calls.filter((x) => x.kind === 'pad')) {
        const newKey = c.t >= switchT - 1e-9;
        const key = newKey ? 7 : 0;
        const sector = newKey ? 1 : 0;
        const chord = CHORDS[chordAt(c.bar!, sector)]!;
        expect(c.pad0).toBe(padTonic(key) + chord.pad[0]);
      }
    });
  }

  it('a second change during the wait replaces the pending one', () => {
    const { seq, calls, state } = setup({ sync: 16, beat: START_BAR * 4 });
    state.now = 0;
    seq.tick(0);
    seq.zoneIndex = 1;
    seq.zoneKey = 7;
    run(seq, state, 0.025, 3);
    seq.zoneIndex = 2;
    seq.zoneKey = 2;
    run(seq, state, 3, 22);
    expect(seq.stats.sectorChanges).toBe(1);
    const pads = calls.filter((c) => c.kind === 'pad');
    const last = pads[pads.length - 1]!;
    expect(last.pad0).toBe(padTonic(2) + CHORDS[chordAt(last.bar!, 2)]!.pad[0]);
  });

  it('the first start adopts the zone at once, with no fill', () => {
    const clock = createBeatClock();
    anchorClock(clock, 16 + 2, 0);
    const state = { now: 0 };
    const { sink, calls } = recorder(state);
    const seq = createSequencer(clock, sink);
    seq.sync = 16;
    seq.zoneIndex = 3;
    seq.zoneKey = 9;
    seq.restart(0);
    run(seq, state, 0, 2);
    expect(seq.stats.sectorChanges).toBe(0);
    expect(calls.filter((c) => c.layer === Layer.RISER)).toHaveLength(0);
    const pad = calls.find((c) => c.kind === 'pad')!;
    expect(pad.pad0).toBe(padTonic(9) + CHORDS[chordAt(pad.bar!, 3)]!.pad[0]);
  });

  it('chordAtStep and keyAtStep see an armed change only past the current bar', () => {
    const { seq, state } = setup({ sync: 16, beat: START_BAR * 4 });
    state.now = 0;
    seq.tick(0);
    seq.zoneIndex = 1;
    seq.zoneKey = 7;
    run(seq, state, 0.025, BAR_S * 3 + 0.2);   // bar 3 relative is computed and is the fill bar
    const fillBarAbs = START_BAR + 3;
    expect(seq.currentBar).toBe(fillBarAbs);
    expect(seq.keyAtStep(fillBarAbs * 16)).toBe(0);
    expect(seq.keyAtStep((fillBarAbs + 1) * 16)).toBe(7);
    expect(seq.chordAtStep((fillBarAbs + 1) * 16)).toBe(chordAt(4, 1));
  });
});

describe('A3 re-anchors and form', () => {
  /** The steps a hat lands on, identified through the clock current at the call. */
  function hatSteps(calls: readonly Call[], clock: BeatClock, seen: number[]): void {
    for (const c of calls) {
      if (c.layer === Layer.HAT || c.layer === Layer.OHAT) seen.push(stepAtOrAfter(clock, c.t - 1e-6));
    }
  }

  it('a warp re-anchor never repeats a step, jumping forward or back', () => {
    for (const jumpBeats of [37.5, 0.1, -0.08, -1]) {
      const { clock, seq, calls, state } = setup({ sync: 16 });
      const seen: number[] = [];
      run(seq, state, 0, 5);
      hatSteps(calls, clock, seen);
      calls.length = 0;
      anchorClock(clock, 5 / 0.6 + jumpBeats, 5);
      run(seq, state, 5, 9);
      hatSteps(calls, clock, seen);
      for (let i = 1; i < seen.length; i++) expect(seen[i]!).toBeGreaterThan(seen[i - 1]!);
    }
  });

  it('formOrigin makes a start at bar 1003 enter section A', () => {
    const { calls, seq, state } = setup({ sync: 16, beat: 1003 * 4 });
    run(seq, state, 0, 0.2);
    const pad = calls.find((c) => c.kind === 'pad')!;
    expect(pad.bar).toBe(3);   // 1003 - 1000: a multiple of 4 taken off, so phases[2] stays in step
    expect(createBarPattern().count).toBe(0);
  });

  it('formOrigin is not reset on resume', () => {
    const { clock, calls, seq, state } = setup({ sync: 16, beat: 1003 * 4 });
    run(seq, state, 0, 10);
    calls.length = 0;
    anchorClock(clock, 1003 * 4 + 40 / 0.6, 40);
    seq.restart(40);
    run(seq, state, 40, 40.3);
    const pad = calls.find((c) => c.kind === 'pad')!;
    expect(pad.bar).toBe(Math.floor((1003 * 16 + (40 / 0.6) * 4) / 16) - 1000);
  });

  it('sync is sampled once per bar, so a change lands on the next bar line', () => {
    const { seq, calls, state } = setup({ sync: 1 });
    run(seq, state, 0, 1);
    seq.sync = 16;
    run(seq, state, 1, 2);
    expect(calls.filter((c) => c.kind === 'arp')).toHaveLength(0);
    run(seq, state, 2, 3);
    expect(calls.filter((c) => c.kind === 'arp').length).toBeGreaterThan(0);
  });
});

// ---- DS (amendment DS): the wanted score comes into force at a bar line ----

describe('DS-A3 track changes', () => {
  // As in 'A3 sector changes': the form origin is START_BAR, so until a change relative bars are t / 2.4.
  const START_BAR = 4;
  const DARK = 1;

  /** Runs 12 s, asking for `to` at changeAt. */
  function changeRun(changeAt: number, to: number, from = 0): ReturnType<typeof setup> {
    const r = setup({ sync: 16, beat: START_BAR * 4, track: from });
    let done = false;
    for (let t = 0; t <= 12; t += 0.025) {
      if (!done && t >= changeAt) {
        r.seq.track = to;
        done = true;
      }
      r.state.now = t;
      r.seq.tick(t);
    }
    return r;
  }

  for (let offset = 0; offset < 16; offset++) {
    it(`a change ${offset} steps into a bar: the next bar line, a crash, the dark score from there, and no step lost`, () => {
      const changeAt = BAR_S + offset * STEP_S;
      const { seq, calls, tracks } = changeRun(changeAt, DARK);
      expect(seq.stats.trackChanges).toBe(1);
      expect(seq.activeTrack).toBe(DARK);
      expect(tracks.map((x) => x.track)).toEqual([0, DARK]);
      expect(tracks[0]!.notesBefore).toBe(0);

      // The switch is the first bar line the walk reaches after the change: at most a bar and one window away.
      const cut = tracks[1]!.notesBefore;
      const switchT = Math.min(...calls.slice(cut).map((c) => c.t));
      const switchBar = Math.round(switchT / BAR_S);
      expect(Math.abs(switchT - switchBar * BAR_S)).toBeLessThan(1e-6);
      expect(switchT).toBeGreaterThan(changeAt);
      expect(switchT - changeAt).toBeLessThanOrEqual(BAR_S + 0.12 + 0.025 + 1e-6);
      // setTrack came before every note of that bar, and after every note of the bars before it.
      for (let i = 0; i < calls.length; i++) {
        if (i < cut) expect(calls[i]!.t).toBeLessThan(switchT - 1e-9);
        else expect(calls[i]!.t).toBeGreaterThanOrEqual(switchT - 1e-9);
      }
      expect(calls.some((c) => c.layer === Layer.CRASH && Math.abs(c.t - switchT) < 1e-6)).toBe(true);

      // The form restarts in section A on that bar's phrase line, and the origin is still a multiple of 4.
      const absBar = START_BAR + switchBar;
      expect(seq.formOrigin).toBe(Math.floor(absBar / 4) * 4);
      expect(seq.formOrigin % 4).toBe(0);
      const pads = calls.filter((c) => c.kind === 'pad');
      for (const c of pads) {
        const dark = c.t >= switchT - 1e-9;
        const chord = CHORDS[dark ? darkChordAt(c.bar!, 0) : chordAt(c.bar!, 0)]!;
        expect(c.pad0, `pad at ${c.t}`).toBe(padTonic(0) + chord.pad[0]);
        if (dark) expect(c.bar).toBe(START_BAR + Math.round(c.t / BAR_S) - seq.formOrigin);
      }
      expect(pads.find((c) => Math.abs(c.t - switchT) < 1e-6)!.bar).toBe(absBar % 4);

      // The same walk with no change schedules exactly as many steps, none late and none skipped.
      const plain = changeRun(Infinity, DARK);
      expect(plain.seq.stats.trackChanges).toBe(0);
      expect(seq.stats.scheduled).toBe(plain.seq.stats.scheduled);
      expect(seq.stats.skipped).toBe(0);
      expect(seq.stats.late).toBe(0);
      expect(pads).toHaveLength(plain.calls.filter((c) => c.kind === 'pad').length);
    });
  }

  it('a change asked for in the break starts the new score in section A, not in its break', () => {
    const { seq, calls, state } = setup({ sync: 16, beat: START_BAR * 4 });
    run(seq, state, 0, 24.5 * BAR_S);            // into form bar 24, the break's first bar
    expect(seq.formOrigin).toBe(START_BAR);
    seq.track = DARK;
    run(seq, state, 24.5 * BAR_S + 0.025, 27 * BAR_S);
    expect(seq.activeTrack).toBe(DARK);
    // Absolute bar 29: the phrase line at or before it is 28, so this is bar 1 of the dark form.
    expect(seq.formOrigin).toBe(28);
    const from = 25 * BAR_S;
    const pad = calls.find((c) => c.kind === 'pad' && Math.abs(c.t - from) < 1e-6)!;
    expect(pad.bar).toBe(1);
    expect(pad.pad0).toBe(padTonic(0) + CHORDS[darkChordAt(1, 0)]!.pad[0]);
    // Section A at SYNC 16 kicks on every beat, and bar 1 has its pickup; a break bar would have one kick.
    const kicks = calls.filter((c) => c.layer === Layer.KICK && c.t >= from - 1e-9 && c.t < from + BAR_S - 1e-9);
    expect(kicks).toHaveLength(5);
    // The bar before it was the first score's break: one kick.
    expect(calls.filter((c) => c.layer === Layer.KICK && c.t >= from - BAR_S - 1e-9 && c.t < from - 1e-9)).toHaveLength(1);
  });

  it('the first start adopts the wanted score at once, with no change counted', () => {
    const { seq, calls, tracks, state } = setup({ sync: 16, beat: START_BAR * 4, track: DARK });
    run(seq, state, 0, 3);
    expect(tracks).toEqual([{ track: DARK, now: 0, notesBefore: 0 }]);
    expect(seq.stats.trackChanges).toBe(0);
    expect(seq.activeTrack).toBe(DARK);
    for (const c of calls.filter((x) => x.kind === 'pad')) {
      expect(c.pad0).toBe(padTonic(0) + CHORDS[darkChordAt(c.bar!, 0)]!.pad[0]);
    }
    // And its bars are the dark composer's: the bass of bar 0 is what darkPatternFor writes.
    const want = createBarPattern();
    darkPatternFor(0, { index: 0, key: 0, fillNext: false, entered: false }, 16, want);
    const wantBass: number[] = [];
    for (let i = 0; i < want.count; i++) if (want.layer[i] === Layer.BASS) wantBass.push(want.midi[i]!);
    expect(calls.filter((c) => c.kind === 'bass' && c.t < BAR_S - 1e-9).map((c) => c.midi)).toEqual(wantBass);
  });

  it('and back: a second change returns to the first score at the next bar line', () => {
    const r = setup({ sync: 16, beat: START_BAR * 4 });
    run(r.seq, r.state, 0, 1);
    r.seq.track = DARK;
    run(r.seq, r.state, 1.025, 6);
    r.seq.track = 0;
    run(r.seq, r.state, 6.025, 12);
    expect(r.seq.stats.trackChanges).toBe(2);
    expect(r.tracks.map((x) => x.track)).toEqual([0, DARK, 0]);
    expect(r.seq.activeTrack).toBe(0);
    const last = r.calls.filter((c) => c.kind === 'pad').pop()!;
    expect(last.pad0).toBe(padTonic(0) + CHORDS[chordAt(last.bar!, 0)]!.pad[0]);
  });

  it('anything that is not the dark score is the first one, and asks for no change', () => {
    for (const junk of [7, -1, NaN, 0.5, Infinity]) {
      const { seq, tracks } = changeRun(1, junk);
      expect(seq.stats.trackChanges, String(junk)).toBe(0);
      expect(tracks.map((x) => x.track), String(junk)).toEqual([0]);
    }
    const { seq, tracks } = changeRun(1, 0, 7);
    expect(tracks.map((x) => x.track)).toEqual([0]);
    expect(seq.activeTrack).toBe(0);
  });

  it('chordAtStep sees a wanted score only past the current bar, as the cues need', () => {
    const { seq, state } = setup({ sync: 16, beat: START_BAR * 4 });
    run(seq, state, 0, 1);                       // inside relative bar 0, absolute bar 4
    seq.track = DARK;
    const here = START_BAR * 16 + 8;
    const next = (START_BAR + 1) * 16;
    expect(seq.chordAtStep(here)).toBe(chordAt(0, 0));
    expect(seq.chordAtStep(next)).toBe(darkChordAt(1, 0));
    run(seq, state, 1.025, 3);                   // past the bar line at 2.4 s
    expect(seq.activeTrack).toBe(DARK);
    expect(seq.chordAtStep(next + 4)).toBe(darkChordAt(1, 0));
    expect(seq.chordAtStep(next + 16)).toBe(darkChordAt(2, 0));
  });

  it('a pending sector change still lands on its phrase line, by a fill, across a track change', () => {
    const { seq, calls, state } = setup({ sync: 16, beat: START_BAR * 4 });
    seq.zoneIndex = 0;
    seq.zoneKey = 0;
    run(seq, state, 0, 1);
    seq.zoneIndex = 1;
    seq.zoneKey = 7;
    run(seq, state, 1.025, 3);
    seq.track = DARK;                            // comes into force at relative bar 2, 4.8 s
    run(seq, state, 3.025, 14);
    expect(seq.stats.trackChanges).toBe(1);
    expect(seq.stats.sectorChanges).toBe(1);
    const sectorT = 4 * BAR_S;                   // the phrase line after the change, absolute bar 8
    expect(calls.some((c) => c.layer === Layer.RISER && Math.abs(c.t - (sectorT - BAR_S)) < 1e-6)).toBe(true);
    expect(calls.some((c) => c.layer === Layer.CRASH && Math.abs(c.t - sectorT) < 1e-6)).toBe(true);
    for (const c of calls.filter((x) => x.kind === 'pad')) {
      const dark = c.t >= 2 * BAR_S - 1e-9;
      const moved = c.t >= sectorT - 1e-9;
      const chord = CHORDS[dark ? darkChordAt(c.bar!, moved ? 1 : 0) : chordAt(c.bar!, 0)]!;
      expect(c.pad0, `pad at ${c.t}`).toBe(padTonic(moved ? 7 : 0) + chord.pad[0]);
    }
  });
});

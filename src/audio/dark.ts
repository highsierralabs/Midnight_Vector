// DS: the darksynth score's composer. Pure, and a sibling of composer.ts's patternFor: the same bar, the same layers,
// the same 32-bar form (A drive, B lift, C break, D rebuild) and the same SYNC tiers, so the sequencer, the cues and
// the pad pump treat both scores alike. What differs is the harmony, the riffs and the melodies, in theory.ts.
// Bars are integer-valued doubles up to 2^53, so everything here is % and Math.floor, as in composer.ts.
import { hash01 } from '../core/hash';
import { Layer, claim, type BarPattern, type SectorMusic } from './composer';
import {
  CHORDS, DARK_ARP_PATTERNS, DARK_BASS_PATTERNS, DARK_CHORD, DARK_MELODIES, DARK_PICK_SEED, DARK_PROGRESSIONS, DARK_SONGS, PUMP,
  bassTonic, padTonic, tierOf,
} from './theory';

function progressionAt(s: number, song: number): number {
  const pair = DARK_SONGS[song]!;
  return s >= 16 && s < 24 ? pair[1] : pair[0];
}

function chordIn(s: number, song: number): number {
  if (s >= 24 && s < 28) return s < 26 ? DARK_CHORD.I : DARK_CHORD.VI;   // the break: i for 24 and 25, VI for 26 and 27
  return DARK_PROGRESSIONS[progressionAt(s, song)]![s % 4]!;
}

/** The dark score's chord at a form bar, an id into CHORDS. */
export function darkChordAt(bar: number, sectorIndex: number): number {
  return chordIn(((bar % 32) + 32) % 32, ((sectorIndex % 6) + 6) % 6);
}

// Stable per sector, as composer.ts's picks are, and a typed array for the same reason.
const picks = new Float64Array(4);
picks[0] = NaN;

function loadPicks(sector: number): void {
  picks[0] = sector;
  picks[1] = hash01(DARK_PICK_SEED, sector, 1, 0) < 0.5 ? 1 : 3;
  picks[2] = hash01(DARK_PICK_SEED, sector, 2, 0) < 0.5 ? 2 : 1;
  picks[3] = Math.floor(hash01(DARK_PICK_SEED, sector, 3, 0) * 4);
}

/** The bass pattern and arp pattern a sector picks, for tests and for nothing else in production. */
export function darkBassPatternFor(sectorIndex: number, tier: number): number {
  if (picks[0] !== sectorIndex) loadPicks(sectorIndex);
  return tier === 0 ? 0 : tier === 1 ? picks[1]! : picks[2]!;
}

export function darkArpPatternFor(sectorIndex: number): number {
  if (picks[0] !== sectorIndex) loadPicks(sectorIndex);
  return picks[3]!;
}

/** Writes one bar of the darksynth score. No allocation. Same arguments give identical arrays, in any call order. */
export function darkPatternFor(bar: number, sector: Readonly<SectorMusic>, sync: number, out: BarPattern): BarPattern {
  const s = ((bar % 32) + 32) % 32;
  const T = tierOf(sync);
  const inA = s < 16;
  const inB = s >= 16 && s < 24;
  const inC = s >= 24 && s < 28;
  const inD = s >= 28;
  const index = sector.index;
  const song = ((index % 6) + 6) % 6;
  const chordId = chordIn(s, song);
  const chord = CHORDS[chordId]!;
  const padT = padTonic(sector.key);
  const bassT = bassTonic(sector.key);
  if (picks[0] !== index) loadPicks(index);

  out.bar = bar;
  out.chord = chordId;
  out.kickMask = 0;
  out.count = 0;

  // Kick: a half-time stomp at T0, four on the floor from T1, and a pickup into every second bar from T3.
  for (let i = 0; i < 16; i++) {
    let on: boolean;
    if (inC) on = s === 27 ? i % 4 === 0 : s === 26 ? i % 8 === 0 : i === 0;
    else if (T === 0) on = i === 0 || i === 8 || i === 10;
    else on = i % 4 === 0 || (T >= 3 && i === 14 && s % 2 === 1);
    if (on) {
      out.kickMask |= 1 << i;
      const n = claim(out, Layer.KICK, i, 0);
      out.vel[n] = i === 0 ? 1 : i % 4 === 0 ? 0.94 : 0.8;
    }
  }

  // Snare
  if (!(inC && s < 27)) claim(out, Layer.SNARE, 4, 0);
  claim(out, Layer.SNARE, 12, 0);

  // Hats: offbeats only at T0, eighths at T1, sixteenths from T2, open on the offbeat from T2 in B and from T3.
  const sixteenths = T >= 2;
  const openAllowed = T >= 3 || (inB && T >= 2);
  for (let i = 0; i < 16; i += sixteenths ? 1 : 2) {
    const off = i % 4 === 2;
    if ((T === 0 || (inC && s < 26)) && !off) continue;
    const n = claim(out, openAllowed && off ? Layer.OHAT : Layer.HAT, i, 0);
    out.vel[n] = sixteenths ? (i % 4 === 0 ? 0.7 : i % 2 === 0 ? 0.6 : 0.3) : off ? 0.8 : 0.5;
  }

  // Bass
  const bassId = inC ? 0 : T === 0 ? 0 : T === 1 ? picks[1]! : picks[2]!;
  const bassPat = DARK_BASS_PATTERNS[bassId]!;
  let root = bassT + chord.bass;
  if (root < 28) root += 12;
  for (let i = 0; i < 16; i++) {
    if (inC && s < 26 && i >= 8) break;
    const c = bassPat.charCodeAt(i);
    if (c === 46) continue;   // .
    const next = bassPat.charCodeAt((i + 1) % 16);
    const n = claim(out, Layer.BASS, i, c === 79 ? root + 12 : c === 70 ? root + 7 : root);   // O, F
    out.len[n] = bassId === 0 ? 1.7 : next === 46 ? 1.5 : 0.85;
    out.vel[n] = (c === 114 ? 0.7 : 1) * PUMP[i % 4]!;   // r
  }

  // Pad
  for (let v = 0; v < 4; v++) {
    const n = claim(out, Layer.PAD, 0, padT + chord.pad[v]!);
    out.len[n] = 16;
  }
  if (T >= 3 && padT + chord.pad[3] + 12 <= 84) {
    const n = claim(out, Layer.PAD, 0, padT + chord.pad[3] + 12);
    out.len[n] = 16;
    out.vel[n] = 0.5;
  }

  // Arp
  if (T >= 1 && !(inC && s < 26)) {
    const arp = DARK_ARP_PATTERNS[picks[3]!]!;
    for (let i = 0; i < 16; i++) {
      const ix = arp[i]!;
      if (ix < 0) continue;
      let m = padT + 12 + chord.pad[ix]!;
      if (T >= 3 && i >= 8) m += 12;
      while (m > 96) m -= 12;
      const n = claim(out, Layer.ARP, i, m);
      out.len[n] = 0.9;
      out.vel[n] = (i % 4 === 0 ? 0.9 : 0.6) * PUMP[i % 4]!;
    }
  }

  // Lead: as the first score places it, and at T4 doubled an octave down, where the first score adds a harmony.
  const leadOn = T >= 2 && (inB || (inA && Math.floor(bar / 4) % 2 === 0) || (inD && s >= 30));
  if (leadOn) {
    const melody = DARK_MELODIES[progressionAt(s, song)]!;
    const from = (s % 4) * 16;
    for (let i = 0; i < melody.length; i++) {
      const note = melody[i]!;
      const st = note[0];
      if (st < from || st >= from + 16) continue;
      const raw = padT + 12 + note[1];
      const fold = raw > 91 ? 12 : 0;
      const n = claim(out, Layer.LEAD, st - from, raw - fold);
      out.len[n] = note[2];
      if (T >= 4) {
        const h = claim(out, Layer.LEAD, st - from, raw - fold - 12);
        out.len[h] = note[2];
        out.vel[h] = 0.55;
      }
    }
  }

  // Fill
  if (sector.fillNext || s === 31) {
    claim(out, Layer.RISER, 0, 0);
    const stride = T >= 1 ? 1 : 2;
    const count = T >= 1 ? 8 : 4;
    for (let j = 0; j < count; j++) {
      const n = claim(out, Layer.TOM, 8 + j * stride, 0);
      out.vel[n] = 0.75 + (0.25 * j) / count;
    }
  }

  // Crash
  if (s === 0 || s === 16 || sector.entered) claim(out, Layer.CRASH, 0, 0);

  return out;
}

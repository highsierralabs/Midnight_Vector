import { describe, expect, it } from 'vitest';
import { CamMode, Difficulty, MusicTrack } from '../../../src/contracts/index';
import {
  BESTS_KEY, BESTS_KEYS, CAM_NAMES, SETTINGS_KEY, TRACK_NAMES, createBestsTracker, defaultSettings, loadBests, loadSettings, nextCam, nextTrack, saveSettings, shouldRecord,
  type StoreLike,
} from '../../../src/ui/storage';

function memory(): StoreLike & { data: Map<string, string>; sets: number } {
  const data = new Map<string, string>();
  return {
    data,
    sets: 0,
    getItem(k) { return data.get(k) ?? null; },
    setItem(k, v) { this.sets++; data.set(k, v); },
  };
}

const throwing: StoreLike = {
  getItem() { throw new Error('SecurityError'); },
  setItem() { throw new Error('QuotaExceededError'); },
};

describe('settings', () => {
  it('defaults when nothing is stored', () => {
    expect(loadSettings(memory())).toEqual({ music: 0.8, sfx: 0.8, muted: false, quality: 'auto', reduced: null, hideHud: false, cam: CamMode.CHASE, crt: true, track: MusicTrack.SYNTHWAVE, difficulty: Difficulty.NORMAL });
  });

  it('round trips', () => {
    const s = memory();
    const v = { music: 0.25, sfx: 0.5, muted: true, quality: 2 as const, reduced: false, hideHud: true, cam: CamMode.NOSE, crt: false, track: MusicTrack.DARKSYNTH, difficulty: Difficulty.HARD };
    saveSettings(s, v);
    expect(loadSettings(s)).toEqual(v);
    // T13: the camera is stored by name. Amendment MS: so is the soundtrack.
    // T15: and the difficulty.
    expect(JSON.parse(s.data.get(SETTINGS_KEY)!)).toEqual({ ...v, cam: 'nose', track: 'darksynth', difficulty: 'hard' });
  });

  // Amendment FH, A28: hideHud is additive, so a store written before FH loads with the HUD shown (FH-15).
  it('U1: the exact pre-FH string loads with hideHud false', () => {
    const s = memory();
    s.data.set(SETTINGS_KEY, '{"music":0.8,"sfx":0.8,"muted":false,"quality":"auto","reduced":null}');
    expect(loadSettings(s)).toEqual({ music: 0.8, sfx: 0.8, muted: false, quality: 'auto', reduced: null, hideHud: false, cam: CamMode.CHASE, crt: true, track: MusicTrack.SYNTHWAVE, difficulty: Difficulty.NORMAL });
  });

  it('U2: a non-boolean hideHud loads false, and the saved object has exactly ten keys (six before T13, seven before T14, eight before MS, nine before T15)', () => {
    for (const bad of ['"yes"', '1', 'null']) {
      const s = memory();
      s.data.set(SETTINGS_KEY, `{"hideHud":${bad}}`);
      expect(loadSettings(s).hideHud, bad).toBe(false);
    }
    const s = memory();
    saveSettings(s, { ...defaultSettings(), hideHud: true });
    const saved = JSON.parse(s.data.get(SETTINGS_KEY)!) as Record<string, unknown>;
    expect(Object.keys(saved).sort()).toEqual(['cam', 'crt', 'difficulty', 'hideHud', 'music', 'muted', 'quality', 'reduced', 'sfx', 'track']);
    expect(saved['hideHud']).toBe(true);
  });

  // T14: crt is additive, and on is the default, so a store written before T14 loads with the CRT on, and so does anything not a boolean.
  it('T14: a stored object without crt, or with a bad one, loads true; false loads false and round trips', () => {
    const s = memory();
    s.data.set(SETTINGS_KEY, '{"music":0.8,"sfx":0.8,"muted":false,"quality":"auto","reduced":null,"hideHud":false,"cam":"chase"}');
    expect(loadSettings(s).crt).toBe(true);
    for (const bad of ['"no"', '0', 'null']) {
      s.data.set(SETTINGS_KEY, `{"crt":${bad}}`);
      expect(loadSettings(s).crt, bad).toBe(true);
    }
    s.data.set(SETTINGS_KEY, '{"crt":false}');
    expect(loadSettings(s).crt).toBe(false);
    saveSettings(s, { ...defaultSettings(), crt: false });
    expect(JSON.parse(s.data.get(SETTINGS_KEY)!)['crt']).toBe(false);
    expect(loadSettings(s).crt).toBe(false);
  });

  // T13 A4: cam is additive, so a store written before T13 loads the chase camera, and so does anything unknown.
  it('T13: a stored object without cam, or with a bad one, loads chase; each name loads its camera', () => {
    const s = memory();
    s.data.set(SETTINGS_KEY, '{"music":0.8,"sfx":0.8,"muted":false,"quality":"auto","reduced":null,"hideHud":false}');
    expect(loadSettings(s).cam).toBe(CamMode.CHASE);
    for (const bad of ['"orbit"', '1', 'null', 'true', '["nose"]']) {
      s.data.set(SETTINGS_KEY, `{"cam":${bad}}`);
      expect(loadSettings(s).cam, bad).toBe(CamMode.CHASE);
    }
    for (const m of [CamMode.CHASE, CamMode.COCKPIT, CamMode.NOSE]) {
      s.data.set(SETTINGS_KEY, `{"cam":"${CAM_NAMES[m]}"}`);
      expect(loadSettings(s).cam).toBe(m);
    }
    expect(CAM_NAMES).toEqual(['chase', 'cockpit', 'nose']);
  });

  // Amendment MS, MS-U1: track is additive, so a store written before MS loads the first soundtrack, and so does anything unknown.
  it('MS-U1: a stored object without track, or with a bad one, loads synthwave; each name loads its soundtrack and round trips', () => {
    const s = memory();
    s.data.set(SETTINGS_KEY, '{"music":0.8,"sfx":0.8,"muted":false,"quality":"auto","reduced":null,"hideHud":false,"cam":"chase","crt":true}');
    expect(loadSettings(s).track).toBe(MusicTrack.SYNTHWAVE);
    // `music` is the volume and stays one: a number there is never read as a soundtrack.
    expect(loadSettings(s).music).toBe(0.8);
    for (const bad of ['"vaporwave"', '1', '0', 'null', 'true', '["darksynth"]', '"DARKSYNTH"']) {
      s.data.set(SETTINGS_KEY, `{"track":${bad}}`);
      expect(loadSettings(s).track, bad).toBe(MusicTrack.SYNTHWAVE);
    }
    for (const t of [MusicTrack.SYNTHWAVE, MusicTrack.DARKSYNTH]) {
      s.data.set(SETTINGS_KEY, `{"track":"${TRACK_NAMES[t]}"}`);
      expect(loadSettings(s).track).toBe(t);
      saveSettings(s, { ...defaultSettings(), track: t });
      expect(JSON.parse(s.data.get(SETTINGS_KEY)!)['track']).toBe(TRACK_NAMES[t]);
      expect(loadSettings(s).track).toBe(t);
    }
    expect(TRACK_NAMES).toEqual(['synthwave', 'darksynth']);
    expect(defaultSettings().track).toBe(MusicTrack.SYNTHWAVE);
  });

  it('MS-U1: the track button goes to the other soundtrack and back', () => {
    expect(nextTrack(MusicTrack.SYNTHWAVE)).toBe(MusicTrack.DARKSYNTH);
    expect(nextTrack(MusicTrack.DARKSYNTH)).toBe(MusicTrack.SYNTHWAVE);
  });

  it('T13: C goes chase, cockpit, nose and round again', () => {
    expect(nextCam(CamMode.CHASE)).toBe(CamMode.COCKPIT);
    expect(nextCam(CamMode.COCKPIT)).toBe(CamMode.NOSE);
    expect(nextCam(CamMode.NOSE)).toBe(CamMode.CHASE);
  });

  it('corrupt JSON gives defaults', () => {
    const s = memory();
    s.data.set(SETTINGS_KEY, '{not json');
    expect(loadSettings(s)).toEqual(defaultSettings());
  });

  it('JSON of the wrong shape gives defaults', () => {
    for (const bad of ['null', '7', '"x"', '[]', '{"music":"loud","sfx":null,"muted":1,"quality":"ultra","reduced":"yes"}']) {
      const s = memory();
      s.data.set(SETTINGS_KEY, bad);
      expect(loadSettings(s), bad).toEqual(defaultSettings());
    }
  });

  it('a throwing store gives defaults and does not throw', () => {
    expect(loadSettings(throwing)).toEqual(defaultSettings());
    expect(() => { saveSettings(throwing, defaultSettings()); }).not.toThrow();
  });

  it('clamps volume', () => {
    const s = memory();
    s.data.set(SETTINGS_KEY, '{"music":5,"sfx":-2}');
    const v = loadSettings(s);
    expect(v.music).toBe(1);
    expect(v.sfx).toBe(0);
  });

  it('unknown quality is auto, and each tier survives', () => {
    for (const q of [5, -1, 1.5, 'high', null]) {
      const s = memory();
      s.data.set(SETTINGS_KEY, JSON.stringify({ quality: q }));
      expect(loadSettings(s).quality, String(q)).toBe('auto');
    }
    for (const q of [0, 1, 2, 3, 4]) {
      const s = memory();
      s.data.set(SETTINGS_KEY, JSON.stringify({ quality: q }));
      expect(loadSettings(s).quality).toBe(q);
    }
  });
});

describe('bests', () => {
  it('default to zero, and bad values read as zero', () => {
    expect(loadBests(memory())).toEqual({ score: 0, km: 0 });
    expect(loadBests(throwing)).toEqual({ score: 0, km: 0 });
    const s = memory();
    s.data.set(BESTS_KEY, '{"score":-5,"km":"far"}');
    expect(loadBests(s)).toEqual({ score: 0, km: 0 });
  });

  it('never fall', () => {
    const s = memory();
    s.data.set(BESTS_KEY, '{"score":1000,"km":5}');
    const t = createBestsTracker(s);
    t.update(0, 10, [1000], 0);
    t.flush();
    expect(t.current).toEqual({ score: 1000, km: 5 });
    expect(loadBests(s)).toEqual({ score: 1000, km: 5 });
    expect(s.sets).toBe(0);
  });

  it('rise independently and round trip', () => {
    const s = memory();
    const t = createBestsTracker(s);
    t.update(0, 500, [1000], 0);
    t.update(1000, 400, [2000], 0);
    expect(loadBests(s)).toEqual({ score: 500, km: 2 });
  });

  it('write at most once per 600 ticks while rising, and flush the rest', () => {
    const s = memory();
    const t = createBestsTracker(s);
    for (let tick = 0; tick < 1200; tick++) t.update(tick, tick + 1, [0], 0);
    expect(s.sets).toBe(2);
    expect(loadBests(s).score).toBe(601);
    t.flush();
    expect(s.sets).toBe(3);
    expect(loadBests(s).score).toBe(1200);
    t.flush();
    expect(s.sets).toBe(3);
  });

  it('shouldRecord is false once warpSerial is non-zero', () => {
    expect(shouldRecord(0)).toBe(true);
    expect(shouldRecord(1)).toBe(false);
    expect(shouldRecord(99)).toBe(false);
  });

  it('a warp bars every write from then on, even when warpSerial looks clean again', () => {
    const s = memory();
    const t = createBestsTracker(s);
    t.update(0, 100, [1000], 0);
    expect(s.sets).toBe(1);
    t.update(1000, 200, [2000], 0);
    expect(s.sets).toBe(2);
    t.update(1001, 300, [3000], 0);
    t.update(1002, 9999, [9000], 1);
    t.flush();
    t.update(5000, 9999, [9000], 0);
    t.flush();
    expect(s.sets).toBe(2);
    expect(loadBests(s)).toEqual({ score: 200, km: 2 });
  });

  it('a throwing store does not stop the tracker', () => {
    const t = createBestsTracker(throwing);
    expect(() => { t.update(0, 10, [1000], 0); t.flush(); }).not.toThrow();
    expect(t.current.score).toBe(10);
  });

  it('survives a tick that goes backwards', () => {
    const s = memory();
    const t = createBestsTracker(s);
    t.update(5000, 1, [0], 0);
    t.update(10, 2, [0], 0);
    expect(s.sets).toBe(2);
  });
});


describe('T15 difficulty setting and bests', () => {
  it('a store from before T15, and an unknown name, load NORMAL; each name loads its own', () => {
    const s = memory();
    s.data.set(SETTINGS_KEY, '{"music":0.8,"sfx":0.8,"muted":false,"quality":"auto","reduced":null,"hideHud":false,"cam":"chase","crt":true,"track":"synthwave"}');
    expect(loadSettings(s).difficulty).toBe(Difficulty.NORMAL);
    for (const [name, d] of [['easy', Difficulty.EASY], ['normal', Difficulty.NORMAL], ['hard', Difficulty.HARD], ['HARD', Difficulty.NORMAL], [2, Difficulty.NORMAL]] as const) {
      s.data.set(SETTINGS_KEY, JSON.stringify({ difficulty: name }));
      expect(loadSettings(s).difficulty, String(name)).toBe(d);
    }
  });

  it('NORMAL keeps the pre-T15 bests key, so the old records are NORMAL\'s; EASY and HARD have their own', () => {
    expect(BESTS_KEYS[Difficulty.NORMAL]).toBe(BESTS_KEY);
    expect(BESTS_KEY).toBe('mv.bests.v1');
    expect(new Set(BESTS_KEYS).size).toBe(3);
    const s = memory();
    s.data.set(BESTS_KEY, '{"score":12345,"km":6.5}');
    expect(loadBests(s, BESTS_KEYS[Difficulty.NORMAL]!)).toEqual({ score: 12345, km: 6.5 });
    expect(loadBests(s, BESTS_KEYS[Difficulty.EASY]!)).toEqual({ score: 0, km: 0 });
    expect(loadBests(s, BESTS_KEYS[Difficulty.HARD]!)).toEqual({ score: 0, km: 0 });
  });

  it('a HARD tracker raises and writes only HARD\'s record', () => {
    const s = memory();
    s.data.set(BESTS_KEY, '{"score":100,"km":1}');
    const hard = createBestsTracker(s, 0, BESTS_KEYS[Difficulty.HARD]!);
    hard.update(1, 5000, [3000], 0);
    hard.flush();
    expect(JSON.parse(s.data.get(BESTS_KEYS[Difficulty.HARD]!)!)).toEqual({ score: 5000, km: 3 });
    expect(JSON.parse(s.data.get(BESTS_KEY)!)).toEqual({ score: 100, km: 1 });
    expect(s.data.has(BESTS_KEYS[Difficulty.EASY]!)).toBe(false);
  });
});

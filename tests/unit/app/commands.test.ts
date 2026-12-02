// A9: UiCommands routing per T02's and T08's seams.
import { describe, expect, it } from 'vitest';
import { CamMode, Difficulty, MusicTrack, SimMode, type AudioEngine, type Governor, type Tier } from '../../../src/contracts/index';
import { createCommands } from '../../../src/app/commands';
import { createFakeSim } from './fixtures/fakes';

function rig() {
  const log: string[] = [];
  const sim = createFakeSim({ on: false, log: [] });
  const origCommand = sim.command.bind(sim);
  sim.command = (c) => { log.push(`command:${c}`); origCommand(c); };
  let unlockResolved = false;
  const audio: AudioEngine = {
    unlock() {
      log.push('unlock');
      return new Promise<void>((res) => { setTimeout(() => { unlockResolved = true; res(); }, 5); });
    },
    frame() { /* not used */ },
    setVolume(m, s) { log.push(`setVolume:${m},${s}`); },
    setTrack(t) { log.push(`setTrack:${t}`); },
    suspend() { /* not used */ },
    resume() { /* not used */ },
    dispose() { /* not used */ },
  };
  const forced: (Tier | 'auto')[] = [];
  const gov = { profile: null, sample: () => null, force: (t: Tier | 'auto') => { forced.push(t); } } as unknown as Governor;
  let governor: Governor | null = null;
  const view = { reducedMotion: false, crt: false };
  const cam: { want: CamMode } = { want: CamMode.CHASE };
  const t15 = t15Deps(null);
  const cmd = createCommands({ sim, audio, view, cam, crtForced: null, governor: () => governor, ...t15 });
  return { log, sim, cmd, view, cam, forced, gov, t15, setGovernor: (g: Governor | null) => { governor = g; }, unlocked: () => unlockResolved };
}

describe('createCommands', () => {
  it('launch from DEMO: unlock, then command(launch), in one synchronous stack, unlock not awaited', () => {
    const r = rig();
    r.cmd.launch();
    expect(r.log).toEqual(['unlock', 'command:launch']);
    expect(r.unlocked()).toBe(false);
    expect(r.sim.state.mode).toBe(SimMode.PLAY);
  });

  it('a second launch, and launch outside DEMO, do nothing', () => {
    const r = rig();
    r.cmd.launch();
    r.cmd.launch();
    expect(r.log).toEqual(['unlock', 'command:launch']);
    for (const m of [SimMode.CRUISE, SimMode.SIGNAL_LOST]) {
      r.sim.state.mode = m;
      r.cmd.launch();
    }
    expect(r.log).toEqual(['unlock', 'command:launch']);
  });

  it('togglePause: PLAY pauses, CRUISE resumes, DEMO and SIGNAL_LOST do nothing', () => {
    const r = rig();
    r.sim.state.mode = SimMode.PLAY;
    r.cmd.togglePause();
    expect(r.sim.state.mode).toBe(SimMode.CRUISE);
    r.cmd.togglePause();
    expect(r.sim.state.mode).toBe(SimMode.PLAY);
    for (const m of [SimMode.DEMO, SimMode.SIGNAL_LOST]) {
      r.sim.state.mode = m;
      r.cmd.togglePause();
      expect(r.sim.state.mode).toBe(m);
    }
    expect(r.log).toEqual(['command:pause', 'command:resume']);
  });

  it('setReducedMotion writes the sim and the view together', () => {
    const r = rig();
    r.cmd.setReducedMotion(true);
    expect(r.sim.reduced).toEqual([true]);
    expect(r.view.reducedMotion).toBe(true);
    r.cmd.setReducedMotion(false);
    expect(r.sim.reduced).toEqual([true, false]);
    expect(r.view.reducedMotion).toBe(false);
  });

  it('setVolume reaches audio at once', () => {
    const r = rig();
    r.cmd.setVolume(0.5, 0.25);
    expect(r.log).toEqual(['setVolume:0.5,0.25']);
  });

  it('setQuality before the final governor buffers, the last value wins; after, it calls force, auto included', () => {
    const r = rig();
    expect(r.cmd.buffered).toBeNull();
    r.cmd.setQuality(2);
    r.cmd.setQuality(1);
    expect(r.cmd.buffered).toBe(1);
    r.cmd.setQuality('auto');
    expect(r.cmd.buffered).toBe('auto');
    expect(r.forced).toEqual([]);
    r.setGovernor(r.gov);
    r.cmd.setQuality(4);
    r.cmd.setQuality('auto');
    expect(r.forced).toEqual([4, 'auto']);
    expect(r.cmd.buffered).toBe('auto');
  });

  it('T13: setCamMode writes the camera state the loop reads, and nothing else', () => {
    const r = rig();
    r.cmd.setCamMode(CamMode.NOSE);
    expect(r.cam.want).toBe(CamMode.NOSE);
    r.cmd.setCamMode(CamMode.CHASE);
    expect(r.cam.want).toBe(CamMode.CHASE);
    expect(r.log).toEqual([]);
  });

  it('DS: setMusicTrack reaches the audio engine, and nothing else', () => {
    const r = rig();
    r.cmd.setMusicTrack(MusicTrack.DARKSYNTH);
    r.cmd.setMusicTrack(MusicTrack.SYNTHWAVE);
    expect(r.log).toEqual(['setTrack:1', 'setTrack:0']);
    expect(r.sim.state.mode).toBe(SimMode.DEMO);
  });

  it('T14: setCrt writes the view, and nothing else', () => {
    const r = rig();
    r.cmd.setCrt(true);
    expect(r.view.crt).toBe(true);
    r.cmd.setCrt(false);
    expect(r.view.crt).toBe(false);
    expect(r.log).toEqual([]);
  });

  it('T14: under a ?crt force, setCrt cannot move the view off the forced value', () => {
    for (const forced of [true, false]) {
      const view = { reducedMotion: false, crt: !forced };
      const cmd = createCommands({ sim: rig().sim, audio: {} as AudioEngine, view, cam: { want: CamMode.CHASE }, crtForced: forced, governor: () => null, ...t15Deps(null) });
      cmd.setCrt(!forced);
      expect(view.crt).toBe(forced);
      cmd.setCrt(forced);
      expect(view.crt).toBe(forced);
    }
  });
});

/** T15: the world switch, view and flags createCommands needs, recording what it is asked to do. */
function t15Deps(forced: Difficulty | null) {
  const sets: Difficulty[] = [];
  const worlds = {
    world: {} as never,
    difficulty: Difficulty.NORMAL as Difficulty,
    set(d: Difficulty): void { sets.push(d); worlds.difficulty = d; },
  };
  return {
    worlds, sets,
    diffView: { difficulty: Difficulty.NORMAL as Difficulty, followY: 0.15 },
    difficultyForced: forced,
    flags: { rebuildPending: false },
  };
}

describe('T15 setDifficulty', () => {
  it('in DEMO: points the world at it, sets the sim, the camera gain and the view, and asks for a rebuild', () => {
    const r = rig();
    const simSets: Difficulty[] = [];
    r.sim.setDifficulty = (d) => { simSets.push(d); };
    r.cmd.setDifficulty(Difficulty.HARD);
    expect(r.t15.sets).toEqual([Difficulty.HARD]);
    expect(simSets).toEqual([Difficulty.HARD]);
    expect(r.t15.diffView).toEqual({ difficulty: Difficulty.HARD, followY: 0.55 });
    expect(r.t15.flags.rebuildPending).toBe(true);
    r.t15.flags.rebuildPending = false;
    r.cmd.setDifficulty(Difficulty.HARD);
    expect(r.t15.sets).toEqual([Difficulty.HARD]);
    expect(r.t15.flags.rebuildPending).toBe(false);
    r.cmd.setDifficulty(Difficulty.EASY);
    expect(r.t15.diffView).toEqual({ difficulty: Difficulty.EASY, followY: 0.15 });
  });

  it('outside DEMO it does nothing, so a run keeps the difficulty it launched with', () => {
    const r = rig();
    r.cmd.launch();
    for (const mode of [SimMode.PLAY, SimMode.CRUISE, SimMode.SIGNAL_LOST]) {
      r.sim.state.mode = mode;
      r.cmd.setDifficulty(Difficulty.HARD);
    }
    expect(r.t15.sets).toEqual([]);
    expect(r.t15.flags.rebuildPending).toBe(false);
    expect(r.t15.diffView.difficulty).toBe(Difficulty.NORMAL);
  });

  it('under a ?difficulty force the player\'s choice cannot move it', () => {
    const t15 = t15Deps(Difficulty.NORMAL);
    const cmd = createCommands({ sim: rig().sim, audio: {} as AudioEngine, view: { reducedMotion: false, crt: false }, cam: { want: CamMode.CHASE }, crtForced: null, governor: () => null, ...t15 });
    cmd.setDifficulty(Difficulty.HARD);
    cmd.setDifficulty(Difficulty.EASY);
    expect(t15.sets).toEqual([]);
    expect(t15.diffView.difficulty).toBe(Difficulty.NORMAL);
  });
});

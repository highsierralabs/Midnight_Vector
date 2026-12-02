// UiCommands routed to live objects (T02's and T08's seams). Pure: no DOM, no clock.
import {
  SimMode, type AudioEngine, type CamMode, type Difficulty, type Governor, type Sim, type Tier, type UiCommands,
} from '../contracts/index';
import { followGainY } from './follow';
import type { DifficultyWorld } from './worlds';

export interface CommandDeps {
  readonly sim: Sim;
  readonly audio: AudioEngine;
  readonly view: { reducedMotion: boolean; crt: boolean };
  /** T14: ?crt's force, which wins over setCrt; null follows the player. */
  readonly crtForced: boolean | null;
  /** T13: the camera state; the loop moves the camera toward `want`. */
  readonly cam: { want: CamMode };
  /** T15: the world switch, what the camera and the layers read of the difficulty, ?difficulty's force (null follows the player), and the loop's flags. */
  readonly worlds: DifficultyWorld;
  readonly diffView: { difficulty: Difficulty; followY: number };
  readonly difficultyForced: Difficulty | null;
  readonly flags: { rebuildPending: boolean };
  /** The final governor, or null while boot is still running. */
  governor(): Governor | null;
}

export interface AppCommands extends UiCommands {
  /** The last setQuality made before the final governor existed, or null. Read once by boot. */
  readonly buffered: Tier | 'auto' | null;
}

export function createCommands(d: CommandDeps): AppCommands {
  let buffered: Tier | 'auto' | null = null;
  return {
    get buffered() { return buffered; },
    launch() {
      if (d.sim.state.mode !== SimMode.DEMO) return;
      // Same synchronous stack as the gesture, never awaited: unlock never rejects (section 8.1).
      void d.audio.unlock();
      d.sim.command('launch');
    },
    togglePause() {
      const m = d.sim.state.mode;
      if (m === SimMode.PLAY) d.sim.command('pause');
      else if (m === SimMode.CRUISE) d.sim.command('resume');
    },
    setQuality(t) {
      const g = d.governor();
      if (g) g.force(t);
      else buffered = t;
    },
    setVolume(music, sfx) {
      d.audio.setVolume(music, sfx);
    },
    setReducedMotion(on) {
      d.sim.setReducedMotion(on);
      d.view.reducedMotion = on;
    },
    setCamMode(m) {
      d.cam.want = m;
    },
    setCrt(on) {
      d.view.crt = d.crtForced ?? on;
    },
    setMusicTrack(track) {
      d.audio.setTrack(track);
    },
    setDifficulty(choice) {
      // Only on the title: a run keeps the difficulty it launched with, and the world in front of a player never changes.
      if (d.sim.state.mode !== SimMode.DEMO) return;
      const want = d.difficultyForced ?? choice;
      if (want === d.worlds.difficulty) return;
      d.worlds.set(want);
      d.sim.setDifficulty(want);
      d.diffView.difficulty = want;
      d.diffView.followY = followGainY(want);
      d.flags.rebuildPending = true;
    },
  };
}

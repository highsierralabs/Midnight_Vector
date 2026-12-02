// The title overlay: LAUNCH, and under it the option rows (amendment SS). Only LAUNCH starts a run, synchronously, inside
// the browser's activation window.
import { CamMode, Difficulty, MusicTrack, SimMode } from '../contracts/index';
import * as copy from './copy';
import type { UiDom } from './dom';
import { formatKm, formatScore } from './format';
import { arrowTarget, type Box } from './setup';
import { createAttrSlot } from './slots';
import type { Bests, Settings } from './storage';

/** 30 s at 120 ticks per second with no input, then the title behaves as a screensaver. */
const ATTRACT_TICKS = 3600;
const NO_YES = ['0', '1'] as const;

/** What a press on the title asks for. Each option is the same remembered setting as the CRUISE card's control. */
export interface TitleHandlers {
  launch(): void;
  cam(m: CamMode): void;
  /** true hides the HUD. */
  hud(hide: boolean): void;
  crt(on: boolean): void;
  /** Amendment MS: the soundtrack. */
  track(t: MusicTrack): void;
  /** T15: the difficulty, which takes effect at once on the title and is fixed from LAUNCH. */
  difficulty(d: Difficulty): void;
  fullscreen(on: boolean): void;
}

export interface Title {
  frame(tick: number, mode: SimMode): void;
  /** A pointer or key arrived, from any part of the page. */
  noteActivity(): void;
  /** The option rows show these settings. Called at mount and when one changes, never per frame. */
  show(s: Readonly<Settings>): void;
  /**
   * T15: the DIFFICULTY row shows the difficulty in force, which ?difficulty can force over the stored choice, and BEST
   * shows that difficulty's bests. Called when it changes, never per frame.
   */
  showDifficulty(d: Difficulty, bests: Readonly<Bests>): void;
  /** The FULL SCREEN row shows the page's real state, which the browser decides. */
  showFullscreen(on: boolean): void;
  /** The focus is on an option, so Enter and Space are that option's press and not a launch. */
  holdsKey(at: Element | null): boolean;
  /** An arrow key on the title: moves the focus over LAUNCH and the options, and says whether it did. */
  arrow(code: string): boolean;
}

function press(b: HTMLButtonElement, on: boolean): void {
  const value = on ? 'true' : 'false';
  if (b.getAttribute('aria-pressed') !== value) b.setAttribute('aria-pressed', value);
}

function bestText(bests: Readonly<Bests>): string {
  return `${copy.LABEL_BEST} ${formatScore(bests.score)} / ${formatKm(bests.km * 1000)} KM`;
}

export function createTitle(dom: UiDom, bests: Readonly<Bests>, handlers: TitleHandlers): Title {
  dom.best.data = bestText(bests);

  // A slid finger fires pointerup and no click, and touch pointerdown does not activate. So pointerup, and click too,
  // which is also what Enter and Space on the focused button arrive as.
  dom.launch.addEventListener('pointerup', (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    handlers.launch();
  });
  dom.launch.addEventListener('click', () => { handlers.launch(); });

  for (let m = 0; m < dom.pov.length; m++) {
    const mode: CamMode = m === CamMode.COCKPIT ? CamMode.COCKPIT : m === CamMode.NOSE ? CamMode.NOSE : CamMode.CHASE;
    dom.pov[m]!.addEventListener('click', () => { handlers.cam(mode); });
  }
  dom.hudOn.addEventListener('click', () => { handlers.hud(false); });
  dom.hudOff.addEventListener('click', () => { handlers.hud(true); });
  dom.screenClean.addEventListener('click', () => { handlers.crt(false); });
  dom.screenCrt.addEventListener('click', () => { handlers.crt(true); });
  for (let i = 0; i < dom.trackChoice.length; i++) {
    const t: MusicTrack = i === MusicTrack.DARKSYNTH ? MusicTrack.DARKSYNTH : MusicTrack.SYNTHWAVE;
    dom.trackChoice[i]!.addEventListener('click', () => { handlers.track(t); });
  }
  for (let i = 0; i < dom.difficultyChoice.length; i++) {
    const d: Difficulty = i === Difficulty.EASY ? Difficulty.EASY : i === Difficulty.HARD ? Difficulty.HARD : Difficulty.NORMAL;
    dom.difficultyChoice[i]!.addEventListener('click', () => { handlers.difficulty(d); });
  }
  dom.fsOff.addEventListener('click', () => { handlers.fullscreen(false); });
  dom.fsOn.addEventListener('click', () => { handlers.fullscreen(true); });

  // What the arrows walk: LAUNCH first, then the options in document order. setup.ts decides from their boxes.
  const stops: readonly HTMLButtonElement[] = [
    dom.launch, ...dom.pov, dom.hudOn, dom.hudOff, dom.screenClean, dom.screenCrt, ...dom.difficultyChoice, ...dom.trackChoice,
    dom.fsOff, dom.fsOn,
  ];
  const boxes: Box[] = stops.map(() => ({ x: 0, y: 0, w: 0, h: 0 }));

  const attract = createAttrSlot(dom.title, 'data-attract', NO_YES);
  let attracting = false;
  let active = true;
  let lastActive = 0;

  return {
    noteActivity() { active = true; },
    show(s) {
      for (let m = 0; m < dom.pov.length; m++) press(dom.pov[m]!, m === s.cam);
      press(dom.hudOn, !s.hideHud);
      press(dom.hudOff, s.hideHud);
      press(dom.screenClean, !s.crt);
      press(dom.screenCrt, s.crt);
      for (let i = 0; i < dom.trackChoice.length; i++) press(dom.trackChoice[i]!, i === s.track);
    },
    showDifficulty(d, b) {
      for (let i = 0; i < dom.difficultyChoice.length; i++) press(dom.difficultyChoice[i]!, i === d);
      const text = bestText(b);
      if (dom.best.data !== text) dom.best.data = text;
    },
    showFullscreen(on) {
      press(dom.fsOff, !on);
      press(dom.fsOn, on);
    },
    holdsKey(el) {
      return el !== null && dom.setup.contains(el);
    },
    arrow(code) {
      if (!code.startsWith('Arrow')) return false;
      const from = stops.indexOf(document.activeElement as HTMLButtonElement);
      // With the focus nowhere on the title, the first arrow goes to LAUNCH.
      if (from < 0) {
        dom.launch.focus({ preventScroll: true, focusVisible: true });
        return true;
      }
      // A key handler, not a frame: reading layout here costs nothing a player could see. A hidden row reads as 0 by 0.
      for (let i = 0; i < stops.length; i++) {
        const r = stops[i]!.getBoundingClientRect();
        const box = boxes[i]!;
        box.x = r.left;
        box.y = r.top;
        box.w = r.width;
        box.h = r.height;
      }
      const to = arrowTarget(boxes, from, code);
      if (to < 0) return false;
      stops[to]!.focus({ preventScroll: true, focusVisible: true });
      return true;
    },
    frame(tick, mode) {
      if (active || tick < lastActive) {
        active = false;
        lastActive = tick;
      }
      const on = mode === SimMode.DEMO && tick - lastActive >= ATTRACT_TICKS;
      attract.set(tick, on ? 1 : 0);
      if (on === attracting) return;
      attracting = on;
      // The options fade and take no press while the title is a screensaver (ui.css), so the focus must not rest on one.
      if (on && dom.setup.contains(document.activeElement)) dom.launch.focus({ preventScroll: true, focusVisible: false });
    },
  };
}

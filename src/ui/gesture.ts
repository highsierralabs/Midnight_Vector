// Which keys launch. Amendment SS: only the keys that press a button, Enter and Space, because the title now holds
// options that the arrows and Tab move between, and a stray key must not start a run. Both grant activation, so audio
// starts on them. index.ts leaves them to an option when the focus is on one.

const LAUNCH_KEYS = new Set<string>(['Enter', 'NumpadEnter', 'Space']);

export function isLaunchKey(code: string, ctrl: boolean, alt: boolean, meta: boolean): boolean {
  if (ctrl || alt || meta) return false;
  return LAUNCH_KEYS.has(code);
}

/** src/input's steering and boost codes (keys.ts), which src/ui may not import: the keys that mean the ship. */
const SHIP_KEYS = new Set<string>(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowLeft', 'ArrowDown', 'ArrowRight', 'Space']);

/** In PLAY, a key meant for the ship hands a focused II back, so steering goes on and Space boosts (VI-game). Enter and Tab keep it. */
export function releasesMenuButton(code: string): boolean {
  return SHIP_KEYS.has(code);
}

/**
 * DI-95: the title takes a launch only once the game is running. The value is T10's html[data-mv-boot]: 'loading' from
 * before the app is fetched until the first frame, then 'running'. A page with no such attribute, such as dev/ui.html,
 * has no boot to wait for.
 */
export function bootReady(boot: string | null): boolean {
  return boot === null || boot === 'running';
}

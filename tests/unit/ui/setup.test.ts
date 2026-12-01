// Amendment SS: where an arrow key goes on the start screen (SS-A8). Index 0 is LAUNCH; then POV's three buttons, HUD's
// two, SCREEN's two and FULL SCREEN's two, in document order.
import { describe, expect, it } from 'vitest';
import { arrowTarget, type Box } from '../../../src/ui/setup';

const LAUNCH = 0, CHASE = 1, COCKPIT = 2, NOSE = 3, HUD_ON = 4, HUD_OFF = 5, CLEAN = 6, CRT = 7, FS_OFF = 8, FS_ON = 9;

function row(x0: number, y: number, n: number, w: number): Box[] {
  const out: Box[] = [];
  for (let i = 0; i < n; i++) out.push({ x: x0 + i * w, y, w: w - 4, h: 40 });
  return out;
}

/** A wide window: POV beside HUD, and SCREEN beside FULL SCREEN under them. LAUNCH is centred above. */
const WIDE: readonly Box[] = [
  { x: 800, y: 800, w: 320, h: 72 },
  ...row(560, 920, 3, 130), ...row(1120, 920, 2, 195),
  ...row(560, 970, 2, 195), ...row(1120, 970, 2, 195),
];
/** A narrow window: one row under another. */
const NARROW: readonly Box[] = [
  { x: 60, y: 320, w: 200, h: 45 },
  ...row(100, 380, 3, 66), ...row(100, 410, 2, 100), ...row(100, 440, 2, 100), ...row(100, 470, 2, 100),
];

describe('arrowTarget (SS-A8)', () => {
  it('down from LAUNCH is the first option, and up from the top row is LAUNCH', () => {
    expect(arrowTarget(WIDE, LAUNCH, 'ArrowDown')).toBe(CHASE);
    expect(arrowTarget(NARROW, LAUNCH, 'ArrowDown')).toBe(CHASE);
    for (const i of [CHASE, COCKPIT, NOSE, HUD_ON, HUD_OFF]) expect(arrowTarget(WIDE, i, 'ArrowUp'), String(i)).toBe(LAUNCH);
    for (const i of [CHASE, COCKPIT, NOSE]) expect(arrowTarget(NARROW, i, 'ArrowUp'), String(i)).toBe(LAUNCH);
    expect(arrowTarget(WIDE, LAUNCH, 'ArrowUp')).toBe(-1);
    expect(arrowTarget(WIDE, LAUNCH, 'ArrowLeft')).toBe(-1);
    expect(arrowTarget(WIDE, LAUNCH, 'ArrowRight')).toBe(-1);
  });

  it('on a wide window, right crosses from POV into HUD, and the row has two ends', () => {
    expect(arrowTarget(WIDE, CHASE, 'ArrowRight')).toBe(COCKPIT);
    expect(arrowTarget(WIDE, COCKPIT, 'ArrowRight')).toBe(NOSE);
    expect(arrowTarget(WIDE, NOSE, 'ArrowRight')).toBe(HUD_ON);
    expect(arrowTarget(WIDE, HUD_ON, 'ArrowRight')).toBe(HUD_OFF);
    expect(arrowTarget(WIDE, HUD_OFF, 'ArrowRight')).toBe(-1);
    expect(arrowTarget(WIDE, HUD_ON, 'ArrowLeft')).toBe(NOSE);
    expect(arrowTarget(WIDE, CHASE, 'ArrowLeft')).toBe(-1);
  });

  it('on a wide window, down goes to the row drawn below, not to the next row in the document', () => {
    expect(arrowTarget(WIDE, CHASE, 'ArrowDown')).toBe(CLEAN);
    expect(arrowTarget(WIDE, NOSE, 'ArrowDown')).toBe(CRT);
    expect(arrowTarget(WIDE, HUD_ON, 'ArrowDown')).toBe(FS_OFF);
    expect(arrowTarget(WIDE, HUD_OFF, 'ArrowDown')).toBe(FS_ON);
    expect(arrowTarget(WIDE, FS_ON, 'ArrowUp')).toBe(HUD_OFF);
    expect(arrowTarget(WIDE, CRT, 'ArrowDown')).toBe(-1);
  });

  it('on a narrow window, down walks the rows in order and right stays in the row', () => {
    expect(arrowTarget(NARROW, CHASE, 'ArrowDown')).toBe(HUD_ON);
    expect(arrowTarget(NARROW, HUD_ON, 'ArrowDown')).toBe(CLEAN);
    expect(arrowTarget(NARROW, CLEAN, 'ArrowDown')).toBe(FS_OFF);
    expect(arrowTarget(NARROW, FS_OFF, 'ArrowDown')).toBe(-1);
    expect(arrowTarget(NARROW, NOSE, 'ArrowRight')).toBe(-1);
    expect(arrowTarget(NARROW, HUD_OFF, 'ArrowUp')).toBe(NOSE);
  });

  it('a button that is not shown is never a target: FULL SCREEN where the browser has none', () => {
    const noFs = WIDE.map((b, i): Box => (i === FS_OFF || i === FS_ON ? { x: 0, y: 0, w: 0, h: 0 } : b));
    expect(arrowTarget(noFs, HUD_ON, 'ArrowDown')).toBe(CRT);
    expect(arrowTarget(noFs, CRT, 'ArrowRight')).toBe(-1);
    expect(arrowTarget(noFs, FS_OFF, 'ArrowUp')).toBe(-1);
    // A row that is not displayed reads as a 0 by 0 box at the page's corner, which is above everything else.
    expect(arrowTarget(noFs, LAUNCH, 'ArrowUp')).toBe(-1);
    expect(arrowTarget(noFs, CHASE, 'ArrowUp')).toBe(LAUNCH);
    const onlyLaunch = WIDE.map((b, i): Box => (i === LAUNCH ? b : { x: 0, y: 0, w: 0, h: 0 }));
    expect(arrowTarget(onlyLaunch, LAUNCH, 'ArrowDown')).toBe(-1);
  });

  it('any other key, and an index off the list, move nothing', () => {
    for (const code of ['Enter', 'Space', 'Tab', 'KeyA', 'Home', '']) expect(arrowTarget(WIDE, COCKPIT, code), code).toBe(-1);
    expect(arrowTarget(WIDE, 99, 'ArrowDown')).toBe(-1);
    expect(arrowTarget(WIDE, -1, 'ArrowDown')).toBe(-1);
  });
});

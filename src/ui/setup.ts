// Amendment SS: where an arrow key goes on the start screen. The option rows sit two side by side on a wide window and
// in one column on a narrow one, so the arrows follow what is on screen and not the order in the document. Pure, so it
// runs in Node: title.ts reads the buttons' boxes and asks here.

/** A button's box in CSS pixels. A button that is not shown has width or height 0. */
export interface Box { x: number; y: number; w: number; h: number }

/** Two centres within this of each other, across the direction of travel, are level: the same row, or equally far. */
const LEVEL_PX = 1;

/**
 * The index of the button an arrow key moves to from boxes[from], or -1 for no move. boxes[0] is LAUNCH and the rest are
 * the options in document order.
 * Left and right stay in the row: the nearest button on that side whose centre is level with this one's.
 * Up and down go to the nearest row on that side, and in it to the button nearest in x.
 * Down from LAUNCH is the first option, which is where reading starts, and not whichever happens to sit under its centre.
 */
export function arrowTarget(boxes: readonly Box[], from: number, code: string): number {
  const a = boxes[from];
  if (a === undefined || a.w <= 0 || a.h <= 0) return -1;
  const horizontal = code === 'ArrowLeft' || code === 'ArrowRight';
  if (!horizontal && code !== 'ArrowUp' && code !== 'ArrowDown') return -1;
  if (from === 0 && code === 'ArrowDown') {
    for (let i = 1; i < boxes.length; i++) {
      const b = boxes[i]!;
      if (b.w > 0 && b.h > 0) return i;
    }
    return -1;
  }
  const sign = code === 'ArrowLeft' || code === 'ArrowUp' ? -1 : 1;
  const ax = a.x + a.w / 2;
  const ay = a.y + a.h / 2;
  let best = -1;
  let bestMain = Infinity;
  let bestCross = Infinity;
  for (let i = 0; i < boxes.length; i++) {
    const b = boxes[i]!;
    if (i === from || b.w <= 0 || b.h <= 0) continue;
    const dx = b.x + b.w / 2 - ax;
    const dy = b.y + b.h / 2 - ay;
    const main = sign * (horizontal ? dx : dy);
    const cross = Math.abs(horizontal ? dy : dx);
    if (horizontal) {
      // The same row: centres level to within half the lower of the two heights.
      if (main <= LEVEL_PX || cross >= (a.h < b.h ? a.h : b.h) / 2) continue;
      if (main < bestMain) { best = i; bestMain = main; }
    } else {
      // Another row: its centre is past this button's edge.
      if (main < a.h / 2) continue;
      if (main < bestMain - LEVEL_PX || (main <= bestMain + LEVEL_PX && cross < bestCross)) {
        best = i;
        bestMain = main < bestMain ? main : bestMain;
        bestCross = cross;
      }
    }
  }
  return best;
}

/** Where the globe's info box goes, so that it is always fully on screen. */

export const TOOLTIP_W = 260;
const GAP = 16; // distance from the pointer
const EDGE = 8; // smallest margin to the screen edge
const ROOM = 290; // the tallest box (a long stale note, during a source outage) is about 280px

/**
 * Beside the pointer when it fits: right first, then left. A phone is too narrow for either, so
 * there the box is centred on the finger and kept inside the edges. It goes above the pointer when
 * there is no room below, and on a phone whenever it can, so the finger doesn't cover it.
 */
export function tooltipPlacement(x: number, y: number, vw: number, vh: number): { left: number; top: number; above: boolean } {
  const fitsRight = x + GAP + TOOLTIP_W + EDGE <= vw;
  const fitsLeft = x - GAP - TOOLTIP_W - EDGE >= 0;
  const beside = vw >= 768 && (fitsRight || fitsLeft);
  const left = beside ? (fitsRight ? x + GAP : x - GAP - TOOLTIP_W) : Math.max(EDGE, Math.min(x - TOOLTIP_W / 2, vw - TOOLTIP_W - EDGE));
  const roomAbove = y >= ROOM + GAP;
  const roomBelow = y + GAP + ROOM <= vh;
  const above = roomAbove && (!beside || !roomBelow);
  return { left, top: above ? y - GAP : y + GAP, above };
}

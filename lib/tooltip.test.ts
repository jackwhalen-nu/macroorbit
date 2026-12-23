import { describe, expect, test } from "vitest";
import { TOOLTIP_W, tooltipPlacement } from "./tooltip";

describe("info box placement", () => {
  test("never leaves the screen sideways, at any pointer position", () => {
    for (const vw of [320, 375, 430, 768, 1440])
      for (let x = 0; x <= vw; x += 5) {
        const { left } = tooltipPlacement(x, 400, vw, 812);
        expect(left, `x=${x} of ${vw}`).toBeGreaterThanOrEqual(8);
        expect(left + TOOLTIP_W, `x=${x} of ${vw}`).toBeLessThanOrEqual(vw - 8);
      }
  });
  test("computer: right of the pointer, left near the right edge", () => {
    expect(tooltipPlacement(500, 300, 1440, 900)).toEqual({ left: 516, top: 316, above: false });
    expect(tooltipPlacement(1300, 300, 1440, 900).left).toBe(1300 - 16 - TOOLTIP_W);
  });
  test("computer: moves above the pointer near the bottom", () => {
    expect(tooltipPlacement(500, 850, 1440, 900)).toMatchObject({ top: 834, above: true });
  });
  test("phone: a tall box always has room above or below", () => {
    for (let y = 0; y <= 812; y += 5) {
      const { top, above } = tooltipPlacement(180, y, 375, 812);
      expect(above ? top - 280 : 812 - (top + 280), `y=${y}`).toBeGreaterThanOrEqual(0);
    }
  });
  test("phone: above the finger, or below it near the top", () => {
    expect(tooltipPlacement(180, 450, 375, 812).above).toBe(true);
    expect(tooltipPlacement(180, 120, 375, 812)).toMatchObject({ top: 136, above: false });
  });
});

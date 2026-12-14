import { describe, expect, it } from "vitest";
import { fitInBox, inkBox, reduceShades, SIGNATURE_BOX } from "@/lib/signature";

const stroke = (...pts: [number, number][]) => ({ points: pts.map(([x, y]) => ({ x, y })) });

describe("signature crop", () => {
  it("is null when nothing was drawn", () => {
    expect(inkBox([], 340, 192)).toBeNull();
    expect(inkBox([stroke()], 340, 192)).toBeNull();
  });

  it("covers every stroke plus a small margin", () => {
    expect(inkBox([stroke([50, 60], [120, 90]), stroke([200, 40])], 340, 192)).toEqual({ x: 44, y: 34, width: 162, height: 62 });
  });

  it("stays inside the pad", () => {
    expect(inkBox([stroke([1, 2], [339, 191])], 340, 192)).toEqual({ x: 0, y: 0, width: 340, height: 192 });
  });

  it("keeps a single dot", () => {
    expect(inkBox([stroke([100, 100])], 340, 192)).toEqual({ x: 94, y: 94, width: 12, height: 12 });
  });
});

describe("signature size", () => {
  it("fits a wide signature to the box width and keeps its shape", () => {
    expect(fitInBox(720, 120, 3)).toEqual({ width: 360, height: 60 });
  });

  it("fits a tall phone signature to the box height", () => {
    expect(fitInBox(328, 180, 3)).toEqual({ width: 219, height: 120 });
  });

  it("never enlarges past the pad's own pixels", () => {
    expect(fitInBox(60, 20, 1)).toEqual({ width: 60, height: 20 });
    expect(fitInBox(60, 20, 2)).toEqual({ width: 120, height: 40 });
  });

  it("never goes over the box", () => {
    for (const [w, h, r] of [[340, 192, 3], [640, 192, 1], [900, 30, 2], [12, 12, 3]]) {
      const s = fitInBox(w, h, r);
      expect(s.width).toBeLessThanOrEqual(SIGNATURE_BOX.width);
      expect(s.height).toBeLessThanOrEqual(SIGNATURE_BOX.height);
    }
  });
});

describe("signature shades", () => {
  const px = (...rgb: number[]) => new Uint8ClampedArray([...rgb, 255]);

  it("keeps white white and ink ink", () => {
    const white = px(255, 255, 255);
    reduceShades(white);
    expect([...white]).toEqual([255, 255, 255, 255]);
    const ink = px(0x0d, 0x24, 0x42);
    reduceShades(ink);
    expect([...ink]).toEqual([0x0d, 0x24, 0x42, 255]);
  });

  it("snaps blends to a few shades of the pen colour", () => {
    const seen = new Set<string>();
    for (let v = 0; v <= 255; v += 5) {
      const p = px(v, v, v);
      reduceShades(p);
      seen.add(p.join(","));
    }
    expect(seen.size).toBe(4);
  });

  it("makes transparent pixels opaque", () => {
    const p = new Uint8ClampedArray([255, 255, 255, 0]);
    reduceShades(p);
    expect(p[3]).toBe(255);
  });
});

import { describe, expect, it } from "vitest";
import { BitArray, Code128Reader } from "@zxing/library";
import { CODE128_PATTERNS, code128Svg, code128Widths } from "../code128";

/** Decodes our bars with the same library the camera scanner uses, so the label is proven readable. */
function decode(text: string): string {
  const widths = code128Widths(text);
  const total = 20 + widths.reduce((a, b) => a + b, 0) + 20;
  const row = new BitArray(total);
  let x = 20, bar = true;
  for (const w of widths) {
    if (bar) for (let i = 0; i < w; i++) row.set(x + i);
    x += w;
    bar = !bar;
  }
  return new Code128Reader().decodeRow(0, row, new Map()).getText();
}

describe("Code 128 labels", () => {
  it("every symbol is 11 modules wide (stop is 13)", () => {
    CODE128_PATTERNS.forEach((p, i) => expect(p.split("").map(Number).reduce((a, b) => a + b, 0)).toBe(i === 106 ? 13 : 11));
  });
  it("an IMEI barcode reads back exactly", () => {
    for (const imei of ["354068530182830", "350000000000001", "862345678901234"]) expect(decode(imei)).toBe(imei);
  });
  it("mixed text and even digit runs read back", () => {
    for (const t of ["U-000123", "123456", "BPW 25999", "S24 8/128 BL"]) expect(decode(t)).toBe(t);
  });
  it("renders an SVG", () => {
    const svg = code128Svg("354068530182830");
    expect(svg.startsWith("<svg")).toBe(true);
    expect((svg.match(/<rect /g) ?? []).length).toBeGreaterThan(20);
  });
});

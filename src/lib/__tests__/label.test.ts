import { describe, expect, it } from "vitest";
import { LABEL_SIZES, barcodeSvgMm, labelDocument, labelHtml, labelLines, sizeOf, type LabelData } from "../label";

const phone: LabelData = { code: "354068530182830", title: "Galaxy S24", brand: "Samsung", storageGb: 128, ramGb: 8, color: "Blue", itemType: "used",
  grade: "A", battery: 91, warrantyMonths: 6, pricePaise: 4499900 };

describe("phone labels", () => {
  it("writes the shop's details in short lines", () => {
    expect(labelLines(phone)).toEqual({ title: "Samsung Galaxy S24", spec: "8/128GB · Blue", info: "2ND HAND · Gr A · Bat 91% · 6M warranty" });
    expect(labelLines({ ...phone, brand: "Apple", title: "iPhone 15 Pro", ramGb: null, storageGb: 1024, itemType: "new", warrantyMonths: null }))
      .toEqual({ title: "iPhone 15 Pro", spec: "1TB · Blue", info: "NEW · Brand warranty" });
  });
  it("prints the barcode text and the price only when wanted", () => {
    expect(labelHtml(phone, sizeOf("50x25"))).toContain("354068530182830");
    expect(labelHtml(phone, sizeOf("50x25"))).toContain("₹44,999");
    expect(labelHtml(phone, sizeOf("50x25"), false)).not.toContain("₹");
    expect(labelHtml({ ...phone, code: "U-000123" }, sizeOf("50x25"))).toContain("U-000123");
  });
  it("the barcode fits every label size with crisp bars", () => {
    for (const s of LABEL_SIZES) {
      const svg = barcodeSvgMm(phone.code, s.w - 4, 8);
      const width = Number(svg.match(/width="([\d.]+)mm"/)![1]);
      expect(width).toBeLessThanOrEqual(s.w - 4);
      expect(width).toBeGreaterThan(20);
    }
  });
  it("one label per page at the label size; unknown sizes fall back to 50 × 25", () => {
    const doc = labelDocument([phone, { ...phone, code: "U-000124" }], sizeOf("50x25"));
    expect(doc).toContain("@page { size: 50mm 25mm; margin: 0; }");
    expect((doc.match(/class="page"/g) ?? []).length).toBe(2);
    expect(sizeOf("nope").id).toBe("50x25");
  });
});

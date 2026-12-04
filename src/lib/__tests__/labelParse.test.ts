import { describe, expect, it } from "vitest";
import { parseLabel } from "../labelParse";

describe("shop label text", () => {
  it("reads the shop's own label format", () => {
    expect(parseLabel("S24 8/128 BL")).toEqual({ brand: "Samsung", model: "Galaxy S24", ramGb: 8, storageGb: 128, color: "Blue" });
  });
  it("reads iPhones written the short way", () => {
    expect(parseLabel("IP 13 PM 256 GD")).toEqual({ brand: "Apple", model: "iPhone 13 Pro Max", storageGb: 256, color: "Gold" });
    expect(parseLabel("13PM 128 BLK")).toEqual({ brand: "Apple", model: "iPhone 13 Pro Max", storageGb: 128, color: "Black" });
    expect(parseLabel("iphone 15 pro 1tb nt")).toEqual({ brand: "Apple", model: "iPhone 15 Pro", storageGb: 1024, color: "Natural Titanium" });
  });
  it("reads other brands and fused suffixes", () => {
    expect(parseLabel("S24FE 8/256 GRY")).toMatchObject({ brand: "Samsung", model: "Galaxy S24 FE", ramGb: 8, storageGb: 256, color: "Grey" });
    expect(parseLabel("Redmi Note 13 8+256 Black")).toMatchObject({ brand: "Xiaomi", model: "Redmi Note 13", ramGb: 8, storageGb: 256, color: "Black" });
    expect(parseLabel("Vivo Y28 6/128 GR")).toMatchObject({ brand: "Vivo", model: "Y28", storageGb: 128, color: "Green" });
    expect(parseLabel("OnePlus Nord CE4 8/128")).toMatchObject({ brand: "OnePlus", model: "Nord CE4", ramGb: 8, storageGb: 128 });
  });
  it("leaves out what it cannot tell", () => {
    expect(parseLabel("")).toEqual({});
    expect(parseLabel("Phone")).toEqual({ model: "Phone" });
  });
});

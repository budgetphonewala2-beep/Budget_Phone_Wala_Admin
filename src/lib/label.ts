import { code128Widths } from "./code128";

/**
 * Phone labels printed from the admin on the shop's label printer (any printer Windows/Chrome can print to).
 * The barcode holds the IMEI, or the shop code U-000123 for a phone without one; the text lines are for people.
 */
export type LabelData = {
  code: string; title: string; brand?: string; storageGb?: number | null; ramGb?: number | null; color?: string; itemType?: string;
  grade?: string | null; battery?: number | null; warrantyMonths?: number | null; pricePaise?: number | null;
};
export type LabelSize = { id: string; label: string; w: number; h: number };
export type LabelSettings = { sizeId: string; autoPrint: boolean; showPrice?: boolean };

export const LABEL_SIZES: LabelSize[] = [
  { id: "50x25", label: "50 × 25 mm", w: 50, h: 25 }, { id: "38x25", label: "38 × 25 mm", w: 38, h: 25 },
  { id: "40x30", label: "40 × 30 mm", w: 40, h: 30 }, { id: "50x30", label: "50 × 30 mm", w: 50, h: 30 },
  { id: "58x40", label: "58 × 40 mm", w: 58, h: 40 }, { id: "75x50", label: "75 × 50 mm", w: 75, h: 50 },
];
export const DEFAULT_LABEL_SETTINGS: LabelSettings = { sizeId: "50x25", autoPrint: true, showPrice: true };
export const sizeOf = (id: string): LabelSize => LABEL_SIZES.find((s) => s.id === id) ?? LABEL_SIZES[0];

const KEY = "bpw.label.settings";
const DEVICES = "bpw.devices";
export function loadLabelSettings(): LabelSettings {
  try { return { ...DEFAULT_LABEL_SETTINGS, ...(JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<LabelSettings>) }; } catch { return DEFAULT_LABEL_SETTINGS; }
}
export function saveLabelSettings(s: LabelSettings) { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* private window */ } }

/** When the label printer and the scanner were last checked on this computer (shown on the Scan page). */
export type DeviceStatus = { printerOkAt?: string; scannerOkAt?: string; scannerSample?: string };
export function loadDevices(): DeviceStatus {
  try { return JSON.parse(localStorage.getItem(DEVICES) ?? "{}") as DeviceStatus; } catch { return {}; }
}
export function saveDevices(d: DeviceStatus) { try { localStorage.setItem(DEVICES, JSON.stringify({ ...loadDevices(), ...d })); } catch { /* private window */ } }

const esc = (s: unknown) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const rupees = (p: number) => "₹" + Math.round(p / 100).toLocaleString("en-IN");

/** The three text lines, written out so a customer understands them (the shop's own labels say "S24 8/128 BL"). */
export function labelLines(d: LabelData): { title: string; spec: string; info: string } {
  const brand = d.brand ?? "";
  const storage = d.storageGb ? (d.storageGb >= 1024 ? `${d.storageGb / 1024}TB` : `${d.storageGb}GB`) : "";
  const mem = d.ramGb && storage ? `${d.ramGb}/${storage}` : storage;
  const title = (brand && brand !== "Apple" && !d.title.toLowerCase().startsWith(brand.toLowerCase()) ? `${brand} ${d.title}` : d.title).trim();
  const spec = [mem, d.color].filter(Boolean).join(" · ");
  const info = d.itemType === "new"
    ? ["NEW", d.warrantyMonths ? `${d.warrantyMonths}M shop warranty` : "Brand warranty"].join(" · ")
    : ["2ND HAND", d.grade ? `Gr ${d.grade}` : "", d.battery ? `Bat ${d.battery}%` : "", d.warrantyMonths ? `${d.warrantyMonths}M warranty` : "No warranty"].filter(Boolean).join(" · ");
  return { title, spec, info };
}

/** The barcode as SVG in millimetres. Bars are whole multiples of the printer dot (203 dpi = 8 dots/mm) so they print crisp. */
export function barcodeSvgMm(text: string, maxWidthMm: number, heightMm: number): string {
  const widths = code128Widths(text);
  const modules = widths.reduce((a, b) => a + b, 0) + 20;
  const unit = [0.375, 0.25, 0.1875].find((m) => modules * m <= maxWidthMm) ?? maxWidthMm / modules;
  let x = 10 * unit, bar = true, rects = "";
  for (const w of widths) {
    if (bar) rects += `<rect x="${x.toFixed(4)}" y="0" width="${(w * unit).toFixed(4)}" height="${heightMm}"/>`;
    x += w * unit;
    bar = !bar;
  }
  const width = modules * unit;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width.toFixed(3)}mm" height="${heightMm}mm" viewBox="0 0 ${width.toFixed(4)} ${heightMm}" shape-rendering="crispEdges"><g fill="#000">${rects}</g></svg>`;
}

/** One label's HTML (also used for the on-screen preview). */
export function labelHtml(d: LabelData, size: LabelSize, showPrice = true): string {
  const { title, spec, info } = labelLines(d);
  const pad = 1.5;
  const small = size.h <= 25;
  const barH = Math.max(6, Math.min(14, size.h * 0.32));
  return `<div class="lbl" style="width:${size.w}mm;height:${size.h}mm;padding:${pad}mm ${pad + 0.5}mm;box-sizing:border-box;display:flex;flex-direction:column;justify-content:space-between;font-family:Arial,Helvetica,sans-serif;color:#000;background:#fff;overflow:hidden">
  <div style="font-weight:700;font-size:${small ? 8.5 : 11}pt;line-height:1.05;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(title)}</div>
  <div style="font-size:${small ? 6.5 : 8}pt;line-height:1.1;white-space:nowrap;overflow:hidden">${esc(spec)}</div>
  <div style="font-size:${small ? 5.5 : 7}pt;line-height:1.1;white-space:nowrap;overflow:hidden">${esc(info)}</div>
  <div style="display:flex;justify-content:center">${barcodeSvgMm(d.code, size.w - 2 * pad - 1, barH)}</div>
  <div style="display:flex;justify-content:space-between;align-items:flex-end;font-size:${small ? 6.5 : 8}pt;line-height:1">
    <span style="font-family:'Courier New',monospace;letter-spacing:0.3px">${esc(d.code)}</span>
    ${showPrice && d.pricePaise ? `<span style="font-weight:700;font-size:${small ? 8.5 : 11}pt">${esc(rupees(d.pricePaise))}</span>` : `<span style="font-size:${small ? 5.5 : 7}pt">BudgetPhonewala</span>`}
  </div>
</div>`;
}

/** A printable page per label, each page exactly the label size so the printer feeds one label per phone. */
export function labelDocument(labels: LabelData[], size: LabelSize, showPrice = true): string {
  return `<!doctype html><html><head><meta charset="utf-8"><title>Labels</title><style>
@page { size: ${size.w}mm ${size.h}mm; margin: 0; }
html, body { margin: 0; padding: 0; background: #fff; }
.page { width: ${size.w}mm; height: ${size.h}mm; page-break-after: always; break-after: page; overflow: hidden; }
.page:last-child { page-break-after: auto; break-after: auto; }
* { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
</style></head><body>${labels.map((l) => `<div class="page">${labelHtml(l, size, showPrice)}</div>`).join("")}</body></html>`;
}

/** Prints through Chrome's print dialog, or straight to the default printer when Chrome runs with --kiosk-printing. */
export function printLabels(labels: LabelData[], size: LabelSize = sizeOf(loadLabelSettings().sizeId), showPrice = loadLabelSettings().showPrice !== false): void {
  const frame = document.createElement("iframe");
  frame.setAttribute("aria-hidden", "true");
  frame.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden";
  document.body.appendChild(frame);
  const doc = frame.contentDocument!;
  doc.open();
  doc.write(labelDocument(labels, size, showPrice));
  doc.close();
  const go = () => {
    frame.contentWindow?.focus();
    frame.contentWindow?.print();
    setTimeout(() => frame.remove(), 60_000);
  };
  if (doc.readyState === "complete") setTimeout(go, 50); else frame.onload = () => setTimeout(go, 50);
}

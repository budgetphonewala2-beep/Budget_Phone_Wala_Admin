"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Guard } from "@/components/shell";
import { Btn, Card, Notice } from "@/components/ui";
import {
  LABEL_SIZES, labelHtml, loadDevices, loadLabelSettings, printLabels, saveDevices, saveLabelSettings, sizeOf,
  type DeviceStatus, type LabelData, type LabelSettings,
} from "@/lib/label";

const SAMPLE: LabelData = { code: "354068530182830", title: "Galaxy S24", brand: "Samsung", storageGb: 128, ramGb: 8, color: "Blue", itemType: "used",
  grade: "A", battery: 92, warrantyMonths: 6, pricePaise: 2499900 };
const ago = (iso?: string) => (iso ? new Date(iso).toLocaleString("en-IN", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }) : "");

function Body() {
  const [settings, setSettings] = useState<LabelSettings>(() => (typeof window === "undefined" ? { sizeId: "50x25", autoPrint: true, showPrice: true } : loadLabelSettings()));
  const [dev, setDev] = useState<DeviceStatus>(() => (typeof window === "undefined" ? {} : loadDevices()));
  const [scan, setScan] = useState("");
  const [scanResult, setScanResult] = useState<{ ok: boolean; text: string } | null>(null);
  const [asked, setAsked] = useState(false);
  const keyTimes = useRef<number[]>([]);
  const scanRef = useRef<HTMLInputElement>(null);

  useEffect(() => { scanRef.current?.focus(); }, []);
  const change = (s: LabelSettings) => { setSettings(s); saveLabelSettings(s); };
  const size = sizeOf(settings.sizeId);

  function finishScan() {
    const t = keyTimes.current;
    const value = scan.trim();
    keyTimes.current = [];
    setScan("");
    if (!value) return;
    const gaps = t.slice(1).map((x, i) => x - t[i]);
    const avg = gaps.length ? gaps.reduce((a, b) => a + b, 0) / gaps.length : 999;
    // a scanner "types" a whole barcode in well under a second; a person needs far longer between keys
    if (value.length >= 6 && avg < 45) {
      const now = new Date().toISOString();
      saveDevices({ scannerOkAt: now, scannerSample: value });
      setDev(loadDevices());
      setScanResult({ ok: true, text: `Scanner working. It read “${value}” and pressed Enter by itself.` });
    } else {
      setScanResult({ ok: false, text: `That looked like typing (“${value}”). Point the scanner at a barcode and scan it.` });
    }
  }

  function testPrint() {
    printLabels([SAMPLE], size, settings.showPrice !== false);
    setAsked(true);
  }
  function printerOk(ok: boolean) {
    setAsked(false);
    if (ok) { saveDevices({ printerOkAt: new Date().toISOString() }); setDev(loadDevices()); }
  }

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Printer &amp; scanner</h1>
        <p className="text-sm text-neutral-500">Check both machines in one minute. This is saved on this computer.</p>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <div className={`rounded-2xl border p-4 ${dev.printerOkAt ? "border-green-200 bg-green-50" : "border-amber-200 bg-amber-50"}`}>
          <div className="text-sm font-semibold">{dev.printerOkAt ? "✓ Label printer OK" : "Label printer not checked"}</div>
          <div className="text-xs text-neutral-600">{dev.printerOkAt ? `Last test print ${ago(dev.printerOkAt)}` : "Do a test print below"}</div>
        </div>
        <div className={`rounded-2xl border p-4 ${dev.scannerOkAt ? "border-green-200 bg-green-50" : "border-amber-200 bg-amber-50"}`}>
          <div className="text-sm font-semibold">{dev.scannerOkAt ? "✓ Scanner OK" : "Scanner not checked"}</div>
          <div className="text-xs text-neutral-600">{dev.scannerOkAt ? `Last scan ${ago(dev.scannerOkAt)}` : "Scan any barcode below"}</div>
        </div>
      </div>

      <Card title="1. Scanner">
        <p className="mb-2 text-sm text-neutral-600">Plug the scanner into this computer, click the box, and scan any barcode (a phone label or a phone box).</p>
        <form onSubmit={(e) => { e.preventDefault(); finishScan(); }}>
          <input ref={scanRef} value={scan} autoComplete="off" aria-label="Scanner test"
            onChange={(e) => { keyTimes.current.push(performance.now()); setScan(e.target.value); }}
            placeholder="Scan here…" className="w-full rounded-xl border-2 border-neutral-300 px-4 py-3 font-mono text-lg outline-none focus:border-[#D7263D]" />
        </form>
        {scanResult && <div className="mt-2"><Notice kind={scanResult.ok ? "ok" : "error"}>{scanResult.text}</Notice></div>}
        <details className="mt-2 text-sm text-neutral-600">
          <summary className="cursor-pointer font-semibold">Scanner not working?</summary>
          <ul className="mt-1 list-disc space-y-1 pl-5">
            <li>Nothing appears: unplug and plug the USB again, then click inside the box before scanning.</li>
            <li>Number appears but nothing happens: the scanner is not sending Enter. Scan the “Add Enter / CR suffix” barcode in the scanner&apos;s manual.</li>
            <li>Wrong letters appear: set the computer keyboard to English (US).</li>
          </ul>
        </details>
      </Card>

      <Card title="2. Label printer">
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="text-sm"><span className="mb-1 block font-semibold">Label size</span>
            <select className="min-h-11 w-full rounded-xl border border-neutral-300 bg-white px-3" value={settings.sizeId} onChange={(e) => change({ ...settings, sizeId: e.target.value })}>
              {LABEL_SIZES.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
            </select>
          </label>
          <div className="space-y-2 text-sm">
            <label className="flex items-center gap-2"><input type="checkbox" className="h-5 w-5" checked={settings.showPrice !== false} onChange={(e) => change({ ...settings, showPrice: e.target.checked })} />Print the price on the label</label>
            <label className="flex items-center gap-2"><input type="checkbox" className="h-5 w-5" checked={settings.autoPrint} onChange={(e) => change({ ...settings, autoPrint: e.target.checked })} />Print automatically when a phone is saved</label>
          </div>
        </div>
        <div className="mt-4">
          <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-neutral-500">Preview (actual size {size.label})</div>
          <div className="inline-block rounded-lg border border-dashed border-neutral-400 bg-white p-2">
            <div style={{ transform: "scale(2)", transformOrigin: "top left", width: `${size.w * 2}mm`, height: `${size.h * 2}mm` }}
              dangerouslySetInnerHTML={{ __html: labelHtml(SAMPLE, size, settings.showPrice !== false) }} />
          </div>
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <Btn onClick={testPrint}>Print a test label</Btn>
          {asked && (
            <span className="flex flex-wrap items-center gap-2 text-sm">
              Did one clear label come out?
              <Btn onClick={() => printerOk(true)}>Yes, printed fine</Btn>
              <Btn kind="ghost" onClick={() => printerOk(false)}>No</Btn>
            </span>
          )}
        </div>
        <details className="mt-3 text-sm text-neutral-600" open={!dev.printerOkAt}>
          <summary className="cursor-pointer font-semibold">First-time printer setup (5 minutes)</summary>
          <ol className="mt-1 list-decimal space-y-1 pl-5">
            <li>Install the printer&apos;s Windows driver (from its CD or the brand&apos;s website) and switch it on. It must appear in Windows Settings › Printers.</li>
            <li>In Windows Settings › Printers › your label printer › Printing preferences, set the paper/label size to the same size as above (for example 50 × 25 mm).</li>
            <li>Press “Print a test label”. In Chrome&apos;s print window choose the label printer, Margins: None, Scale: 100, and untick “Headers and footers”. Chrome remembers this.</li>
            <li>To print without the print window: make the label printer the Windows default printer and start Chrome with <code className="rounded bg-neutral-100 px-1">--kiosk-printing</code> (right-click the Chrome shortcut › Properties › Target, add it at the end).</li>
          </ol>
          <p className="mt-2">If nothing prints: check the printer is on, has labels, and shows no red light; then check the Windows print queue. A browser cannot see printers directly, so this test print is how we check the connection.</p>
        </details>
      </Card>

      <Card title="3. Ready">
        <p className="text-sm text-neutral-600">Go to <Link className="font-semibold text-[#D7263D] underline" href="/scan">Scan</Link>: type the phone&apos;s details and press Enter (label prints), stick the label on the phone, then later scan the label, add 2 photos and press Enter to put it live.</p>
      </Card>
    </div>
  );
}

export default function DevicesPage() {
  return <Guard perm="products.read|inventory.read"><Body /></Guard>;
}

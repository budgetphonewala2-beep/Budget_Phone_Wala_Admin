"use client";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Guard, usePerms } from "@/components/shell";
import { Badge, Btn, MAX_PHOTOS, MIN_PHOTOS, Notice, OtherNumber, TypeBadge, WARRANTY_CHOICES, inputCls, statusTone, type ItemType } from "@/components/ui";
import { errText, rpc, type Row } from "@/lib/data";
import { supabaseBrowser } from "@/lib/supabase/client";
import { label, rupees, toPaise } from "@/lib/format";
import { parseLabel } from "@/lib/labelParse";
import { LABEL_SIZES, loadDevices, loadLabelSettings, printLabels, saveLabelSettings, sizeOf, type DeviceStatus, type LabelData, type LabelSettings } from "@/lib/label";
import { uploadProductPhoto } from "@/lib/photos";
import { CameraScan } from "@/components/camera-scan";

type ScanResult = Row & { ok: boolean; noImei?: boolean; found?: boolean; known?: boolean; imei?: string; luhn_ok?: boolean; reason?: string; unit?: Row; suggestion?: Row | null; store_sale?: Row | null; order?: Row | null };
type Draft = {
  type: ItemType; brand: string; model: string; storage: string; ram: string; color: string; network: string;
  price: string; cost: string; grade: string; battery: string; warranty: string; hasBox: boolean; hasBill: boolean; defects: string;
};
type LogItem = { at: string; imei: string; text: string; tone: "green" | "amber" | "red" | "blue" };

const STORAGE = [["64", "64"], ["128", "128"], ["256", "256"], ["512", "512"], ["1024", "1TB"]];
const RAM = [["", "?"], ["4", "4"], ["6", "6"], ["8", "8"], ["12", "12"], ["16", "16"]];
const GRADES = [["A+", "Like new"], ["A", "Very good"], ["B", "Good"], ["C", "Fair"]];
const PAY = [["cash", "Cash"], ["upi", "UPI"], ["card", "Card"], ["emi", "EMI / finance"], ["other", "Other"]];
async function fetchNoImei(): Promise<Row[]> {
  const { data } = await supabaseBrowser().from("admin_inventory_units")
    .select("id,unit_code,brand,model_name,storage_gb,ram_gb,color,selling_price_paise,status,created_at")
    .is("imei", null).not("status", "in", "(sold,archived)").order("created_at", { ascending: false }).limit(1000);
  return (data ?? []) as Row[];
}
/** The barcode a phone's label carries: its IMEI, or its unit code when it has none (or the IMEI is hidden from this staff member). */
const barcodeOf = (u: Row) => (u.imei && !String(u.imei).includes("*") ? String(u.imei) : String(u.unit_code));
const labelOfUnit = (u: Row): LabelData => ({
  code: barcodeOf(u), title: String(u.model_name), brand: String(u.brand ?? ""), storageGb: Number(u.storage_gb) || null,
  ramGb: Number(u.ram_gb) || null, color: String(u.color ?? ""), itemType: String(u.item_type ?? "used"), grade: String(u.condition_grade ?? ""),
  battery: Number(u.battery_health_pct) || null, warrantyMonths: Number(u.warranty_months_override) || null, pricePaise: Number(u.selling_price_paise) || null,
});
const rs = (p: unknown) => (p == null || p === "" ? "" : String(Math.round(Number(p) / 100)));

function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" aria-pressed={on} onClick={onClick}
      className={`min-h-10 rounded-lg border-2 px-3 text-sm font-semibold transition ${on ? "border-[#D7263D] bg-red-50 text-[#D7263D]" : "border-neutral-200 bg-white text-neutral-800 hover:border-neutral-300"}`}>
      {children}
    </button>
  );
}

function Body() {
  const perms = usePerms();
  const scanRef = useRef<HTMLInputElement>(null);
  const priceRef = useRef<HTMLInputElement>(null);
  const labelRef = useRef<HTMLInputElement>(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<ScanResult | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [labelText, setLabelText] = useState("");
  const [editing, setEditing] = useState(false);
  const [sell, setSell] = useState<{ price: string; pay: string; name: string; phone: string; note: string } | null>(null);
  const [msg, setMsg] = useState<{ kind: "error" | "ok" | "info"; text: string } | null>(null);
  const [log, setLog] = useState<LogItem[]>([]);
  const [brands, setBrands] = useState<string[]>([]);
  const [publish] = useState(false); // phones go live after their photos, not straight from the scan
  // phones listed before scanning existed have no IMEI; a scan can be attached to one of them
  const [noImei, setNoImei] = useState<Row[] | null>(null);
  const [attachQ, setAttachQ] = useState("");
  const [labels, setLabels] = useState<LabelSettings>(() => (typeof window === "undefined" ? { sizeId: "50x25", autoPrint: true } : loadLabelSettings()));
  const [lastLabel, setLastLabel] = useState<LabelData | null>(null);
  const [shots, setShots] = useState<File[]>([]);
  const [camera, setCamera] = useState(false);
  const [devices] = useState<DeviceStatus>(() => (typeof window === "undefined" ? {} : loadDevices()));
  const changeLabels = (next: LabelSettings) => { setLabels(next); saveLabelSettings(next); };
  const print = (d: LabelData) => printLabels([d], sizeOf(labels.sizeId));

  const loadNoImei = useCallback(async () => setNoImei(await fetchNoImei()), []);
  useEffect(() => { fetchNoImei().then(setNoImei); }, []);

  async function attach(u: Row) {
    if (!res?.imei) return;
    if (!window.confirm(`Attach IMEI ${res.imei} to ${String(u.brand)} ${String(u.model_name)} (${String(u.unit_code)})?`)) return;
    setBusy(true); setMsg(null);
    try {
      const cost = draft?.cost ? toPaise(draft.cost) : null;
      await rpc("admin_attach_imei", { p_unit: u.id, p_imei: res.imei, p_cost_paise: cost });
      addLog(res.imei, `IMEI attached to ${String(u.brand)} ${String(u.model_name)}`, "green");
      setMsg({ kind: "ok", text: `IMEI attached to ${String(u.brand)} ${String(u.model_name)}. Scanning it now opens this phone, and its model is learned.` });
      setDraft(null); setRes(null); setAttachQ("");
      await loadNoImei();
    } catch (e) {
      setMsg({ kind: "error", text: errText(e) });
    } finally {
      setBusy(false);
      focusScan();
    }
  }

  useEffect(() => {
    supabaseBrowser().from("brands").select("name").order("name").then(({ data }) => setBrands((data ?? []).map((b) => String(b.name))));
  }, []);

  const focusScan = useCallback(() => setTimeout(() => scanRef.current?.focus(), 30), []);
  useEffect(() => { focusScan(); }, [focusScan]);

  const addLog = (imei: string, text: string, tone: LogItem["tone"]) =>
    setLog((l) => [{ at: new Date().toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" }), imei, text, tone }, ...l].slice(0, 30));

  async function scan(raw: string) {
    const c = raw.trim();
    if (!c) return;
    setBusy(true); setMsg(null); setSell(null); setEditing(false); setLabelText(""); setShots([]);
    try {
      const r = await rpc<ScanResult>("admin_scan_imei", { p_code: c });
      setRes(r);
      if (!r.ok) { setDraft(null); addLog(c, r.reason ?? "Not an IMEI", "red"); focusScan(); return; }
      if (r.found) {
        setDraft(null);
        const u = r.unit ?? {};
        addLog(c, `${u.brand} ${u.model_name} · ${label(String(u.status))}`, u.status === "sold" ? "blue" : "green");
        focusScan();
        return;
      }
      const s = r.suggestion ?? {};
      setDraft({
        type: s.item_type === "new" ? "new" : "used", brand: String(s.brand ?? ""), model: String(s.model_name ?? ""),
        storage: s.storage_gb ? String(s.storage_gb) : "128", ram: s.ram_gb ? String(s.ram_gb) : "", color: String(s.color ?? ""),
        network: String(s.network ?? "5G"), price: rs(s.price_paise), cost: "", grade: String(s.grade ?? "A"), battery: "",
        warranty: s.warranty_months ? String(s.warranty_months) : "", hasBox: false, hasBill: false, defects: "",
      });
      setEditing(!r.known);
      addLog(c, r.known ? `New stock: ${s.brand} ${s.model_name}` : "New model: fill once", "amber");
      setTimeout(() => (r.known ? priceRef.current : labelRef.current)?.focus(), 40);
    } catch (e) {
      setMsg({ kind: "error", text: errText(e) });
      focusScan();
    } finally {
      setBusy(false);
      setCode("");
    }
  }

  /** A phone without an IMEI barcode: fill the details; its label carries the unit code. */
  function startNoImei() {
    setMsg(null); setSell(null); setShots([]); setLabelText("");
    setRes({ ok: true, found: false, known: false, imei: "", noImei: true } as ScanResult);
    setDraft({ type: "used", brand: "", model: "", storage: "128", ram: "", color: "", network: "5G", price: "", cost: "", grade: "A",
      battery: "", warranty: "", hasBox: false, hasBill: false, defects: "" });
    setEditing(true);
    setTimeout(() => labelRef.current?.focus(), 40);
  }

  /** Second scan: upload the photos, then put the phone live in the app. */
  async function goLive(u: Row) {
    const have = Number(u.photos) || 0;
    if (have + shots.length < MIN_PHOTOS) return setMsg({ kind: "error", text: `Add ${MIN_PHOTOS - have} more photo${MIN_PHOTOS - have === 1 ? "" : "s"} (front and back).` });
    setBusy(true); setMsg(null);
    const db = supabaseBrowser();
    try {
      for (let i = 0; i < shots.length; i++) {
        setMsg({ kind: "info", text: `Uploading photo ${i + 1} of ${shots.length}…` });
        const ph = await uploadProductPhoto(db, String(u.model_id), shots[i]);
        const ins = await db.from("product_images").insert({ model_id: u.model_id, ...ph, sort_order: have + i + 1, is_primary: have === 0 && i === 0, alt: String(u.model_name) });
        if (ins.error) throw ins.error;
      }
      // staff who may add phones but not publish save the photos; the owner then puts the phone live
      const canLive = perms.has("products.publish");
      if (canLive) await rpc("admin_go_live", { p_unit: u.id });
      addLog(String(res?.imei ?? u.unit_code), `${canLive ? "Live in the app" : "Photos saved"}: ${String(u.brand)} ${String(u.model_name)}`, "green");
      setShots([]);
      await scan(barcodeOf(u));
      setMsg({ kind: "ok", text: canLive ? `${String(u.brand)} ${String(u.model_name)} is live in the app.` : "Photos saved. The owner will put this phone live." });
    } catch (e) {
      setMsg({ kind: "error", text: errText(e) });
    } finally {
      setBusy(false);
      focusScan();
    }
  }

  function applyLabel(t: string) {
    setLabelText(t);
    const p = parseLabel(t);
    setDraft((d) => d && ({
      ...d, brand: p.brand ?? d.brand, model: p.model ?? d.model, ram: p.ramGb ? String(p.ramGb) : d.ram,
      storage: p.storageGb ? String(p.storageGb) : d.storage, color: p.color ?? d.color,
    }));
  }

  async function quickAdd() {
    if (!draft || !res || (!res.imei && !res.noImei)) return;
    const price = toPaise(draft.price);
    if (!draft.brand.trim()) return setMsg({ kind: "error", text: "Choose the brand." });
    if (draft.model.trim().length < 2) return setMsg({ kind: "error", text: "Type the model, for example Galaxy S24." });
    if (draft.color.trim().length < 2) return setMsg({ kind: "error", text: "Choose the colour." });
    if (price == null || Number.isNaN(price) || price <= 0) return setMsg({ kind: "error", text: "Type the selling price." });
    setBusy(true); setMsg(null);
    try {
      const r = await rpc<Row>("admin_quick_add_phone", { p: {
        imei: res.imei || "", item_type: draft.type, brand_name: draft.brand.trim(), model_name: draft.model.trim(), storage_gb: Number(draft.storage),
        ram_gb: draft.ram ? Number(draft.ram) : null, color: draft.color.trim(), network: draft.network, price_paise: price,
        cost_paise: draft.cost ? toPaise(draft.cost) : null, grade: draft.grade, battery: draft.battery ? Number(draft.battery) : null,
        warranty_months: draft.warranty ? Number(draft.warranty) : null, has_box: draft.hasBox, has_bill: draft.hasBill, defects: draft.defects,
        publish,
      } });
      const lbl: LabelData = {
        code: res.imei || String(r.unit_code), title: draft.model.trim(), brand: draft.brand.trim(), storageGb: Number(draft.storage), ramGb: draft.ram ? Number(draft.ram) : null,
        color: draft.color.trim(), itemType: draft.type, grade: draft.grade, battery: draft.battery ? Number(draft.battery) : null,
        warrantyMonths: draft.warranty ? Number(draft.warranty) : null, pricePaise: price,
      };
      setLastLabel(lbl);
      if (labels.autoPrint) print(lbl);
      let live = Boolean(r.published);
      if (shots.length > 0) {
        const db = supabaseBrowser();
        for (let i = 0; i < shots.length; i++) {
          setMsg({ kind: "info", text: `Uploading photo ${i + 1} of ${shots.length}…` });
          const ph = await uploadProductPhoto(db, String(r.model_id), shots[i]);
          const ins = await db.from("product_images").insert({ model_id: r.model_id, ...ph, sort_order: i + 1, is_primary: i === 0, alt: draft.model.trim() });
          if (ins.error) throw ins.error;
        }
        if (shots.length >= MIN_PHOTOS && perms.has("products.publish")) {
          await rpc("admin_go_live", { p_unit: r.unit_id });
          live = true;
        }
        setShots([]);
      }
      addLog(res.imei || String(r.unit_code), `Added ${draft.brand} ${draft.model} · ₹${draft.price} (${String(r.unit_code)})`, "green");
      setMsg({ kind: "ok", text: `Added ${draft.brand} ${draft.model} as ${String(r.unit_code)}.${labels.autoPrint ? " Label sent to the printer." : ""} ${live ? "It is live in the app." : perms.has("products.publish") ? "Add 2 photos (scan its label) to put it live." : "The owner will put it live."}` });
      setRes({ ...res, added_model: r.model_id } as ScanResult);
      setDraft(null);
      if (!brands.some((b) => b.toLowerCase() === draft.brand.trim().toLowerCase())) setBrands([...brands, draft.brand.trim()].sort());
    } catch (e) {
      setMsg({ kind: "error", text: errText(e) });
    } finally {
      setBusy(false);
      focusScan();
    }
  }

  async function recordSale() {
    const u = res?.unit;
    if (!u || !sell) return;
    const price = toPaise(sell.price);
    if (price == null || Number.isNaN(price) || price <= 0) return setMsg({ kind: "error", text: "Type the sale price." });
    setBusy(true); setMsg(null);
    try {
      await rpc("admin_record_store_sale", { p_unit: u.id, p_price_paise: price, p_payment: sell.pay, p_customer_name: sell.name, p_customer_phone: sell.phone, p_note: sell.note });
      addLog(String(res?.imei), `Sold ${u.brand} ${u.model_name} for ₹${sell.price}`, "blue");
      setMsg({ kind: "ok", text: `Sale saved: ${u.brand} ${u.model_name} for ₹${sell.price}. It is removed from the app.` });
      setSell(null);
      await scan(String(res?.imei ?? ""));
    } catch (e) {
      setMsg({ kind: "error", text: errText(e) });
    } finally {
      setBusy(false);
      focusScan();
    }
  }

  async function voidSale() {
    const sale = res?.store_sale;
    if (!sale) return;
    const reason = window.prompt("Why are you cancelling this shop sale? (kept in the history)");
    if (!reason || reason.trim().length < 3) return;
    try {
      await rpc("admin_void_store_sale", { p_sale: sale.id, p_reason: reason.trim() });
      setMsg({ kind: "ok", text: "Sale cancelled. The phone is back in stock (hidden until you make it available)." });
      await scan(String(res?.imei ?? ""));
    } catch (e) {
      setMsg({ kind: "error", text: errText(e) });
    }
  }

  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setDraft((d) => (d ? { ...d, [k]: v } : d));
  const u = res?.found ? res.unit ?? null : null;
  const sellable = u && !["sold", "reserved"].includes(String(u.status));

  return (
    <div className="mx-auto max-w-3xl">
      <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-bold tracking-tight">Scan</h1>
        <Link href="/devices" className="flex flex-wrap gap-1.5 text-xs font-semibold" title="Check the printer and scanner">
          <span className={`rounded-full px-2.5 py-1 ${devices.printerOkAt ? "bg-green-100 text-green-800" : "bg-amber-100 text-amber-800"}`}>{devices.printerOkAt ? "✓ Printer" : "Printer: check"}</span>
          <span className={`rounded-full px-2.5 py-1 ${devices.scannerOkAt ? "bg-green-100 text-green-800" : "bg-amber-100 text-amber-800"}`}>{devices.scannerOkAt ? "✓ Scanner" : "Scanner: check"}</span>
        </Link>
      </div>
      <p className="mb-4 text-sm text-neutral-500">1. New phone: scan its box IMEI, fill the details, Enter: the label prints. 2. Scan the label, add 2 photos, Enter: it is live. 3. Sold at the shop: scan the label.</p>

      <button type="button" onClick={() => setCamera(true)}
        className="mb-2 flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl bg-neutral-900 px-4 text-base font-bold text-white sm:hidden">
        <span aria-hidden="true">📷</span> Scan with phone camera
      </button>
      {camera && <CameraScan onClose={() => { setCamera(false); focusScan(); }} onCode={(c) => { setCamera(false); void scan(c); }} />}
      <form onSubmit={(e) => { e.preventDefault(); void scan(code); }} className="mb-4">
        <div className="relative">
          <span className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-2xl" aria-hidden="true">▮▯▮</span>
          <input ref={scanRef} value={code} onChange={(e) => setCode(e.target.value)} disabled={busy} autoComplete="off" inputMode="numeric"
            aria-label="Scan or type the IMEI" placeholder={busy ? "Checking…" : "Scan the barcode, or type the IMEI and press Enter"}
            className="w-full rounded-2xl border-2 border-[#D7263D] bg-white py-4 pl-20 pr-4 font-mono text-xl tracking-wider outline-none focus:ring-4 focus:ring-[#D7263D]/20" />
        </div>
      </form>

      <div className="mb-4 flex flex-wrap items-center gap-2 text-sm">
        <span className="hidden sm:inline"><Btn kind="ghost" onClick={() => setCamera(true)}>📷 Camera</Btn></span>
        {perms.has("products.create") && <Btn kind="ghost" onClick={startNoImei}>+ Phone without IMEI</Btn>}
        <span className="ml-auto flex flex-wrap items-center gap-2 text-neutral-600">
          <label className="flex items-center gap-1.5">Label
            <select className="min-h-10 rounded-lg border border-neutral-300 bg-white px-2" value={labels.sizeId} onChange={(e) => changeLabels({ ...labels, sizeId: e.target.value })} aria-label="Label size">
              {LABEL_SIZES.map((l) => <option key={l.id} value={l.id}>{l.label}</option>)}
            </select>
          </label>
          <label className="flex items-center gap-1.5"><input type="checkbox" className="h-4 w-4" checked={labels.autoPrint} onChange={(e) => changeLabels({ ...labels, autoPrint: e.target.checked })} />Print after saving</label>
          <button type="button" className="font-semibold text-[#D7263D] underline" onClick={() => print({ code: "354068530182830", title: "Test label", storageGb: 128, ramGb: 8, color: "Blue", itemType: "used", grade: "A", battery: 92, warrantyMonths: 6, pricePaise: 2499900 })}>Test print</button>
          {lastLabel && <button type="button" className="font-semibold text-[#D7263D] underline" onClick={() => print(lastLabel)}>Print last again</button>}
        </span>
      </div>

      {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}

      {res && !res.ok && <Notice>{res.reason} Scan the barcode that is under the IMEI number.</Notice>}

      {res?.ok && res.luhn_ok === false && <Notice kind="info">This IMEI&apos;s check digit does not match. Check that the scan or typing is right.</Notice>}

      {/* phone already in the system */}
      {u && (
        <section className="mb-4 rounded-2xl border border-neutral-200 bg-white p-4 shadow-sm">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <div className="text-xl font-bold">{String(u.brand)} {String(u.model_name)}</div>
              <div className="text-sm text-neutral-600">{String(u.storage_gb)} GB{u.ram_gb ? ` · ${String(u.ram_gb)} GB RAM` : ""} · {String(u.color)}
                {u.item_type !== "new" ? ` · Grade ${String(u.condition_grade)}${u.battery_health_pct ? ` · ${String(u.battery_health_pct)}%` : ""}` : ""}</div>
              <div className="font-mono text-xs text-neutral-400">IMEI {res?.imei} · {String(u.unit_code)}</div>
            </div>
            <div className="flex flex-col items-end gap-1">
              <TypeBadge type={u.item_type} />
              <Badge tone={statusTone(String(u.status))}>{u.status === "draft" ? "In stock, hidden in app" : u.status === "available" ? "In stock, live in app" : label(String(u.status))}</Badge>
            </div>
          </div>
          <div className="mt-3 flex flex-wrap gap-4 text-sm">
            <div><div className="text-xs text-neutral-500">Price</div><div className="text-lg font-bold">{rupees(Number(u.selling_price_paise))}</div></div>
            {u.cost_paise != null && <div><div className="text-xs text-neutral-500">Cost</div><div className="text-lg font-bold">{rupees(Number(u.cost_paise))}</div></div>}
            <div><div className="text-xs text-neutral-500">Added</div><div className="font-semibold">{new Date(String(u.created_at)).toLocaleDateString("en-IN")}</div></div>
          </div>

          {res?.store_sale && (
            <div className="mt-3 rounded-xl bg-blue-50 p-3 text-sm">
              <strong>Sold at the shop</strong> on {new Date(String(res.store_sale.sold_at)).toLocaleString("en-IN")} for {rupees(Number(res.store_sale.price_paise))} ({label(String(res.store_sale.payment_method))})
              {res.store_sale.customer_name ? ` to ${String(res.store_sale.customer_name)}` : ""}.
              {perms.has("inventory.adjust") && <button className="ml-2 font-semibold text-red-700 underline" onClick={voidSale}>Cancel this sale</button>}
            </div>
          )}
          {res?.order && (
            <div className="mt-3 rounded-xl bg-blue-50 p-3 text-sm">
              <strong>App order {String(res.order.order_number)}</strong> · {label(String(res.order.status))} · {rupees(Number(res.order.price_paise))}
            </div>
          )}

          {["draft", "unavailable", "inspection"].includes(String(u.status)) && !res?.store_sale && (perms.has("products.publish") || perms.has("products.update")) && (
            <form className="mt-4 rounded-xl border-2 border-green-300 bg-green-50 p-3" onSubmit={(e) => { e.preventDefault(); void goLive(u); }}>
              <div className="text-sm font-bold text-green-900">{perms.has("products.publish") ? "Put it live in the app" : "Add the photos (the owner puts it live)"}</div>
              <div className="mb-2 text-xs text-green-900">{Number(u.photos) || 0} photo{Number(u.photos) === 1 ? "" : "s"} saved. {Number(u.photos) >= MIN_PHOTOS ? "Ready: press Enter." : `Add ${MIN_PHOTOS - (Number(u.photos) || 0)} or more (front, back), then press Enter.`}</div>
              <div className="flex flex-wrap gap-2">
                {shots.map((f, i) => (
                  <div key={`${f.name}-${i}`} className="relative h-20 w-20 overflow-hidden rounded-lg border border-neutral-200 bg-white">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={URL.createObjectURL(f)} alt={`Photo ${i + 1}`} className="h-full w-full object-cover" />
                    <button type="button" aria-label={`Remove photo ${i + 1}`} onClick={() => setShots(shots.filter((_, j) => j !== i))}
                      className="absolute right-0.5 top-0.5 flex h-6 w-6 items-center justify-center rounded-full bg-black/60 text-xs font-bold text-white">✕</button>
                  </div>
                ))}
                {(Number(u.photos) || 0) + shots.length < MAX_PHOTOS && (
                  <label className="flex h-20 w-20 cursor-pointer flex-col items-center justify-center rounded-lg border-2 border-dashed border-green-400 bg-white text-xs font-semibold text-green-800">
                    <span className="text-xl" aria-hidden="true">📷</span>Add photo
                    <input type="file" accept="image/*" multiple className="sr-only" disabled={busy}
                      onChange={(e) => { const add = Array.from(e.target.files ?? []); e.target.value = ""; setShots((cur) => [...cur, ...add].slice(0, MAX_PHOTOS - (Number(u.photos) || 0))); }} />
                  </label>
                )}
              </div>
              <div className="mt-3"><Btn type="submit" disabled={busy || (Number(u.photos) || 0) + shots.length < MIN_PHOTOS}>{busy ? "Working…" : perms.has("products.publish") ? "Go live (Enter)" : "Save photos (Enter)"}</Btn></div>
            </form>
          )}

          {sell ? (
            <form className="mt-4 space-y-3 rounded-xl border border-neutral-200 p-3" onSubmit={(e) => { e.preventDefault(); void recordSale(); }}>
              <div className="text-sm font-bold">Sell at the shop</div>
              <div className="relative">
                <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-lg font-bold text-neutral-500">₹</span>
                <input autoFocus className={`${inputCls} pl-8 text-lg font-bold sm:text-lg`} inputMode="numeric" value={sell.price} aria-label="Sale price"
                  onChange={(e) => setSell({ ...sell, price: e.target.value.replace(/[^\d.]/g, "") })} />
              </div>
              <div className="flex flex-wrap gap-2">{PAY.map(([v, l]) => <Chip key={v} on={sell.pay === v} onClick={() => setSell({ ...sell, pay: v })}>{l}</Chip>)}</div>
              <div className="grid gap-2 sm:grid-cols-2">
                <input className={inputCls} placeholder="Customer name (optional)" value={sell.name} onChange={(e) => setSell({ ...sell, name: e.target.value })} />
                <input className={inputCls} placeholder="Mobile (optional)" inputMode="tel" value={sell.phone} onChange={(e) => setSell({ ...sell, phone: e.target.value })} />
              </div>
              <input className={inputCls} placeholder="Note (optional), e.g. exchange with old phone" value={sell.note} onChange={(e) => setSell({ ...sell, note: e.target.value })} />
              <div className="flex gap-2"><Btn type="submit" disabled={busy}>Save sale (Enter)</Btn><Btn kind="ghost" onClick={() => { setSell(null); focusScan(); }}>Cancel</Btn></div>
            </form>
          ) : (
            <div className="mt-4 flex flex-wrap gap-2">
              {sellable && perms.has("inventory.adjust") && <Btn onClick={() => setSell({ price: rs(u.selling_price_paise), pay: "cash", name: "", phone: "", note: "" })}>Sold at the shop</Btn>}
              <Btn kind="ghost" onClick={() => print(labelOfUnit(u))}>Print label</Btn>
              <Link href={`/products/${String(u.model_id)}`}><Btn kind="ghost">Open phone</Btn></Link>
            </div>
          )}
        </section>
      )}

      {/* new IMEI: add it */}
      {res?.ok && !res.found && draft && (
        <form className="mb-4 rounded-2xl border-2 border-amber-300 bg-white p-4 shadow-sm" onSubmit={(e) => { e.preventDefault(); void quickAdd(); }}>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="text-xs font-semibold uppercase tracking-wide text-amber-700">{res.known ? "New stock · model recognised" : "New model · fill it once"}</div>
              <div className="font-mono text-sm text-neutral-500">{res.noImei ? "No IMEI: the label will carry the phone's code" : `IMEI ${res.imei}`}</div>
            </div>
            {res.known && !editing && <button type="button" className="text-sm font-semibold text-[#D7263D] underline" onClick={() => setEditing(true)}>Change details</button>}
          </div>

          {!res.noImei && noImei && noImei.length > 0 && (() => {
            const words = (attachQ || `${draft.brand} ${draft.model}`).toLowerCase().split(/\s+/).filter((w) => w.length > 1 && w !== "galaxy");
            const list = noImei.filter((u) => {
              const t = `${String(u.brand)} ${String(u.model_name)} ${String(u.storage_gb)} ${String(u.color)} ${String(u.unit_code)}`.toLowerCase();
              return words.length === 0 || words.every((w) => t.includes(w));
            }).slice(0, 6);
            return (
              <details className="mb-3 rounded-xl border border-blue-200 bg-blue-50 p-3" open={!res.known}>
                <summary className="cursor-pointer text-sm font-semibold text-blue-900">
                  Is this phone already in the app? {noImei.length} phone{noImei.length === 1 ? "" : "s"} were added without an IMEI. Pick it to attach this IMEI.
                </summary>
                <input className={`${inputCls} mt-2`} placeholder="Search: model, storage, colour, code" value={attachQ} onChange={(e) => setAttachQ(e.target.value)} />
                <ul className="mt-2 space-y-1.5">
                  {list.map((u) => (
                    <li key={String(u.id)} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-white p-2 text-sm">
                      <span><strong>{String(u.brand)} {String(u.model_name)}</strong> · {String(u.storage_gb)} GB · {String(u.color)} · {rupees(Number(u.selling_price_paise))}
                        <span className="ml-1 font-mono text-xs text-neutral-400">{String(u.unit_code)}</span></span>
                      <Btn kind="ghost" disabled={busy} onClick={() => void attach(u)}>This one</Btn>
                    </li>
                  ))}
                  {list.length === 0 && <li className="text-sm text-neutral-600">No match. Search another way, or add it below as a new phone.</li>}
                </ul>
              </details>
            );
          })()}

          {!editing ? (
            <div className="mb-3 rounded-xl bg-neutral-50 p-3">
              <div className="text-lg font-bold">{draft.brand} {draft.model}</div>
              <div className="text-sm text-neutral-600">{draft.type === "new" ? "New" : "Second-hand"} · {draft.storage === "1024" ? "1 TB" : `${draft.storage} GB`}{draft.ram ? ` · ${draft.ram} GB RAM` : ""} · {draft.color} · {draft.network}</div>
            </div>
          ) : (
            <div className="mb-3 space-y-3">
              <div>
                <div className="mb-1 text-sm font-semibold">Label text <span className="font-normal text-neutral-500">(type what is printed, e.g. S24 8/128 BL)</span></div>
                <input ref={labelRef} className={`${inputCls} font-mono uppercase`} value={labelText} onChange={(e) => applyLabel(e.target.value)} placeholder="S24 8/128 BL"
                  onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); priceRef.current?.focus(); } }} />
              </div>
              <div className="flex flex-wrap gap-2">
                <Chip on={draft.type === "used"} onClick={() => set("type", "used")}>Second-hand</Chip>
                <Chip on={draft.type === "new"} onClick={() => set("type", "new")}>New</Chip>
              </div>
              <div>
                <div className="mb-1 text-sm font-semibold">Brand</div>
                <div className="flex flex-wrap gap-2">
                  {brands.map((b) => <Chip key={b} on={draft.brand === b} onClick={() => set("brand", b)}>{b}</Chip>)}
                  <input className="min-h-10 w-36 rounded-lg border-2 border-neutral-200 px-2 text-sm" placeholder="Other brand" aria-label="Other brand"
                    value={brands.includes(draft.brand) ? "" : draft.brand} onChange={(e) => set("brand", e.target.value)} />
                </div>
              </div>
              <div className="grid gap-2 sm:grid-cols-2">
                <label className="text-sm"><span className="mb-1 block font-semibold">Model</span>
                  <input className={inputCls} value={draft.model} onChange={(e) => set("model", e.target.value)} placeholder="Galaxy S24" /></label>
                <label className="text-sm"><span className="mb-1 block font-semibold">Colour</span>
                  <input className={inputCls} value={draft.color} onChange={(e) => set("color", e.target.value)} placeholder="Blue" /></label>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="w-16 text-sm font-semibold">Storage</span>
                {STORAGE.map(([v, l]) => <Chip key={v} on={draft.storage === v} onClick={() => set("storage", v)}>{l}</Chip>)}
                <OtherNumber value={draft.storage} choices={STORAGE.map(([v]) => v)} onChange={(v) => set("storage", v)} suffix="GB" max={4096} label="Other storage in GB" />
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="w-16 text-sm font-semibold">RAM</span>
                {RAM.map(([v, l]) => <Chip key={l} on={draft.ram === v} onClick={() => set("ram", v)}>{l}</Chip>)}
                <OtherNumber value={draft.ram} choices={RAM.map(([v]) => v)} onChange={(v) => set("ram", v)} suffix="GB" max={64} label="Other RAM in GB" />
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="w-16 text-sm font-semibold">Network</span>
                {["5G", "4G"].map((n) => <Chip key={n} on={draft.network === n} onClick={() => set("network", n)}>{n}</Chip>)}
              </div>
            </div>
          )}

          <div className="grid gap-3 sm:grid-cols-2">
            <label className="text-sm"><span className="mb-1 block font-semibold">Selling price</span>
              <div className="relative">
                <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-lg font-bold text-neutral-500">₹</span>
                <input ref={priceRef} className={`${inputCls} pl-8 text-lg font-bold sm:text-lg`} inputMode="numeric" value={draft.price}
                  onChange={(e) => set("price", e.target.value.replace(/[^\d.]/g, ""))} placeholder="24999" />
              </div>
            </label>
            {perms.has("inventory.cost.view") && (
              <label className="text-sm"><span className="mb-1 block font-semibold">Bought for <span className="font-normal text-neutral-500">(private, for profit)</span></span>
                <input className={inputCls} inputMode="numeric" value={draft.cost} onChange={(e) => set("cost", e.target.value.replace(/[^\d.]/g, ""))} placeholder="20000" /></label>
            )}
          </div>

          {draft.type === "used" && (
            <div className="mt-3 space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="w-16 text-sm font-semibold">Grade</span>
                {GRADES.map(([g, l]) => <Chip key={g} on={draft.grade === g} onClick={() => set("grade", g)}>{g} <span className="font-normal text-neutral-500">{l}</span></Chip>)}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="w-16 text-sm font-semibold">Battery</span>
                <input className="min-h-10 w-24 rounded-lg border-2 border-neutral-200 px-2 text-sm" inputMode="numeric" placeholder="e.g. 88" aria-label="Battery health %"
                  value={draft.battery} onChange={(e) => set("battery", e.target.value.replace(/\D/g, "").slice(0, 3))} />
                <span className="text-sm text-neutral-500">%</span>
                <Chip on={draft.hasBox} onClick={() => set("hasBox", !draft.hasBox)}>{draft.hasBox ? "✓ " : ""}Box</Chip>
                <Chip on={draft.hasBill} onClick={() => set("hasBill", !draft.hasBill)}>{draft.hasBill ? "✓ " : ""}Bill</Chip>
              </div>
            </div>
          )}
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <span className="w-16 text-sm font-semibold">Warranty</span>
            {WARRANTY_CHOICES.map(([v, l]) => <Chip key={l} on={draft.warranty === v} onClick={() => set("warranty", v)}>{l}</Chip>)}
            <OtherNumber value={draft.warranty} choices={WARRANTY_CHOICES.map(([v]) => v)} onChange={(v) => set("warranty", v)} suffix="months" max={60} label="Other warranty in months" />
          </div>
          <div className="mt-3 rounded-xl border border-neutral-200 p-3">
            <div className="mb-2 text-sm font-semibold">Photos <span className="font-normal text-neutral-500">· add {MIN_PHOTOS}{perms.has("products.publish") ? " and it goes live with this Enter" : ""} (or later, by scanning the label)</span></div>
            <div className="flex flex-wrap gap-2">
              {shots.map((f, i) => (
                <div key={`${f.name}-${i}`} className="relative h-20 w-20 overflow-hidden rounded-lg border border-neutral-200 bg-white">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={URL.createObjectURL(f)} alt={`Photo ${i + 1}`} className="h-full w-full object-cover" />
                  <button type="button" aria-label={`Remove photo ${i + 1}`} onClick={() => setShots(shots.filter((_, j) => j !== i))}
                    className="absolute right-0.5 top-0.5 flex h-6 w-6 items-center justify-center rounded-full bg-black/60 text-xs font-bold text-white">✕</button>
                </div>
              ))}
              {shots.length < MAX_PHOTOS && (
                <label className="flex h-20 w-20 cursor-pointer flex-col items-center justify-center rounded-lg border-2 border-dashed border-neutral-300 bg-neutral-50 text-xs font-semibold text-neutral-600">
                  <span className="text-xl" aria-hidden="true">📷</span>Add photo
                  <input type="file" accept="image/*" multiple className="sr-only" disabled={busy}
                    onChange={(e) => { const add = Array.from(e.target.files ?? []); e.target.value = ""; setShots((cur) => [...cur, ...add].slice(0, MAX_PHOTOS)); }} />
                </label>
              )}
            </div>
          </div>
          <div className="mt-4 flex flex-wrap gap-2">
            <Btn type="submit" disabled={busy}>{busy ? "Adding…" : shots.length >= MIN_PHOTOS && perms.has("products.publish") ? "Add & go live (Enter)" : labels.autoPrint ? "Save & print label (Enter)" : "Add to stock (Enter)"}</Btn>
            <Btn kind="ghost" onClick={() => { setRes(null); setDraft(null); focusScan(); }}>Skip</Btn>
          </div>
        </form>
      )}

      {res && (res as Row).added_model ? (
        <div className="mb-4 flex flex-wrap gap-2">
          <Link href={`/products/${String((res as Row).added_model)}`}><Btn kind="ghost">Add photos to the phone just added</Btn></Link>
        </div>
      ) : null}

      <section className="rounded-2xl border border-neutral-200 bg-white p-4 shadow-sm">
        <div className="mb-2 flex items-center justify-between">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-neutral-500">This session · {log.length} scans</h2>
          <Link href="/reports" className="text-sm font-semibold text-[#D7263D]">Stock &amp; sales report →</Link>
        </div>
        {log.length === 0 ? <p className="text-sm text-neutral-500">Scans you make appear here.</p> : (
          <ul className="divide-y divide-neutral-100 text-sm">
            {log.map((l, i) => (
              <li key={i} className="flex items-center gap-3 py-2">
                <span className="w-12 shrink-0 text-xs text-neutral-400">{l.at}</span>
                <span className="hidden w-40 shrink-0 font-mono text-xs text-neutral-500 sm:block">{l.imei}</span>
                <span className="min-w-0 flex-1 truncate">{l.text}</span>
                <Badge tone={l.tone}>{l.tone === "green" ? "OK" : l.tone === "blue" ? "Sold" : l.tone === "amber" ? "New" : "Error"}</Badge>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

export default function ScanPage() {
  return <Guard perm="products.read|inventory.read"><Body /></Guard>;
}

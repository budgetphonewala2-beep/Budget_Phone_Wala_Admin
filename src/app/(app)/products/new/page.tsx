"use client";
import Link from "next/link";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Guard, usePerms } from "@/components/shell";
import { Btn, Card, Field, MAX_PHOTOS, MIN_PHOTOS, Notice, OtherNumber, TypePicker, WarrantyPicker, inputCls, type ItemType } from "@/components/ui";
import { errText, rpc, type Row } from "@/lib/data";
import { supabaseBrowser } from "@/lib/supabase/client";
import { uploadProductPhoto } from "@/lib/photos";
import { toPaise } from "@/lib/format";

const slugify = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
const STORAGE: [string, string][] = [["32", "32 GB"], ["64", "64 GB"], ["128", "128 GB"], ["256", "256 GB"], ["512", "512 GB"], ["1024", "1 TB"]];
const RAM: [string, string][] = [["", "Not sure"], ["3", "3 GB"], ["4", "4 GB"], ["6", "6 GB"], ["8", "8 GB"], ["12", "12 GB"], ["16", "16 GB"]];
const GRADES: [string, string][] = [["A+", "Like new"], ["A", "Very good"], ["B", "Good"], ["C", "Fair"]];
const COLOURS = ["Black", "White", "Blue", "Silver", "Gold", "Green", "Purple", "Red", "Natural Titanium", "Midnight", "Starlight"];

const blank = {
  type: "used" as ItemType, brandId: "", newBrand: "", otherBrand: false, name: "", network: "5G", year: "", storage: "128", ram: "", color: "",
  grade: "A", battery: "", warranty: "", price: "", mrp: "", accessories: "", defects: "", hasBill: false, hasBox: false, cost: "", imei: "", publish: true,
};

/** A big tap-friendly option button. */
function Chip({ on, onClick, children, sub }: { on: boolean; onClick: () => void; children: ReactNode; sub?: string }) {
  return (
    <button type="button" aria-pressed={on} onClick={onClick}
      className={`min-h-11 rounded-xl border-2 px-3.5 py-1.5 text-left text-sm font-semibold transition ${on ? "border-[#D7263D] bg-red-50 text-[#D7263D]" : "border-neutral-200 bg-white text-neutral-800 hover:border-neutral-300"}`}>
      {children}
      {sub && <span className={`block text-[11px] font-medium ${on ? "text-[#D7263D]/80" : "text-neutral-500"}`}>{sub}</span>}
    </button>
  );
}

function Label({ children, hint }: { children: ReactNode; hint?: string }) {
  return (
    <div className="mb-2">
      <div className="text-sm font-semibold text-neutral-800">{children}</div>
      {hint && <div className="text-xs text-neutral-500">{hint}</div>}
    </div>
  );
}

function Body() {
  const perms = usePerms();
  const canPublish = perms.has("products.publish");
  const [brands, setBrands] = useState<Row[]>([]);
  const [f, setF] = useState({ ...blank, publish: canPublish });
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [step, setStep] = useState("");
  const [msg, setMsg] = useState<{ kind: "error" | "ok"; text: string } | null>(null);
  const [saved, setSaved] = useState<{ id: string; live: boolean; photos: number; failed: string[]; title: string; warranty?: string } | null>(null);
  const previews = useMemo(() => files.map((x) => URL.createObjectURL(x)), [files]);

  useEffect(() => {
    supabaseBrowser().from("brands").select("id,name").order("name").then(({ data }) => setBrands((data ?? []) as Row[]));
  }, []);
  useEffect(() => () => previews.forEach((u) => URL.revokeObjectURL(u)), [previews]);

  const set = (k: keyof typeof blank, v: string | boolean) => setF((p) => ({ ...p, [k]: v }));
  const isNew = f.type === "new";
  const brandName = f.otherBrand ? f.newBrand.trim() : String(brands.find((b) => String(b.id) === f.brandId)?.name ?? "");

  function addFiles(list: FileList | null) {
    if (!list?.length) return;
    const next = [...files, ...Array.from(list)];
    if (next.length > MAX_PHOTOS) setMsg({ kind: "error", text: `You can add up to ${MAX_PHOTOS} photos. The first ${MAX_PHOTOS} were kept.` });
    setFiles(next.slice(0, MAX_PHOTOS));
  }
  const makeCover = (i: number) => setFiles([files[i], ...files.filter((_, j) => j !== i)]);

  async function save() {
    setMsg(null);
    const price = toPaise(f.price);
    const mrp = toPaise(f.mrp);
    if (!brandName) return setMsg({ kind: "error", text: "Choose the brand." });
    if (f.name.trim().length < 2) return setMsg({ kind: "error", text: "Type the model name, for example iPhone 13." });
    if (f.color.trim().length < 2) return setMsg({ kind: "error", text: "Choose or type the colour." });
    if (!isNew && f.battery && !(Number(f.battery) >= 1 && Number(f.battery) <= 100)) return setMsg({ kind: "error", text: "Battery health must be between 1 and 100." });
    if (files.length < MIN_PHOTOS) return setMsg({ kind: "error", text: `Add at least ${MIN_PHOTOS} photos (front and back). Up to ${MAX_PHOTOS}.` });
    if (price == null || Number.isNaN(price) || price <= 0) return setMsg({ kind: "error", text: "Type the selling price, for example 24999." });
    if (Number.isNaN(mrp)) return setMsg({ kind: "error", text: "MRP must be an amount like 32999." });
    if (f.imei && !/^\d{15}$/.test(f.imei.trim())) return setMsg({ kind: "error", text: "IMEI must be 15 digits (or leave it empty)." });

    setBusy(true);
    const db = supabaseBrowser();
    let modelId = "";
    try {
      setStep("Saving…");
      let brandId = f.otherBrand ? "" : f.brandId;
      if (!brandId) {
        const existing = brands.find((b) => String(b.name).toLowerCase() === brandName.toLowerCase());
        if (existing) brandId = String(existing.id);
        else {
          const { data: b, error: be } = await db.from("brands").insert({ name: brandName, slug: slugify(brandName) }).select("id").single();
          if (be) throw be;
          brandId = String(b.id);
        }
      }
      const { data: m, error: me } = await db.from("product_models").insert({
        brand_id: brandId, name: f.name.trim(), slug: slugify(`${f.name}-${Date.now().toString(36)}`),
        network: f.network, release_year: f.year ? Number(f.year) : null, description: "", status: "draft", item_type: f.type,
        // the listing card shows this; the unit below carries the same value for the order and the warranty claim
        warranty_months_override: f.warranty ? Number(f.warranty) : null,
      }).select("id").single();
      if (me) throw me;
      modelId = String(m.id);

      const { data: v, error: ve } = await db.from("product_variants").insert({
        model_id: modelId, storage_gb: Number(f.storage), ram_gb: f.ram ? Number(f.ram) : null, color: f.color.trim(), status: "active",
      }).select("id").single();
      if (ve) throw ve;

      const body: Row = {
        // a new phone is sealed: top grade, full battery, box and bill always included
        variant_id: String(v.id), condition_grade: isNew ? "A+" : f.grade, battery_health_pct: isNew ? 100 : f.battery ? Number(f.battery) : null,
        selling_price_paise: price, mrp_paise: mrp, has_bill: isNew || f.hasBill, has_box: isNew || f.hasBox, accessories: f.accessories,
        defects_notes: isNew ? "" : f.defects, warranty_months_override: f.warranty ? Number(f.warranty) : null,
        status: f.publish && canPublish ? "available" : "draft",
      };
      if (perms.has("inventory.cost.view") && f.cost !== "") body.acquisition_cost_paise = toPaise(f.cost);
      if (perms.has("inventory.imei.view") && f.imei) body.imei = f.imei.trim();
      await rpc("admin_upsert_unit", { p: body });

      const failed: string[] = [];
      let done = 0;
      for (let i = 0; i < files.length; i++) {
        setStep(`Uploading photo ${i + 1} of ${files.length}…`);
        try {
          const ph = await uploadProductPhoto(db, modelId, files[i]);
          const ins = await db.from("product_images").insert({ model_id: modelId, ...ph, sort_order: done + 1, is_primary: done === 0, alt: f.name.trim() });
          if (ins.error) throw ins.error;
          done++;
        } catch (e) {
          failed.push(e instanceof Error ? e.message : files[i].name);
        }
      }

      let live = false;
      if (f.publish && canPublish) {
        setStep("Publishing…");
        const { error: pe } = await db.from("product_models").update({ status: "published", published_at: new Date().toISOString() }).eq("id", modelId);
        if (pe) throw pe;
        live = true;
      }
      setSaved({ id: modelId, live, photos: done, failed, title: `${brandName} ${f.name.trim()}`, warranty: f.warranty });
    } catch (e) {
      setMsg({ kind: "error", text: `${errText(e)}${modelId ? " The phone was saved as a draft; open it to finish." : ""}` });
      if (modelId) setSaved({ id: modelId, live: false, photos: 0, failed: [], title: `${brandName} ${f.name.trim()}` });
    } finally {
      setBusy(false);
      setStep("");
    }
  }

  function another() {
    setSaved(null);
    setMsg(null);
    setFiles([]);
    setF({ ...blank, publish: canPublish, type: f.type, brandId: f.brandId, otherBrand: false, network: f.network });
    window.scrollTo({ top: 0 });
  }

  if (saved) {
    return (
      <div className="mx-auto max-w-xl pt-4 text-center">
        <div className={`mx-auto flex h-16 w-16 items-center justify-center rounded-full text-3xl ${saved.live ? "bg-green-100" : "bg-amber-100"}`} aria-hidden="true">{saved.live ? "✓" : "✎"}</div>
        <h1 className="mt-3 text-2xl font-bold">{saved.live ? "Live in the app" : "Saved as a draft"}</h1>
        <p className="mt-1 text-neutral-600">{saved.title} · {saved.photos} photo{saved.photos === 1 ? "" : "s"}{saved.warranty ? ` · ${saved.warranty} months warranty` : ""}</p>
        {!saved.live && <p className="mt-1 text-sm text-neutral-500">Customers cannot see it until it is published.</p>}
        {msg && <div className="mt-3 text-left"><Notice kind={msg.kind}>{msg.text}</Notice></div>}
        {saved.failed.length > 0 && <div className="mt-3 text-left"><Notice>{`Some photos were skipped: ${saved.failed.join(" · ")}`}</Notice></div>}
        <div className="mt-6 grid gap-2 sm:grid-cols-2">
          <Btn onClick={another}>+ Add another phone</Btn>
          <Link href={`/products/${saved.id}`} className="grid"><Btn kind="ghost">Open this phone</Btn></Link>
        </div>
        <Link href="/products" className="mt-4 inline-block text-sm font-semibold text-neutral-500 underline">All phones</Link>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-2xl">
      <div className="mb-4 flex items-center justify-between gap-3">
        <h1 className="text-2xl font-bold tracking-tight">Add a phone</h1>
        <Link href="/products" className="text-sm font-semibold text-neutral-500 hover:text-[#D7263D]">Cancel</Link>
      </div>

      <div className="space-y-4">
        <Card title="New or second-hand?">
          <TypePicker value={f.type} onChange={(v) => set("type", v)} disabled={busy} />
        </Card>

        <Card title={`Photos · ${files.length}/${MAX_PHOTOS}`}>
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
            {files.map((x, i) => (
              <div key={`${x.name}-${i}`} className="relative aspect-square overflow-hidden rounded-xl border border-neutral-200 bg-neutral-50">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={previews[i]} alt={`Photo ${i + 1}`} className="h-full w-full object-cover" />
                {i === 0
                  ? <span className="absolute left-1 top-1 rounded-md bg-[#D7263D] px-1.5 py-0.5 text-[10px] font-bold text-white">COVER</span>
                  : <button type="button" onClick={() => makeCover(i)} className="absolute left-1 top-1 rounded-md bg-white/90 px-1.5 py-0.5 text-[10px] font-bold text-neutral-700">Make cover</button>}
                <button type="button" aria-label={`Remove photo ${i + 1}`} onClick={() => setFiles(files.filter((_, j) => j !== i))}
                  className="absolute right-1 top-1 flex h-7 w-7 items-center justify-center rounded-full bg-black/60 text-sm font-bold text-white">✕</button>
              </div>
            ))}
            {files.length < MAX_PHOTOS && (
              <label className={`flex aspect-square cursor-pointer flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed border-neutral-300 bg-neutral-50 text-center text-neutral-600 hover:border-[#D7263D] hover:text-[#D7263D] ${busy ? "pointer-events-none opacity-50" : ""}`}>
                <span className="text-2xl" aria-hidden="true">📷</span>
                <span className="text-xs font-semibold">{files.length === 0 ? "Add photos" : "Add more"}</span>
                <input type="file" accept="image/*" multiple className="sr-only" disabled={busy} onChange={(e) => { addFiles(e.target.files); e.target.value = ""; }} />
              </label>
            )}
          </div>
          <p className="mt-2 text-xs text-neutral-500">Add {MIN_PHOTOS} to {MAX_PHOTOS} photos: front, back and sides. Take them with the camera or pick from the gallery. The first photo is the cover.</p>
        </Card>

        <Card title="Which phone">
          <div className="space-y-4">
            <div>
              <Label>Brand</Label>
              <div className="flex flex-wrap gap-2">
                {brands.map((b) => (
                  <Chip key={String(b.id)} on={!f.otherBrand && f.brandId === String(b.id)} onClick={() => setF((p) => ({ ...p, brandId: String(b.id), otherBrand: false }))}>{String(b.name)}</Chip>
                ))}
                <Chip on={f.otherBrand} onClick={() => setF((p) => ({ ...p, otherBrand: true, brandId: "" }))}>+ Other</Chip>
              </div>
              {f.otherBrand && <input className={`${inputCls} mt-2`} value={f.newBrand} onChange={(e) => set("newBrand", e.target.value)} placeholder="Brand name, for example OnePlus" autoFocus />}
            </div>
            <Field label="Model name" hint="Without the brand, for example iPhone 15 or Galaxy S24">
              <input className={inputCls} value={f.name} onChange={(e) => set("name", e.target.value)} placeholder="iPhone 15" autoCapitalize="words" />
            </Field>
            <div>
              <Label>Storage</Label>
              <div className="flex flex-wrap gap-2">{STORAGE.map(([v, l]) => <Chip key={v} on={f.storage === v} onClick={() => set("storage", v)}>{l}</Chip>)}
                <OtherNumber value={f.storage} choices={STORAGE.map(([v]) => v)} onChange={(v) => set("storage", v)} suffix="GB" max={4096} label="Other storage in GB" /></div>
            </div>
            <div>
              <Label>RAM</Label>
              <div className="flex flex-wrap gap-2">{RAM.map(([v, l]) => <Chip key={l} on={f.ram === v} onClick={() => set("ram", v)}>{l}</Chip>)}
                <OtherNumber value={f.ram} choices={RAM.map(([v]) => v)} onChange={(v) => set("ram", v)} suffix="GB" max={64} label="Other RAM in GB" /></div>
            </div>
            <div>
              <Label>Colour</Label>
              <div className="mb-2 flex flex-wrap gap-2">{COLOURS.map((c) => <Chip key={c} on={f.color === c} onClick={() => set("color", c)}>{c}</Chip>)}</div>
              <input className={inputCls} value={f.color} onChange={(e) => set("color", e.target.value)} placeholder="Or type the colour" aria-label="Colour" />
            </div>
            <div>
              <Label>Network</Label>
              <div className="flex gap-2">{["5G", "4G"].map((n) => <Chip key={n} on={f.network === n} onClick={() => set("network", n)}>{n}</Chip>)}</div>
            </div>
          </div>
        </Card>

        {!isNew && (
          <Card title="Condition">
            <div className="space-y-4">
              <div>
                <Label>Grade</Label>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">{GRADES.map(([g, l]) => <Chip key={g} on={f.grade === g} onClick={() => set("grade", g)} sub={l}>{g}</Chip>)}</div>
              </div>
              <Field label="Battery health (%)" hint="Settings › Battery on the phone">
                <input className={inputCls} inputMode="numeric" value={f.battery} onChange={(e) => set("battery", e.target.value.replace(/\D/g, "").slice(0, 3))} placeholder="88" />
              </Field>
              <div>
                <Label>Comes with</Label>
                <div className="flex flex-wrap gap-2">
                  <Chip on={f.hasBox} onClick={() => set("hasBox", !f.hasBox)}>{f.hasBox ? "✓ " : ""}Original box</Chip>
                  <Chip on={f.hasBill} onClick={() => set("hasBill", !f.hasBill)}>{f.hasBill ? "✓ " : ""}Original bill</Chip>
                </div>
              </div>
              <Field label="Marks or defects (shown to customers)" hint="Leave empty if there are none">
                <input className={inputCls} value={f.defects} onChange={(e) => set("defects", e.target.value)} placeholder="Small scratch on the back" />
              </Field>
            </div>
          </Card>
        )}

        <Card title="Warranty">
          <WarrantyPicker value={f.warranty} onChange={(v) => set("warranty", v)} isNew={isNew} />
        </Card>

        <Card title="Price">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Selling price">
              <div className="relative">
                <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-lg font-bold text-neutral-500">₹</span>
                <input className={`${inputCls} pl-8 text-lg font-bold sm:text-lg`} inputMode="numeric" value={f.price} onChange={(e) => set("price", e.target.value.replace(/[^\d.]/g, ""))} placeholder="24999" />
              </div>
            </Field>
            <Field label="MRP (optional)" hint="Shown struck through, with the % off">
              <div className="relative">
                <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-neutral-500">₹</span>
                <input className={`${inputCls} pl-8`} inputMode="numeric" value={f.mrp} onChange={(e) => set("mrp", e.target.value.replace(/[^\d.]/g, ""))} placeholder="34999" />
              </div>
            </Field>
          </div>
        </Card>

        <details className="group rounded-2xl border border-neutral-200 bg-white shadow-sm">
          <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between px-4 text-sm font-semibold uppercase tracking-wide text-neutral-500">
            More details (optional) <span className="transition group-open:rotate-180" aria-hidden="true">▾</span>
          </summary>
          <div className="grid gap-3 px-4 pb-4 sm:grid-cols-2">
            <Field label="Accessories included"><input className={inputCls} value={f.accessories} onChange={(e) => set("accessories", e.target.value)} placeholder="Charger, cable" /></Field>
            <Field label="Release year"><input className={inputCls} inputMode="numeric" value={f.year} onChange={(e) => set("year", e.target.value.replace(/\D/g, "").slice(0, 4))} placeholder="2023" /></Field>
            {perms.has("inventory.cost.view") && <Field label="What you paid (private)" hint="Never shown to customers"><input className={inputCls} inputMode="numeric" value={f.cost} onChange={(e) => set("cost", e.target.value.replace(/[^\d.]/g, ""))} /></Field>}
            {perms.has("inventory.imei.view") && <Field label="IMEI (private)" hint="15 digits, never shown to customers"><input className={inputCls} inputMode="numeric" value={f.imei} onChange={(e) => set("imei", e.target.value.replace(/\D/g, "").slice(0, 15))} autoComplete="off" /></Field>}
          </div>
        </details>

        {canPublish ? (
          <label className="flex min-h-14 cursor-pointer items-center justify-between gap-3 rounded-2xl border border-neutral-200 bg-white px-4 shadow-sm">
            <span>
              <span className="block text-sm font-semibold">Show in the app now</span>
              <span className="block text-xs text-neutral-500">Turn off to save as a draft</span>
            </span>
            <input type="checkbox" className="peer sr-only" checked={f.publish} onChange={(e) => set("publish", e.target.checked)} />
            <span className="relative h-7 w-12 shrink-0 rounded-full bg-neutral-300 transition after:absolute after:left-0.5 after:top-0.5 after:h-6 after:w-6 after:rounded-full after:bg-white after:shadow after:transition peer-checked:bg-green-600 peer-checked:after:translate-x-5" aria-hidden="true" />
          </label>
        ) : <p className="text-sm text-neutral-600">It is saved as a draft. The owner publishes it.</p>}

        <div className="sticky bottom-[calc(4rem+env(safe-area-inset-bottom))] z-20 -mx-4 border-t border-neutral-200 bg-white/95 px-4 py-3 backdrop-blur sm:mx-0 sm:rounded-2xl sm:border lg:bottom-4">
          {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}
          <button type="button" disabled={busy} onClick={save}
            className="min-h-12 w-full rounded-xl bg-[#D7263D] px-4 text-base font-bold text-white transition hover:bg-[#b81f33] active:scale-[0.99] disabled:opacity-60">
            {busy ? step || "Saving…" : `Save ${isNew ? "new" : "second-hand"} phone${files.length ? ` · ${files.length} photo${files.length === 1 ? "" : "s"}` : ""}`}
          </button>
        </div>
      </div>
    </div>
  );
}

export default function NewPhonePage() {
  return <Guard perm="products.create"><Body /></Guard>;
}

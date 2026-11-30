"use client";
import { useState } from "react";
import { Guard } from "@/components/shell";
import { Badge, Btn, Card, Empty, Field, Loading, Notice, PageHeader, inputCls } from "@/components/ui";
import { errText, rpc, useLoad, type Row } from "@/lib/data";
import { supabaseBrowser } from "@/lib/supabase/client";
import { toPaise } from "@/lib/format";

const money = (p: unknown) => (p == null || p === "" ? "" : String(Number(p) / 100));
const pinCount = (z: Row) => Number((z.delivery_zone_pincodes as { count: number }[] | undefined)?.[0]?.count ?? 0);

async function load() {
  const db = supabaseBrowser();
  // zones can hold thousands of PIN codes, so only their count is loaded
  // a zone that covers a whole India Post area holds its xxx001 PIN; that one row tells which area it is
  const [s, z, heads] = await Promise.all([
    db.from("store_settings").select("*").eq("id", 1).single(),
    db.from("delivery_zones").select("*, delivery_zone_pincodes(count)").order("name"),
    db.from("delivery_zone_pincodes").select("zone_id,pincode").like("pincode", "%001").limit(1000),
  ]);
  for (const r of [s, z, heads]) if (r.error) throw r.error;
  const area = new Map<string, string>();
  for (const h of (heads.data ?? []) as Row[]) area.set(String(h.zone_id), String(h.pincode).slice(0, 3));
  const zones = ((z.data ?? []) as Row[])
    .map((x): Row => ({ ...x, area: area.get(String(x.id)) ?? "" }))
    .sort((a, b) => String(a.area || "999").localeCompare(String(b.area || "999")) || String(a.name).localeCompare(String(b.name)));
  return { s: s.data as Row, zones };
}

function Body() {
  const { data, error, loading, reload } = useLoad(load, []);
  const [msg, setMsg] = useState<{ kind: "error" | "ok"; text: string } | null>(null);
  const [f, setF] = useState<Record<string, string | boolean> | null>(null);
  const [zone, setZone] = useState({ name: "", fee: "", free: "", cod: true, serviceable: true, pins: "" });
  const [pin, setPin] = useState("");
  const [quote, setQuote] = useState<Row | null>(null);

  async function checkPin() {
    setQuote(null);
    if (!/^\d{6}$/.test(pin)) return setMsg({ kind: "error", text: "Type a 6-digit PIN code." });
    try {
      setQuote(await rpc<Row>("quote_delivery", { p_pincode: pin, p_subtotal_paise: 2000000, p_fulfillment: "delivery" }));
    } catch (e) {
      setMsg({ kind: "error", text: errText(e) });
    }
  }

  if (data && !f) {
    const s = data.s;
    setF({
      delivery_enabled: Boolean(s.delivery_enabled), delivery_default_fee: money(s.delivery_default_fee_paise), free_threshold: money(s.free_delivery_threshold_paise),
      unlisted: Boolean(s.delivery_unlisted_pincodes_serviceable), pickup_enabled: Boolean(s.pickup_enabled), pickup_fee: money(s.pickup_fee_paise),
      cod_enabled: Boolean(s.cod_enabled), cod_min: money(s.cod_min_paise), cod_max: money(s.cod_max_paise), cod_fee: money(s.cod_fee_paise), cod_block: String(s.cod_block_after_failed ?? ""),
    });
  }

  async function saveSettings() {
    if (!f) return;
    try {
      const amt = (k: string) => { const v = toPaise(String(f[k])); if (Number.isNaN(v)) throw new Error("Amounts must look like 99 or 99.50"); return v; };
      await rpc("admin_update_settings", { p: {
        delivery_enabled: f.delivery_enabled, delivery_default_fee_paise: amt("delivery_default_fee") ?? 0, free_delivery_threshold_paise: amt("free_threshold") ?? "",
        delivery_unlisted_pincodes_serviceable: f.unlisted, pickup_enabled: f.pickup_enabled, pickup_fee_paise: amt("pickup_fee") ?? 0,
        cod_enabled: f.cod_enabled, cod_min_paise: amt("cod_min") ?? 0, cod_max_paise: amt("cod_max") ?? 0, cod_fee_paise: amt("cod_fee") ?? 0,
        cod_block_after_failed: f.cod_block ? Number(f.cod_block) : 0,
      } });
      setMsg({ kind: "ok", text: "Delivery and COD rules saved. Checkout uses these immediately." });
      await reload();
    } catch (e) {
      setMsg({ kind: "error", text: errText(e) });
    }
  }

  async function addZone() {
    try {
      const fee = toPaise(zone.fee), free = toPaise(zone.free);
      if (zone.name.trim().length < 2) throw new Error("Zone name is required");
      if (fee == null || Number.isNaN(fee) || Number.isNaN(free)) throw new Error("Enter the delivery fee");
      const pins = zone.pins.split(/[\s,]+/).filter(Boolean);
      if (pins.some((p) => !/^\d{6}$/.test(p))) throw new Error("PIN codes must be 6 digits");
      const db = supabaseBrowser();
      const { data: z, error: e } = await db.from("delivery_zones").insert({
        name: zone.name.trim(), fee_paise: fee, free_threshold_paise: free, cod_allowed: zone.cod, is_serviceable: zone.serviceable, is_active: true,
      }).select("id").single();
      if (e) throw e;
      if (pins.length) {
        const r = await db.from("delivery_zone_pincodes").upsert(pins.map((pincode) => ({ pincode, zone_id: z.id })), { onConflict: "pincode" });
        if (r.error) throw r.error;
      }
      setZone({ name: "", fee: "", free: "", cod: true, serviceable: true, pins: "" });
      setMsg({ kind: "ok", text: "Zone added." });
      await reload();
    } catch (e) {
      setMsg({ kind: "error", text: errText(e) });
    }
  }

  async function editFee(z: Row) {
    const text = window.prompt(`Delivery fee for ${String(z.name)} in rupees (0 for free):`, money(z.fee_paise));
    if (text == null) return;
    const fee = toPaise(text);
    if (fee == null || Number.isNaN(fee)) return setMsg({ kind: "error", text: "Enter an amount like 99 or 99.50." });
    const { error: e } = await supabaseBrowser().from("delivery_zones").update({ fee_paise: fee }).eq("id", z.id);
    if (e) return setMsg({ kind: "error", text: errText(e) });
    setMsg({ kind: "ok", text: "Fee saved. Checkout uses it immediately." });
    await reload();
  }

  async function toggleZone(id: string, active: boolean) {
    const { error: e } = await supabaseBrowser().from("delivery_zones").update({ is_active: active }).eq("id", id);
    if (e) setMsg({ kind: "error", text: errText(e) }); else await reload();
  }

  const set = (k: string, v: string | boolean) => setF((p) => ({ ...(p ?? {}), [k]: v }));
  const text = (k: string) => String(f?.[k] ?? "");

  return (
    <>
      <PageHeader title="Delivery, pickup & COD" subtitle="Fees and COD eligibility are calculated by the server at checkout from these rules, never by the app." />
      {(error || msg) && <Notice kind={error ? "error" : msg!.kind}>{error ?? msg!.text}</Notice>}
      {loading && !data && <Loading />}
      {data && f && (
        <div className="space-y-5">
          <Card title="Rules">
            <div className="grid gap-3 sm:grid-cols-3">
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={Boolean(f.delivery_enabled)} onChange={(e) => set("delivery_enabled", e.target.checked)} />Home delivery on</label>
              <Field label="Default delivery fee (₹)"><input className={inputCls} inputMode="decimal" value={text("delivery_default_fee")} onChange={(e) => set("delivery_default_fee", e.target.value)} /></Field>
              <Field label="Free delivery above (₹)" hint="Blank = never free"><input className={inputCls} inputMode="decimal" value={text("free_threshold")} onChange={(e) => set("free_threshold", e.target.value)} /></Field>
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={Boolean(f.unlisted)} onChange={(e) => set("unlisted", e.target.checked)} />Deliver to PIN codes not listed in a zone</label>
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={Boolean(f.pickup_enabled)} onChange={(e) => set("pickup_enabled", e.target.checked)} />Store pickup on</label>
              <Field label="Pickup fee (₹)"><input className={inputCls} inputMode="decimal" value={text("pickup_fee")} onChange={(e) => set("pickup_fee", e.target.value)} /></Field>
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={Boolean(f.cod_enabled)} onChange={(e) => set("cod_enabled", e.target.checked)} />Cash on delivery on</label>
              <Field label="COD minimum order (₹)"><input className={inputCls} inputMode="decimal" value={text("cod_min")} onChange={(e) => set("cod_min", e.target.value)} /></Field>
              <Field label="COD maximum order (₹)"><input className={inputCls} inputMode="decimal" value={text("cod_max")} onChange={(e) => set("cod_max", e.target.value)} /></Field>
              <Field label="COD handling fee (₹)"><input className={inputCls} inputMode="decimal" value={text("cod_fee")} onChange={(e) => set("cod_fee", e.target.value)} /></Field>
              <Field label="Block COD after N failed deliveries" hint="0 = never"><input className={inputCls} inputMode="numeric" value={text("cod_block")} onChange={(e) => set("cod_block", e.target.value)} /></Field>
            </div>
            <div className="mt-3"><Btn onClick={saveSettings}>Save rules</Btn></div>
          </Card>

          <Card title="Check a PIN code">
            <p className="mb-2 text-sm text-neutral-600">See exactly what a customer at this PIN pays for delivery at checkout.</p>
            <div className="flex gap-2">
              <input className={`${inputCls} max-w-[12rem]`} inputMode="numeric" placeholder="413304" aria-label="PIN code" value={pin}
                onChange={(e) => { setPin(e.target.value.replace(/\D/g, "").slice(0, 6)); setQuote(null); }} onKeyDown={(e) => e.key === "Enter" && void checkPin()} />
              <Btn onClick={checkPin}>Check</Btn>
            </div>
            {quote && (
              <div className={`mt-3 rounded-xl border p-3 text-sm ${quote.serviceable ? "border-green-200 bg-green-50" : "border-red-200 bg-red-50"}`}>
                {quote.serviceable
                  ? <><strong>We deliver to {pin}</strong> · fee ₹{money(quote.fee_paise)}<div className="text-neutral-600">{quote.zone_name ? `Zone: ${String(quote.zone_name)}` : "Not in a zone: the default fee applies (deliver to unlisted PIN codes is on)."}</div></>
                  : <><strong>No delivery to {pin}</strong><div className="text-neutral-600">{String(quote.reason ?? quote.message ?? "This PIN is outside your delivery zones.")}</div></>}
              </div>
            )}
          </Card>

          <Card title={`Zones · ${data.zones.length}`}>
            <p className="mb-3 text-sm text-neutral-600">
              Each zone is one India Post PIN area: every PIN that starts with the same 3 digits (for example all 413xxx PINs, which
              include Pandharpur 413304). The towns listed are the main ones in that area.
            </p>
            {data.zones.length === 0 ? <Empty>No zones. Without zones, the default fee applies everywhere.</Empty> : (
              <ul className="divide-y divide-neutral-100 overflow-hidden rounded-2xl border border-neutral-200">
                {data.zones.map((z) => (
                  <li key={String(z.id)} className={`flex flex-wrap items-center gap-3 p-3 ${z.is_active ? "bg-white" : "bg-neutral-50 opacity-70"}`}>
                    <div className="flex h-12 w-16 shrink-0 flex-col items-center justify-center rounded-xl bg-neutral-100 font-mono">
                      {z.area ? <><span className="text-base font-bold">{String(z.area)}</span><span className="text-[10px] text-neutral-500">xxx</span></> : <span className="text-xs text-neutral-500">{pinCount(z)} PINs</span>}
                    </div>
                    <div className="min-w-0 flex-1 basis-48">
                      <div className="font-semibold">{String(z.name)} {!z.is_active && <Badge>Off</Badge>}</div>
                      <div className="text-xs text-neutral-500">
                        {z.area ? `PIN ${String(z.area)}001 – ${String(z.area)}999` : `${pinCount(z)} PIN codes`}
                        {" · "}{z.is_serviceable ? "Delivers" : "No delivery"}{" · "}COD {z.cod_allowed ? "yes" : "no"}
                        {z.free_threshold_paise ? ` · free above ₹${money(z.free_threshold_paise)}` : ""}
                      </div>
                    </div>
                    <div className="text-lg font-bold">₹{money(z.fee_paise)}</div>
                    <div className="flex gap-1.5">
                      <Btn kind="ghost" onClick={() => editFee(z)}>Edit fee</Btn>
                      <Btn kind="ghost" onClick={() => toggleZone(String(z.id), !z.is_active)}>{z.is_active ? "Turn off" : "Turn on"}</Btn>
                    </div>
                  </li>
                ))}
              </ul>
            )}
            <div className="mt-4 grid gap-3 border-t border-neutral-100 pt-4 sm:grid-cols-3">
              <Field label="New zone name"><input className={inputCls} value={zone.name} onChange={(e) => setZone({ ...zone, name: e.target.value })} /></Field>
              <Field label="Fee (₹)"><input className={inputCls} inputMode="decimal" value={zone.fee} onChange={(e) => setZone({ ...zone, fee: e.target.value })} /></Field>
              <Field label="Free above (₹)"><input className={inputCls} inputMode="decimal" value={zone.free} onChange={(e) => setZone({ ...zone, free: e.target.value })} /></Field>
              <div className="sm:col-span-3"><Field label="PIN codes (comma or space separated)"><input className={inputCls} value={zone.pins} onChange={(e) => setZone({ ...zone, pins: e.target.value })} /></Field></div>
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={zone.cod} onChange={(e) => setZone({ ...zone, cod: e.target.checked })} />COD allowed</label>
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={zone.serviceable} onChange={(e) => setZone({ ...zone, serviceable: e.target.checked })} />Serviceable</label>
              <div><Btn onClick={addZone}>Add zone</Btn></div>
            </div>
          </Card>
        </div>
      )}
    </>
  );
}

export default function DeliveryPage() {
  return <Guard perm="delivery.configure"><Body /></Guard>;
}

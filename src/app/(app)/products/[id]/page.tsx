"use client";
import { use, useState } from "react";
import Link from "next/link";
import { Guard, usePerms } from "@/components/shell";
import { Badge, Btn, Card, Empty, Field, Loading, MAX_PHOTOS, Modal, Notice, PageHeader, Table, Td, TypeBadge, TypePicker, WarrantyPicker, inputCls, statusTone, warrantyText, type ItemType } from "@/components/ui";
import { errText, rpc, useLoad, type Row } from "@/lib/data";
import { supabaseBrowser } from "@/lib/supabase/client";
import { label, rupees, toPaise } from "@/lib/format";
import { photoUrl, removeProductPhoto, uploadProductPhoto } from "@/lib/photos";

async function load(id: string) {
  const db = supabaseBrowser();
  const [m, v, u, img] = await Promise.all([
    db.from("product_models").select("*").eq("id", id).single(),
    db.from("product_variants").select("*").eq("model_id", id).order("storage_gb"),
    db.from("admin_inventory_units").select("*").eq("model_id", id).order("created_at", { ascending: false }),
    db.from("product_images").select("*").eq("model_id", id).order("sort_order"),
  ]);
  for (const r of [m, v, u, img]) if (r.error) throw r.error;
  const units = (u.data ?? []) as Row[];
  // active shop sales of these phones (owner / reports only); used for "Undo sale"
  let sales: Row[] = [];
  const soldIds = units.filter((x) => x.status === "sold").map((x) => String(x.id));
  if (soldIds.length) {
    const r = await db.from("store_sales").select("id,unit_id,price_paise,payment_method,sold_at").in("unit_id", soldIds).is("voided_at", null);
    if (!r.error) sales = (r.data ?? []) as Row[];
  }
  return { model: m.data as Row, variants: (v.data ?? []) as Row[], units, images: (img.data ?? []) as Row[], sales };
}

type UnitForm = {
  id?: string; variant_id: string; condition_grade: string; battery: string; price: string; mrp: string; cost: string; imei: string;
  has_bill: boolean; has_box: boolean; accessories: string; defects: string; status: string; warranty: string;
};
const emptyUnit: UnitForm = { variant_id: "", condition_grade: "A", battery: "", price: "", mrp: "", cost: "", imei: "", has_bill: false, has_box: false, accessories: "", defects: "", status: "available", warranty: "" };
const MANUAL = ["draft", "available", "inspection", "returned_repair", "unavailable", "archived"];
const IN_STOCK = ["available", "draft", "inspection"];
const PAYMENTS: [string, string][] = [["cash", "Cash"], ["upi", "UPI"], ["card", "Card"], ["emi", "EMI"], ["other", "Other"]];

function Body({ id }: { id: string }) {
  const perms = usePerms();
  const { data, error, loading, reload } = useLoad(() => load(id), [id]);
  const [msg, setMsg] = useState<{ kind: "error" | "ok"; text: string } | null>(null);
  const [unit, setUnit] = useState<UnitForm | null>(null);
  const [vf, setVf] = useState({ storage: "128", ram: "4", color: "" });
  const [busy, setBusy] = useState(false);
  const [sell, setSell] = useState<null | { unit: Row | null; price: string; payment: string }>(null);
  const [stock, setStock] = useState<null | { from: string; qty: string; imeis: string }>(null);
  const canImei = perms.has("inventory.imei.view");
  const canCost = perms.has("inventory.cost.view");

  async function run(fn: () => Promise<unknown>, ok: string) {
    setBusy(true);
    setMsg(null);
    try { await fn(); setMsg({ kind: "ok", text: ok }); await reload(); } catch (e) { setMsg({ kind: "error", text: errText(e) }); } finally { setBusy(false); }
  }

  async function addVariant() {
    const storage = Number(vf.storage);
    if (!storage || vf.color.trim().length < 2) return setMsg({ kind: "error", text: "Storage and colour are required." });
    await run(async () => {
      const { error: e } = await supabaseBrowser().from("product_variants").insert({
        model_id: id, storage_gb: storage, ram_gb: vf.ram ? Number(vf.ram) : null, color: vf.color.trim(), status: "active",
      });
      if (e) throw e;
      setVf({ ...vf, color: "" });
    }, "Variant added.");
  }

  async function saveUnit() {
    if (!unit) return;
    const price = toPaise(unit.price);
    const mrp = toPaise(unit.mrp);
    const cost = toPaise(unit.cost);
    if (!unit.variant_id) return setMsg({ kind: "error", text: "Choose a variant." });
    if (price == null || Number.isNaN(price) || price <= 0) return setMsg({ kind: "error", text: "Enter a valid selling price." });
    if (Number.isNaN(mrp) || Number.isNaN(cost)) return setMsg({ kind: "error", text: "MRP and cost must be amounts like 12999 or 12999.50." });
    if (unit.imei && !/^\d{15}$/.test(unit.imei.trim())) return setMsg({ kind: "error", text: "IMEI must be 15 digits." });
    // a new phone is sealed: top grade, full battery, box and bill always included
    const isNew = data?.model.item_type === "new";
    const body: Row = {
      id: unit.id, variant_id: unit.variant_id, condition_grade: isNew ? "A+" : unit.condition_grade,
      battery_health_pct: isNew ? 100 : unit.battery ? Number(unit.battery) : null, selling_price_paise: price, mrp_paise: mrp,
      has_bill: isNew || unit.has_bill, has_box: isNew || unit.has_box, accessories: unit.accessories, defects_notes: isNew ? "" : unit.defects,
      warranty_months_override: unit.warranty ? Number(unit.warranty) : null,
    };
    if (!unit.id) body.status = unit.status;
    if (canCost && unit.cost !== "") body.acquisition_cost_paise = cost;
    if (canImei && unit.imei) body.imei = unit.imei.trim();
    await run(async () => {
      await rpc("admin_upsert_unit", { p: body });
      await syncListingWarranty();
      setUnit(null);
    }, unit.id ? "Saved (price changes are audited)." : "Unit created.");
  }

  /** The listing card shows one warranty: the shortest one among the phones still for sale, so it never promises more. */
  async function syncListingWarranty() {
    const db = supabaseBrowser();
    const { data: rows, error: e } = await db.from("admin_inventory_units").select("warranty_months_override,status").eq("model_id", id);
    if (e) throw e;
    const forSale = (rows ?? []).filter((r) => !["sold", "archived"].includes(String(r.status)));
    const months = forSale.length ? Math.min(...forSale.map((r) => Number(r.warranty_months_override) || 0)) : 0;
    const { error: me } = await db.from("product_models").update({ warranty_months_override: months > 0 ? months : null }).eq("id", id);
    if (me) throw me;
  }

  async function setType(t: ItemType) {
    if (t === data?.model.item_type) return;
    const word = t === "new" ? "New" : "Second-hand";
    if (!window.confirm(`Show this phone as ${word} in the app? Customers will see the ${word.toLowerCase()} terms of sale.`)) return;
    await run(async () => {
      const { error: e } = await supabaseBrowser().from("product_models").update({ item_type: t }).eq("id", id);
      if (e) throw e;
    }, `Now shown as ${word}.`);
  }

  async function setUnitStatus(u: Row, to: string) {
    const reason = window.prompt(`Reason for changing ${String(u.unit_code)} to "${label(to)}" (required, kept in the audit trail):`);
    if (!reason || reason.trim().length < 3) return;
    await run(() => rpc("admin_set_unit_status", { p_unit: u.id, p_to: to, p_reason: reason.trim() }), "Unit status updated.");
  }

  async function sellInShop() {
    if (!sell) return;
    const price = toPaise(sell.price);
    if (price == null || Number.isNaN(price) || price <= 0) return setMsg({ kind: "error", text: "Type the sale price, like 24999." });
    setBusy(true); setMsg(null);
    try {
      const r = (await rpc("admin_sell_in_shop", { p_model: id, p_unit: sell.unit ? sell.unit.id : null, p_price_paise: price, p_payment: sell.payment, p_note: "" })) as unknown as Row;
      setSell(null);
      setMsg({ kind: "ok", text: r.gone_from_app ? "Sold. No more of this phone is live, so it is no longer shown in the app." : `Sold. ${String(r.left_in_stock)} left in stock.` });
      await reload();
    } catch (e) { setMsg({ kind: "error", text: errText(e) }); } finally { setBusy(false); }
  }

  async function addStock() {
    if (!stock) return;
    const qty = Number(stock.qty);
    if (!Number.isInteger(qty) || qty < 1 || qty > 50) return setMsg({ kind: "error", text: "Add between 1 and 50 phones at a time." });
    const imeis = stock.imeis.split(/[\s,]+/).map((x) => x.trim()).filter(Boolean);
    await run(async () => {
      await rpc("admin_add_stock", { p_unit: stock.from, p_qty: qty, p_imeis: imeis.length ? imeis : null });
      setStock(null);
    }, `${qty} added to stock.`);
  }

  async function undoSale(u: Row, sale: Row) {
    const reason = window.prompt(`Undo the shop sale of ${String(u.unit_code)} (${rupees(Number(sale.price_paise))})? Type the reason (it goes back to stock as a draft):`);
    if (!reason || reason.trim().length < 3) return;
    await run(() => rpc("admin_void_store_sale", { p_sale: sale.id, p_reason: reason.trim() }), "Sale undone. The phone is back in stock as a draft: press Put live when it is ready.");
  }

  async function putLive(list: Row[]) {
    await run(async () => { for (const u of list) await rpc("admin_go_live", { p_unit: u.id }); }, list.length === 1 ? "The phone is live in the app." : `${list.length} phones are live in the app.`);
  }

  async function upload(input: HTMLInputElement) {
    const picked = input.files ? Array.from(input.files) : [];
    input.value = "";
    const room = MAX_PHOTOS - (data?.images.length ?? 0);
    const files = picked.slice(0, Math.max(0, room));
    if (picked.length > files.length) setMsg({ kind: "error", text: `A phone can have up to ${MAX_PHOTOS} photos. Delete one to add another.` });
    if (!files.length) return;
    setBusy(true);
    setMsg(null);
    const db = supabaseBrowser();
    const failed: string[] = [];
    let order = (data?.images.reduce((m, i) => Math.max(m, Number(i.sort_order) || 0), 0) ?? 0) + 1;
    let first = (data?.images.length ?? 0) === 0;
    let done = 0;
    for (const f of files) {
      try {
        const ph = await uploadProductPhoto(db, id, f);
        const ins = await db.from("product_images").insert({ model_id: id, ...ph, sort_order: order++, is_primary: first, alt: String(data?.model.name ?? "") });
        if (ins.error) throw ins.error;
        first = false;
        done++;
      } catch (e) {
        failed.push(e instanceof Error ? e.message : errText(e));
      }
    }
    setBusy(false);
    setMsg({ kind: failed.length ? "error" : "ok", text: `${done} photo${done === 1 ? "" : "s"} uploaded.${failed.length ? ` Skipped: ${failed.join(" · ")}` : ""}` });
    await reload();
  }

  async function makePrimary(imgId: string) {
    await run(async () => {
      const db = supabaseBrowser();
      const a = await db.from("product_images").update({ is_primary: false }).eq("model_id", id);
      if (a.error) throw a.error;
      const b = await db.from("product_images").update({ is_primary: true }).eq("id", imgId);
      if (b.error) throw b.error;
    }, "Primary photo set.");
  }

  async function removeImage(img: Row) {
    if (!window.confirm("Delete this photo?")) return;
    await run(async () => {
      const db = supabaseBrowser();
      const d = await db.from("product_images").delete().eq("id", img.id);
      if (d.error) throw d.error;
      await removeProductPhoto(db, img);
    }, "Photo deleted.");
  }

  if (error) return <Notice>{error}</Notice>;
  if (loading && !data) return <Loading />;
  if (!data) return null;
  const { model, variants, units, images, sales } = data;
  const inStock = units.filter((u) => IN_STOCK.includes(String(u.status)));
  const liveUnits = units.filter((u) => u.status === "available");
  const drafts = units.filter((u) => u.status === "draft");
  const soldCount = units.filter((u) => u.status === "sold").length;
  const canSell = perms.has("inventory.adjust");
  const canLive = perms.has("products.publish") && perms.has("inventory.adjust");
  const showPutLive = canLive && drafts.length > 0 && images.length >= 2 && model.status !== "archived";
  const pub = (path: string) => photoUrl(supabaseBrowser(), path);
  const vName = (u: Row) => `${String(u.storage_gb)}GB · ${String(u.color)}`;
  const unitActions = (u: Row) => (
                  <div className="flex flex-wrap gap-1.5">
                    {canSell && IN_STOCK.includes(String(u.status)) && (
                      <Btn onClick={() => setSell({ unit: u, price: String(Number(u.selling_price_paise) / 100), payment: "cash" })}>Sold in shop</Btn>
                    )}
                    {canSell && u.status === "sold" && sales.some((x) => x.unit_id === u.id) && (
                      <Btn kind="ghost" onClick={() => void undoSale(u, sales.find((x) => x.unit_id === u.id) as Row)}>Undo sale</Btn>
                    )}
                    {perms.has("products.update") && !["sold", "reserved"].includes(String(u.status)) && (
                      <Btn kind="ghost" onClick={() => setUnit({
                        id: String(u.id), variant_id: String(u.variant_id), condition_grade: String(u.condition_grade), battery: String(u.battery_health_pct ?? ""),
                        price: String(Number(u.selling_price_paise) / 100), mrp: u.mrp_paise ? String(Number(u.mrp_paise) / 100) : "",
                        cost: u.acquisition_cost_paise != null ? String(Number(u.acquisition_cost_paise) / 100) : "", imei: "", has_bill: Boolean(u.has_bill), has_box: Boolean(u.has_box),
                        accessories: String(u.accessories ?? ""), defects: String(u.defects_notes ?? ""), status: String(u.status), warranty: String(u.warranty_months_override ?? ""),
                      })}>Edit</Btn>
                    )}
                    {perms.has("inventory.adjust") && !["sold", "reserved"].includes(String(u.status)) && (
                      <select aria-label="Change status" className="rounded-lg border border-neutral-300 px-1 py-1 text-xs" value="" onChange={(e) => e.target.value && setUnitStatus(u, e.target.value)}>
                        <option value="">Status…</option>
                        {MANUAL.filter((s) => s !== u.status).map((s) => <option key={s} value={s}>{label(s)}</option>)}
                      </select>
                    )}
                  </div>
  );

  return (
    <>
      <PageHeader title={String(model.name)} subtitle={`Status: ${label(String(model.status))}`} actions={<><TypeBadge type={model.item_type} /><Link href="/products"><Btn kind="ghost">All phones</Btn></Link></>} />
      {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}
      {(() => {
        const activeVariants = variants.filter((v) => v.status === "active").length;
        const available = units.filter((u) => u.status === "available").length;
        const checks: [boolean, string][] = [
          [activeVariants > 0, "Storage and colour added"],
          [units.length > 0, "A phone unit with a price added"],
          [available > 0, "At least one unit is set to Available (a Draft unit is never shown)"],
          [model.status === "published", "Phone is published"],
          [images.length > 0, "At least one photo (recommended)"],
        ];
        const live = activeVariants > 0 && available > 0 && model.status === "published";
        return (
          <div className={`mb-4 rounded-2xl border p-4 text-sm ${live ? "border-green-200 bg-green-50" : "border-amber-200 bg-amber-50"}`}>
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <strong>{live ? "This phone is live in the app." : "Customers cannot see this phone yet."}</strong>
              {showPutLive && <Btn disabled={busy} onClick={() => void putLive(drafts)}>Put live{drafts.length > 1 ? ` (${drafts.length})` : ""}</Btn>}
              {!showPutLive && model.status !== "published" && model.status !== "archived" && perms.has("products.publish") && (
                <Btn disabled={busy} onClick={() => run(async () => { const { error: e } = await supabaseBrowser().from("product_models").update({ status: "published", published_at: new Date().toISOString() }).eq("id", id); if (e) throw e; }, "Published.")}>Publish now</Btn>
              )}
            </div>
            <ul className="space-y-0.5">{checks.map(([ok, text]) => <li key={text}>{ok ? "✅" : "⬜"} {text}</li>)}</ul>
          </div>
        );
      })()}

      <div className="space-y-4">
        <Card title="New or second-hand?">
          <TypePicker value={model.item_type === "new" ? "new" : "used"} onChange={(v) => void setType(v)} disabled={busy || !perms.has("products.update")} />
        </Card>

        <Card title={`Photos · ${images.length}/${MAX_PHOTOS} (the first one is the cover)`}>
          <div className="flex flex-wrap gap-3">
            {images.map((i) => (
              <div key={String(i.id)} className="w-28">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={pub(String(i.storage_path))} alt={String(i.alt ?? "")} className="h-28 w-28 rounded-xl border border-neutral-200 object-cover" />
                <div className="mt-1 flex items-center justify-between text-xs">
                  {i.is_primary ? <Badge tone="green">Primary</Badge> : perms.has("products.update") ? <button className="underline" onClick={() => makePrimary(String(i.id))}>Make primary</button> : null}
                  {perms.has("products.update") && <button className="text-red-700" aria-label="Delete photo" onClick={() => removeImage(i)}>Delete</button>}
                </div>
              </div>
            ))}
            {images.length === 0 && <p className="text-sm text-neutral-500">No photos yet. Phones without photos look unfinished in the shop.</p>}
          </div>
          {perms.has("products.update") && images.length < MAX_PHOTOS && (
            <div className="mt-3"><input aria-label="Upload photos" type="file" accept="image/jpeg,image/png,image/webp" multiple disabled={busy} onChange={(e) => void upload(e.target)} /></div>
          )}
        </Card>

        <Card title="Variants (storage / colour)">
          <div className="mb-3 flex flex-wrap gap-2">
            {variants.length === 0 && <span className="text-sm text-neutral-500">Add a variant before adding units.</span>}
            {variants.map((v) => <Badge key={String(v.id)}>{String(v.storage_gb)}GB / {String(v.ram_gb ?? "-")}GB · {String(v.color)}</Badge>)}
          </div>
          {perms.has("products.update") && (
            <div className="grid max-w-2xl gap-2 sm:grid-cols-4">
              <Field label="Storage (GB)"><input className={inputCls} inputMode="numeric" value={vf.storage} onChange={(e) => setVf({ ...vf, storage: e.target.value })} /></Field>
              <Field label="RAM (GB)"><input className={inputCls} inputMode="numeric" value={vf.ram} onChange={(e) => setVf({ ...vf, ram: e.target.value })} /></Field>
              <Field label="Colour"><input className={inputCls} value={vf.color} onChange={(e) => setVf({ ...vf, color: e.target.value })} /></Field>
              <div className="flex items-end"><Btn disabled={busy} onClick={addVariant}>Add variant</Btn></div>
            </div>
          )}
        </Card>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-lg font-bold">Stock</h2>
            <div className="text-sm text-neutral-600">
              <b className={inStock.length === 0 ? "text-red-700" : "text-neutral-900"}>{inStock.length === 0 ? "Out of stock" : `${inStock.length} in stock`}</b>
              {" · "}{liveUnits.length} live in the app{drafts.length ? ` · ${drafts.length} waiting (draft)` : ""}{soldCount ? ` · ${soldCount} sold` : ""}
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            {canSell && inStock.length > 0 && <Btn onClick={() => setSell({ unit: null, price: String(Number((liveUnits[0] ?? inStock[0]).selling_price_paise) / 100), payment: "cash" })}>Sold in shop</Btn>}
            {perms.has("products.create") && units.length > 0 && <Btn kind="ghost" onClick={() => setStock({ from: String((inStock[0] ?? units[0]).id), qty: "1", imeis: "" })}>Add stock</Btn>}
            {perms.has("products.create") && <Btn kind="ghost" disabled={variants.length === 0} onClick={() => setUnit({ ...emptyUnit, status: perms.has("products.publish") ? "available" : "draft", variant_id: String(variants[0]?.id ?? "") })}>{units.length ? "Add a different unit" : "Add the first unit"}</Btn>}
          </div>
        </div>
        {units.length === 0 ? <Empty>No phone units yet. Add storage and colour above, then press “Add another unit”.</Empty> : (<>
          <ul className="space-y-3 sm:hidden">
            {units.map((u) => (
              <li key={String(u.id)} className="rounded-2xl border border-neutral-200 bg-white p-4 shadow-sm">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-lg font-bold">{rupees(Number(u.selling_price_paise))}</div>
                    <div className="text-sm text-neutral-600">{vName(u)}{model.item_type === "new" ? " · Sealed" : ` · Grade ${String(u.condition_grade)}${u.battery_health_pct ? ` · ${String(u.battery_health_pct)}%` : ""}`}</div>
                    <div className={`text-xs font-semibold ${Number(u.warranty_months_override) > 0 ? "text-green-700" : "text-neutral-500"}`}>{warrantyText(u.warranty_months_override)}</div>
                    <div className="font-mono text-xs text-neutral-400">{String(u.unit_code)}{u.imei_masked ? ` · ${String(u.imei_masked)}` : ""}</div>
                  </div>
                  <Badge tone={statusTone(String(u.status))}>{label(String(u.status))}</Badge>
                </div>
                <div className="mt-3">{unitActions(u)}</div>
              </li>
            ))}
          </ul>
          <div className="hidden sm:block">
          <Table head={["Code", "Variant", "Grade", "Battery", "Warranty", "Price", "IMEI", "Status", ""]}>
            {units.map((u) => (
              <tr key={String(u.id)}>
                <Td className="font-mono text-xs">{String(u.unit_code)}</Td>
                <Td>{vName(u)}</Td>
                <Td>{String(u.condition_grade)}</Td>
                <Td>{u.battery_health_pct ? `${String(u.battery_health_pct)}%` : "-"}</Td>
                <Td className="whitespace-nowrap">{Number(u.warranty_months_override) > 0 ? `${Number(u.warranty_months_override)} mo` : "None"}</Td>
                <Td>{rupees(Number(u.selling_price_paise))}{canCost && u.acquisition_cost_paise != null ? <div className="text-xs text-neutral-500">cost {rupees(Number(u.acquisition_cost_paise))}</div> : null}</Td>
                <Td className="font-mono text-xs">{String(u.imei_masked ?? "-")}</Td>
                <Td><Badge tone={statusTone(String(u.status))}>{label(String(u.status))}</Badge></Td>
                <Td>{unitActions(u)}</Td>
              </tr>
            ))}
          </Table>
          </div>
        </>)}
      </div>

      {sell && (
        <Modal title="Sold in shop" onClose={() => setSell(null)}>
          <div className="space-y-3">
            <p className="text-sm text-neutral-600">{sell.unit ? `${String(sell.unit.unit_code)} · ${vName(sell.unit)}` : `The oldest ${String(model.name)} in stock is marked sold.`} It is taken out of stock{inStock.length === 1 ? " and, as it is the last one, removed from the app" : ""}.</p>
            <Field label="Sold for (₹)"><input className={inputCls} inputMode="decimal" autoFocus value={sell.price} onChange={(e) => setSell({ ...sell, price: e.target.value })} onKeyDown={(e) => { if (e.key === "Enter") void sellInShop(); }} /></Field>
            <Field label="Paid by">
              <div className="flex flex-wrap gap-2">{PAYMENTS.map(([v, l]) => (
                <button key={v} type="button" onClick={() => setSell({ ...sell, payment: v })}
                  className={`rounded-xl px-3.5 py-2 text-sm font-semibold ${sell.payment === v ? "bg-[#D7263D] text-white" : "border border-neutral-300 bg-white"}`}>{l}</button>))}</div>
            </Field>
            <div className="flex gap-2"><Btn disabled={busy} onClick={sellInShop}>{busy ? "Saving…" : "Mark sold"}</Btn><Btn kind="ghost" onClick={() => setSell(null)}>Cancel</Btn></div>
          </div>
        </Modal>
      )}

      {stock && (
        <Modal title="Add stock" onClose={() => setStock(null)}>
          <div className="space-y-3">
            <Field label="Same as"><select className={inputCls} value={stock.from} onChange={(e) => setStock({ ...stock, from: e.target.value })}>
              {units.map((u) => <option key={String(u.id)} value={String(u.id)}>{vName(u)} · {rupees(Number(u.selling_price_paise))}{model.item_type === "new" ? "" : ` · ${String(u.condition_grade)}`} · {String(u.unit_code)}</option>)}</select></Field>
            <Field label="How many"><input className={inputCls} inputMode="numeric" value={stock.qty} onChange={(e) => setStock({ ...stock, qty: e.target.value })} /></Field>
            {canImei && <Field label="IMEIs (optional: one per line, or scan them)" hint="Each new phone gets the next IMEI; leave empty to add them later.">
              <textarea className={inputCls} rows={3} inputMode="numeric" value={stock.imeis} onChange={(e) => setStock({ ...stock, imeis: e.target.value })} /></Field>}
            <p className="text-xs text-neutral-500">Price, grade, warranty and the rest are copied. {model.status === "published" && images.length >= 2 ? "They go live in the app straight away." : "They wait as drafts until the phone has 2 photos and is put live."}</p>
            <div className="flex gap-2"><Btn disabled={busy} onClick={addStock}>{busy ? "Adding…" : "Add to stock"}</Btn><Btn kind="ghost" onClick={() => setStock(null)}>Cancel</Btn></div>
          </div>
        </Modal>
      )}

      {unit && (
        <Modal title={unit.id ? "Edit unit" : "Add unit"} onClose={() => setUnit(null)}>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Variant"><select className={inputCls} value={unit.variant_id} disabled={Boolean(unit.id)} onChange={(e) => setUnit({ ...unit, variant_id: e.target.value })}>
              {variants.map((v) => <option key={String(v.id)} value={String(v.id)}>{String(v.storage_gb)}GB · {String(v.color)}</option>)}</select></Field>
            {model.item_type !== "new" && <Field label="Condition grade"><select className={inputCls} value={unit.condition_grade} onChange={(e) => setUnit({ ...unit, condition_grade: e.target.value })}>{["A+", "A", "B", "C"].map((g) => <option key={g}>{g}</option>)}</select></Field>}
            <Field label="Selling price (₹)"><input className={inputCls} inputMode="decimal" value={unit.price} onChange={(e) => setUnit({ ...unit, price: e.target.value })} /></Field>
            <Field label="MRP (₹)"><input className={inputCls} inputMode="decimal" value={unit.mrp} onChange={(e) => setUnit({ ...unit, mrp: e.target.value })} /></Field>
            {model.item_type !== "new" && <Field label="Battery health (%)"><input className={inputCls} inputMode="numeric" value={unit.battery} onChange={(e) => setUnit({ ...unit, battery: e.target.value })} /></Field>}
            <div className="sm:col-span-2"><WarrantyPicker value={unit.warranty} onChange={(v) => setUnit({ ...unit, warranty: v })} isNew={model.item_type === "new"} /></div>
            {canCost && <Field label="Acquisition cost (₹)" hint="Never shown to customers"><input className={inputCls} inputMode="decimal" value={unit.cost} onChange={(e) => setUnit({ ...unit, cost: e.target.value })} /></Field>}
            {canImei && <Field label="IMEI (15 digits)" hint={unit.id ? "Leave blank to keep the stored value" : undefined}><input className={inputCls} inputMode="numeric" value={unit.imei} onChange={(e) => setUnit({ ...unit, imei: e.target.value })} autoComplete="off" /></Field>}
            <Field label="Accessories"><input className={inputCls} value={unit.accessories} onChange={(e) => setUnit({ ...unit, accessories: e.target.value })} /></Field>
            {model.item_type !== "new" && <>
            <Field label="Defects / notes (shown to customers)"><input className={inputCls} value={unit.defects} onChange={(e) => setUnit({ ...unit, defects: e.target.value })} /></Field>
            <label className="flex min-h-11 items-center gap-3 text-sm"><input type="checkbox" className="h-5 w-5" checked={unit.has_bill} onChange={(e) => setUnit({ ...unit, has_bill: e.target.checked })} />Original bill</label>
            <label className="flex min-h-11 items-center gap-3 text-sm"><input type="checkbox" className="h-5 w-5" checked={unit.has_box} onChange={(e) => setUnit({ ...unit, has_box: e.target.checked })} />Original box</label>
            </>}
            {!unit.id && (
              <Field label="Start as" hint="Available publishes the unit to the shop immediately"><select className={inputCls} value={unit.status} onChange={(e) => setUnit({ ...unit, status: e.target.value })}>
                <option value="draft">Draft</option>{perms.has("products.publish") && <option value="available">Available (publish now)</option>}</select></Field>
            )}
          </div>
          <div className="mt-4 flex gap-2"><Btn disabled={busy} onClick={saveUnit}>Save unit</Btn><Btn kind="ghost" onClick={() => setUnit(null)}>Cancel</Btn></div>
        </Modal>
      )}
    </>
  );
}

export default function ModelPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return <Guard perm="products.read"><Body id={id} /></Guard>;
}

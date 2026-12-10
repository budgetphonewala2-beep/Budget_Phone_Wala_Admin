"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Guard, usePerms } from "@/components/shell";
import { Badge, Btn, Empty, Loading, Notice, PageHeader, Table, Tabs, Td, TypeBadge, inputCls } from "@/components/ui";
import { errText, rpc, useLoad, type Row } from "@/lib/data";
import { supabaseBrowser } from "@/lib/supabase/client";
import { label } from "@/lib/format";

async function load() {
  const db = supabaseBrowser();
  const [models, brands, variants, units, images] = await Promise.all([
    db.from("product_models").select("id,name,status,network,release_year,brand_id,item_type").order("created_at", { ascending: false }),
    db.from("brands").select("id,name,is_active"),
    db.from("product_variants").select("id,model_id,status,storage_gb,color"),
    db.from("admin_inventory_units").select("model_id,status,battery_health_pct,imei_masked,acquisition_cost_paise").limit(5000),
    db.from("product_images").select("model_id").not("model_id", "is", null).limit(5000),
  ]);
  for (const r of [models, brands, variants, units, images]) if (r.error) throw r.error;
  return {
    models: (models.data ?? []) as Row[], brands: (brands.data ?? []) as Row[], variants: (variants.data ?? []) as Row[],
    units: (units.data ?? []) as Row[], images: (images.data ?? []) as Row[],
  };
}

type Data = Awaited<ReturnType<typeof load>>;

/** What a listing still needs so it looks complete in the app and works with the barcode scanner and the profit report. */
function missing(d: Data, m: Row, canCost: boolean): string[] {
  const units = d.units.filter((u) => u.model_id === m.id && !["sold", "archived"].includes(String(u.status)));
  const photos = d.images.filter((i) => i.model_id === m.id).length;
  const out: string[] = [];
  const brand = d.brands.find((b) => b.id === m.brand_id);
  const variants = d.variants.filter((v) => v.model_id === m.id);
  if (!brand || String(brand.name).toLowerCase() === "other") out.push("brand");
  if (variants.some((v) => v.storage_gb == null)) out.push("storage");
  if (variants.some((v) => !v.color || String(v.color).toLowerCase() === "not set")) out.push("colour");
  if (photos < 2) out.push(photos === 0 ? "no photos" : "only 1 photo");
  if (m.item_type !== "new" && units.some((u) => !u.battery_health_pct)) out.push("battery %");
  if (units.some((u) => !u.imei_masked)) out.push("IMEI (scan it)");
  if (canCost && units.some((u) => u.acquisition_cost_paise == null)) out.push("bought-for price");
  return out;
}

/** Why a phone is or is not visible in the app. The app lists a model only when it is published, its brand is active, and it has an available unit. */
function shopState(d: Data, m: Row): { live: boolean; why: string } {
  const brand = d.brands.find((b) => b.id === m.brand_id);
  const variants = d.variants.filter((v) => v.model_id === m.id && v.status === "active");
  const units = d.units.filter((u) => u.model_id === m.id);
  const available = units.filter((u) => u.status === "available").length;
  if (m.status === "archived") return { live: false, why: "Archived" };
  if (brand && brand.is_active === false) return { live: false, why: "Brand is switched off" };
  if (variants.length === 0) return { live: false, why: "Add storage and colour" };
  if (units.length === 0) return { live: false, why: "Add a phone unit with a price" };
  if (available === 0) return { live: false, why: units.some((u) => u.status === "draft") ? "Unit is still a draft: set it to Available" : "No unit is available" };
  if (m.status !== "published") return { live: false, why: "Not published yet" };
  return { live: true, why: `${available} in stock` };
}

function Body() {
  const perms = usePerms();
  const { data, error, loading, reload } = useLoad(load, []);
  const [msg, setMsg] = useState<string | null>(null);
  type T = "all" | "used" | "new" | "needs" | "hidden" | "soldout" | "removed";
  // the page only renders after permissions load in the browser, so reading ?tab= here is safe
  const [tab, setTab] = useState<T>(() => {
    const t = typeof window === "undefined" ? null : new URLSearchParams(window.location.search).get("tab");
    return (["used", "new", "needs", "hidden", "soldout", "removed"].includes(String(t)) ? t : "all") as T;
  });
  const [query, setQuery] = useState("");
  const [finding, setFinding] = useState(false);
  const router = useRouter();

  /** A barcode scanner types the IMEI (or a U- code) and presses Enter: open that phone. */
  async function findByCode() {
    const raw = query.trim();
    const digits = raw.replace(/\D/g, "");
    if (!(digits.length === 15 || /^u-?\d{1,8}$/i.test(raw))) return;
    setFinding(true); setMsg(null);
    try {
      const r = (await rpc("admin_scan_imei", { p_code: raw })) as unknown as Row;
      const unit = (r.unit ?? null) as Row | null;
      if (r.found && unit?.model_id) router.push(`/products/${String(unit.model_id)}`);
      else setMsg(String(r.reason ?? "No phone with this IMEI in the admin yet."));
    } catch (e) { setMsg(errText(e)); } finally { setFinding(false); }
  }
  const canCost = perms.has("inventory.cost.view");

  async function setStatus(id: string, status: string) {
    setMsg(null);
    const patch: Row = { status };
    if (status === "published") patch.published_at = new Date().toISOString();
    const { error: e } = await supabaseBrowser().from("product_models").update(patch).eq("id", id);
    if (e) setMsg(errText(e));
    else await reload();
  }

  const brandName = (id: unknown) => String(data?.brands.find((b) => b.id === id)?.name ?? "-");
  const models = (data?.models ?? []).filter((m) => m.status !== "archived");
  const count = (fn: (m: Row) => boolean) => models.filter(fn).length;
  const inStock = (m: Row) => (data?.units ?? []).filter((u) => u.model_id === m.id && ["available", "draft", "inspection"].includes(String(u.status))).length;
  const soldOut = (m: Row) => inStock(m) === 0 && (data?.units ?? []).some((u) => u.model_id === m.id && u.status === "sold");
  const stockText = (m: Row) => {
    const n = inStock(m);
    return n > 0 ? <span className="font-semibold">{n} in stock</span> : <span className="font-semibold text-red-700">{soldOut(m) ? "Sold out" : "No stock"}</span>;
  };
  const q = query.trim().toLowerCase();
  const shown = !data ? [] : (data.models as Row[]).filter((m) => {
    if (tab === "removed") { if (m.status !== "archived") return false; }
    else if (m.status === "archived") return false;
    if (tab === "used" && m.item_type === "new") return false;
    if (tab === "new" && m.item_type !== "new") return false;
    if (tab === "hidden" && shopState(data, m).live) return false;
    if (tab === "needs" && missing(data, m, canCost).length === 0) return false;
    if (tab === "soldout" && !soldOut(m)) return false;
    return !q || `${brandName(m.brand_id)} ${String(m.name)}`.toLowerCase().includes(q);
  });

  const actions = (m: Row) => (
    <div className="flex flex-wrap gap-1.5">
      <Link href={`/products/${String(m.id)}`}><Btn kind="ghost">Open</Btn></Link>
      {m.status !== "published" && m.status !== "archived" && perms.has("products.publish") && <Btn kind="ghost" onClick={() => setStatus(String(m.id), "published")}>Publish</Btn>}
      {m.status === "published" && perms.has("products.publish") && <Btn kind="ghost" onClick={() => setStatus(String(m.id), "draft")}>Hide</Btn>}
      {m.status === "archived" && perms.has("products.archive") && <Btn kind="ghost" onClick={() => setStatus(String(m.id), "draft")}>Bring back</Btn>}
      {m.status !== "archived" && perms.has("products.archive") && <Btn kind="danger" onClick={() => { if (window.confirm(`Remove ${String(m.name)} from the shop? Order history is kept, and you can bring it back from the Removed tab.`)) void setStatus(String(m.id), "archived"); }}>Remove</Btn>}
    </div>
  );
  const state = (m: Row) => {
    const st = shopState(data as Data, m);
    return (
      <>
        <Badge tone={st.live ? "green" : m.status === "archived" ? "red" : "amber"}>{st.live ? "Live in app" : m.status === "archived" ? "Removed" : label(String(m.status)) === "Published" ? "Published, not visible" : "Not visible"}</Badge>
        <div className="mt-0.5 text-xs text-neutral-500">{st.why}</div>
        {m.status !== "archived" && missing(data as Data, m, canCost).length > 0 && (
          <div className="mt-1 text-xs font-semibold text-amber-700">Add: {missing(data as Data, m, canCost).join(" · ")}</div>
        )}
      </>
    );
  };

  return (
    <>
      <PageHeader title="Phones" subtitle="Everything you sell, new and second-hand. “Live in app” means customers can see it; otherwise it says what is missing."
        actions={perms.has("products.create") ? <Link href="/products/new"><Btn>+ Add a phone</Btn></Link> : null} />
      {(error || msg) && <Notice>{error ?? msg}</Notice>}
      {loading && !data && <Loading />}
      {data && (
        <>
          <Tabs value={tab} onChange={setTab} items={[
            { v: "all", label: "All", count: count(() => true) },
            { v: "used", label: "Second-hand", count: count((m) => m.item_type !== "new") },
            { v: "new", label: "New", count: count((m) => m.item_type === "new") },
            { v: "hidden", label: "Not visible", count: count((m) => !shopState(data, m).live) },
            { v: "needs", label: "Needs details", count: count((m) => missing(data, m, canCost).length > 0) },
            { v: "soldout", label: "Sold out", count: count(soldOut) },
            { v: "removed", label: "Removed", count: data.models.filter((m) => m.status === "archived").length },
          ]} />
          <input className={`${inputCls} mb-3 max-w-md`} type="search" placeholder="Search phones, or scan / type an IMEI…" aria-label="Search phones or IMEI" value={query} disabled={finding}
            onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") void findByCode(); }} />
          {shown.length === 0 ? (
            <Empty>{data.models.length === 0 ? "No phones yet. Press “+ Add a phone” to add your first one." : "No phones here."}</Empty>
          ) : (
            <>
              {/* phone: one card per phone */}
              <ul className="space-y-3 sm:hidden">
                {shown.map((m) => {
                  const photos = data.images.filter((i) => i.model_id === m.id).length;
                  return (
                    <li key={String(m.id)} className="rounded-2xl border border-neutral-200 bg-white p-4 shadow-sm">
                      <div className="flex items-start justify-between gap-2">
                        <Link href={`/products/${String(m.id)}`} className="min-w-0">
                          <div className="truncate text-base font-bold">{brandName(m.brand_id)} {String(m.name)}</div>
                          <div className="text-xs text-neutral-500">{String(m.network ?? "")}{m.release_year ? ` · ${String(m.release_year)}` : ""} · {photos} photo{photos === 1 ? "" : "s"}</div>
                          <div className="text-sm">{stockText(m)}</div>
                        </Link>
                        <TypeBadge type={m.item_type} />
                      </div>
                      <div className="mt-2">{state(m)}</div>
                      <div className="mt-3">{actions(m)}</div>
                    </li>
                  );
                })}
              </ul>
              <div className="hidden sm:block">
                <Table head={["Phone", "Type", "Brand", "Stock", "Photos", "In the app", ""]}>
                  {shown.map((m) => {
                    const photos = data.images.filter((i) => i.model_id === m.id).length;
                    return (
                      <tr key={String(m.id)}>
                        <Td>
                          <Link className="font-semibold text-[#D7263D] underline" href={`/products/${String(m.id)}`}>{String(m.name)}</Link>
                          <div className="text-xs text-neutral-500">{String(m.network ?? "")}{m.release_year ? ` · ${String(m.release_year)}` : ""}</div>
                        </Td>
                        <Td><TypeBadge type={m.item_type} /></Td>
                        <Td>{brandName(m.brand_id)}</Td>
                        <Td className="whitespace-nowrap">{stockText(m)}</Td>
                        <Td>{photos === 0 ? <span className="text-amber-700">None</span> : photos}</Td>
                        <Td>{state(m)}</Td>
                        <Td>{actions(m)}</Td>
                      </tr>
                    );
                  })}
                </Table>
              </div>
            </>
          )}
        </>
      )}
    </>
  );
}

export default function ProductsPage() {
  return <Guard perm="products.read"><Body /></Guard>;
}

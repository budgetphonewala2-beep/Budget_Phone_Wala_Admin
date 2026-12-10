"use client";
import Link from "next/link";
import { useMemo, useState } from "react";
import { Guard } from "@/components/shell";
import { Badge, Btn, Empty, Loading, Notice, Stat, Table, Tabs, Td, TypeBadge, inputCls } from "@/components/ui";
import { rpc, useLoad, type Row } from "@/lib/data";
import { label, rupees } from "@/lib/format";
import { download, toCsv } from "@/lib/csv";

type Range = "today" | "7d" | "month" | "last_month" | "year" | "all" | "custom";
type Report = {
  can_cost: boolean;
  added: { count: number; new: number; used: number; cost_paise: number | null };
  sold: { count: number; app: number; shop: number; revenue_paise: number; cost_paise: number | null; profit_paise: number | null; without_cost: number };
  stock: { count: number; live: number; value_paise: number; cost_paise: number | null; over_30_days: number; over_60_days: number };
  by_model: Row[]; sales: Row[]; stock_list: Row[];
};

const IST = (d: Date) => new Date(d.toLocaleString("en-US", { timeZone: "Asia/Kolkata" }));
function bounds(r: Range, from: string, to: string): [Date, Date, string] {
  const now = IST(new Date());
  const day = (y: number, m: number, d: number) => new Date(Date.UTC(y, m, d) - 330 * 60000); // midnight IST
  const y = now.getFullYear(), m = now.getMonth(), d = now.getDate();
  const end = day(y, m, d + 1);
  switch (r) {
    case "today": return [day(y, m, d), end, "Today"];
    case "7d": return [day(y, m, d - 6), end, "Last 7 days"];
    case "month": return [day(y, m, 1), end, now.toLocaleString("en-IN", { month: "long", year: "numeric" })];
    case "last_month": return [day(y, m - 1, 1), day(y, m, 1), new Date(y, m - 1, 1).toLocaleString("en-IN", { month: "long", year: "numeric" })];
    case "year": return [day(y, 0, 1), end, String(y)];
    case "all": return [new Date("2020-01-01T00:00:00Z"), end, "All time"];
    default: {
      const [fy, fm, fd] = (from || "2020-01-01").split("-").map(Number);
      const [ty, tm, td] = (to || `${y}-${m + 1}-${d}`).split("-").map(Number);
      return [day(fy, fm - 1, fd), day(ty, tm - 1, td + 1), `${from || "start"} to ${to || "today"}`];
    }
  }
}
const days = (n: unknown) => (Number(n) === 0 ? "today" : `${Number(n)} day${Number(n) === 1 ? "" : "s"}`);
const when = (iso: unknown) => new Date(String(iso)).toLocaleString("en-IN", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });

function Body() {
  const [range, setRange] = useState<Range>("month");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [tab, setTab] = useState<"sales" | "models" | "stock">("sales");
  const [q, setQ] = useState("");
  const [start, end, title] = useMemo(() => bounds(range, from, to), [range, from, to]);
  const { data, error, loading } = useLoad(() => rpc<Report>("admin_stock_report", { p_from: start.toISOString(), p_to: end.toISOString() }), [start.getTime(), end.getTime()]);

  const match = (r: Row) => !q || JSON.stringify(r).toLowerCase().includes(q.toLowerCase());
  const sales = (data?.sales ?? []).filter(match);
  const stock = (data?.stock_list ?? []).filter(match);
  const models = (data?.by_model ?? []).filter(match);
  const money = (p: unknown) => (p == null ? "-" : rupees(Number(p)));

  function exportCsv() {
    if (!data) return;
    const name = title.replace(/\s+/g, "-").toLowerCase();
    if (tab === "sales") download(`sales-${name}.csv`, toCsv(sales.map((s) => ({
      date: when(s.sold_at), channel: s.channel === "app" ? "App order" : "Shop", reference: s.ref, customer: s.customer, phone: s.title,
      storage_gb: s.storage_gb, colour: s.color, type: s.item_type === "new" ? "New" : "Second-hand", imei: s.imei ?? "", price: Number(s.price_paise) / 100,
      cost: s.cost_paise == null ? "" : Number(s.cost_paise) / 100, profit: s.profit_paise == null ? "" : Number(s.profit_paise) / 100,
    }))));
    else if (tab === "stock") download(`stock-${new Date().toISOString().slice(0, 10)}.csv`, toCsv(stock.map((s) => ({
      code: s.unit_code, phone: s.title, storage_gb: s.storage_gb, colour: s.color, type: s.item_type === "new" ? "New" : "Second-hand", grade: s.grade,
      status: s.status === "available" ? "Live in app" : label(String(s.status)), imei: s.imei ?? "", price: Number(s.price_paise) / 100,
      cost: s.cost_paise == null ? "" : Number(s.cost_paise) / 100, added: new Date(String(s.added_at)).toLocaleDateString("en-IN"), days_in_stock: s.days,
    }))));
    else download(`models-${name}.csv`, toCsv(models.map((m) => ({ phone: m.name, type: m.item_type === "new" ? "New" : "Second-hand", added: m.added, sold: m.sold,
      in_stock: m.in_stock, revenue: Number(m.revenue_paise) / 100, profit: m.profit_paise == null ? "" : Number(m.profit_paise) / 100 }))));
  }

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Stock &amp; sales</h1>
          <p className="text-sm text-neutral-500">{title}: phones added, sold in the app and at the shop, money and profit.</p>
        </div>
        <Link href="/products"><Btn>Open Phones</Btn></Link>
      </div>
      <Tabs value={range} onChange={setRange} items={[
        { v: "today", label: "Today" }, { v: "7d", label: "7 days" }, { v: "month", label: "This month" }, { v: "last_month", label: "Last month" },
        { v: "year", label: "This year" }, { v: "all", label: "All time" }, { v: "custom", label: "Dates…" },
      ]} />
      {range === "custom" && (
        <div className="mb-3 flex flex-wrap items-center gap-2 text-sm">
          <input type="date" className={`${inputCls} w-auto`} value={from} onChange={(e) => setFrom(e.target.value)} aria-label="From" />
          <span>to</span>
          <input type="date" className={`${inputCls} w-auto`} value={to} onChange={(e) => setTo(e.target.value)} aria-label="To" />
        </div>
      )}
      {error && <Notice>{error}</Notice>}
      {loading && !data && <Loading />}
      {data && (
        <>
          <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Stat label="Phones added" value={data.added.count} hint={`${data.added.used} second-hand · ${data.added.new} new${data.added.cost_paise != null ? ` · bought for ${rupees(data.added.cost_paise)}` : ""}`} />
            <Stat label="Phones sold" value={data.sold.count} hint={`${data.sold.shop} at the shop · ${data.sold.app} in the app`} />
            <Stat label="Sales" value={rupees(data.sold.revenue_paise)} hint={data.sold.count ? `average ${rupees(Math.round(data.sold.revenue_paise / data.sold.count))}` : "no sales yet"} />
            <Stat label="Profit" value={data.sold.profit_paise == null ? "-" : rupees(data.sold.profit_paise)}
              hint={data.sold.profit_paise == null ? "only the owner sees profit" : data.sold.without_cost ? `${data.sold.without_cost} sold without a purchase price` : "price minus what you paid"} />
            <Stat label="In stock now" value={data.stock.count} hint={`${data.stock.live} live in the app · ${data.stock.count - data.stock.live} hidden`} />
            <Stat label="Stock value" value={rupees(data.stock.value_paise)} hint={data.stock.cost_paise != null ? `you paid ${rupees(data.stock.cost_paise)}` : "at selling price"} />
            <Stat label="In stock 30+ days" value={data.stock.over_30_days} hint={`${data.stock.over_60_days} for 60+ days`} />
            <Stat label="Expected profit in stock" value={data.stock.cost_paise == null ? "-" : rupees(data.stock.value_paise - data.stock.cost_paise)} hint="if all sell at the listed price" />
          </div>

          <div className="mb-3 flex flex-wrap items-center gap-2">
            <Tabs value={tab} onChange={setTab} items={[
              { v: "sales", label: "Sold", count: data.sales.length }, { v: "models", label: "By model", count: data.by_model.length },
              { v: "stock", label: "In stock", count: data.stock_list.length },
            ]} />
          </div>
          <div className="mb-3 flex flex-wrap gap-2">
            <input className={`${inputCls} max-w-xs`} type="search" placeholder="Search phone, IMEI, customer…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search" />
            <Btn kind="ghost" onClick={exportCsv}>Download Excel (CSV)</Btn>
          </div>

          {tab === "sales" && (sales.length === 0 ? <Empty>No phones sold in this period.</Empty> : (
            <>
              <ul className="space-y-2 sm:hidden">
                {sales.map((s, i) => (
                  <li key={i} className="rounded-xl border border-neutral-200 bg-white p-3 text-sm">
                    <div className="flex justify-between gap-2"><strong>{String(s.title)}</strong><strong>{money(s.price_paise)}</strong></div>
                    <div className="text-neutral-600">{String(s.storage_gb)} GB · {String(s.color)} · {s.channel === "app" ? `App ${String(s.ref)}` : `Shop · ${label(String(s.ref))}`}</div>
                    <div className="flex justify-between text-xs text-neutral-500"><span>{when(s.sold_at)}{s.customer ? ` · ${String(s.customer)}` : ""}</span>
                      {s.profit_paise != null && <span className="font-semibold text-green-700">+{money(s.profit_paise)}</span>}</div>
                  </li>
                ))}
              </ul>
              <div className="hidden sm:block">
                <Table head={["Date", "Phone", "Where", "Customer", "IMEI", "Price", "Cost", "Profit"]}>
                  {sales.map((s, i) => (
                    <tr key={i}>
                      <Td className="whitespace-nowrap">{when(s.sold_at)}</Td>
                      <Td><div className="font-semibold">{String(s.title)}</div><div className="text-xs text-neutral-500">{String(s.storage_gb)} GB · {String(s.color)} · <TypeBadge type={s.item_type} /></div></Td>
                      <Td>{s.channel === "app" ? <Badge tone="blue">App {String(s.ref)}</Badge> : <Badge tone="green">Shop · {label(String(s.ref))}</Badge>}</Td>
                      <Td>{String(s.customer || "-")}</Td>
                      <Td className="font-mono text-xs">{String(s.imei ?? "-")}</Td>
                      <Td className="font-semibold">{money(s.price_paise)}</Td>
                      <Td>{money(s.cost_paise)}</Td>
                      <Td className={Number(s.profit_paise) < 0 ? "font-semibold text-red-700" : "font-semibold text-green-700"}>{money(s.profit_paise)}</Td>
                    </tr>
                  ))}
                </Table>
              </div>
            </>
          ))}

          {tab === "models" && (models.length === 0 ? <Empty>Nothing in this period.</Empty> : (
            <Table head={["Phone", "Type", "Added", "Sold", "In stock", "Sales", "Profit"]}>
              {models.map((m, i) => (
                <tr key={i}>
                  <Td className="font-semibold">{String(m.name)}</Td><Td><TypeBadge type={m.item_type} /></Td>
                  <Td>{String(m.added)}</Td><Td>{String(m.sold)}</Td><Td>{String(m.in_stock)}</Td>
                  <Td>{money(m.revenue_paise)}</Td><Td className="font-semibold text-green-700">{money(m.profit_paise)}</Td>
                </tr>
              ))}
            </Table>
          ))}

          {tab === "stock" && (stock.length === 0 ? <Empty>No phones in stock.</Empty> : (
            <>
              <ul className="space-y-2 sm:hidden">
                {stock.map((s, i) => (
                  <li key={i} className="rounded-xl border border-neutral-200 bg-white p-3 text-sm">
                    <div className="flex justify-between gap-2"><strong>{String(s.title)}</strong><strong>{money(s.price_paise)}</strong></div>
                    <div className="text-neutral-600">{String(s.storage_gb)} GB · {String(s.color)} · {s.status === "available" ? "Live" : "Hidden"} · {days(s.days)}</div>
                  </li>
                ))}
              </ul>
              <div className="hidden sm:block">
                <Table head={["Code", "Phone", "Type", "In app", "IMEI", "Price", "Cost", "In stock for"]}>
                  {stock.map((s, i) => (
                    <tr key={i}>
                      <Td className="font-mono text-xs">{String(s.unit_code)}</Td>
                      <Td><div className="font-semibold">{String(s.title)}</div><div className="text-xs text-neutral-500">{String(s.storage_gb)} GB · {String(s.color)}{s.item_type !== "new" ? ` · Grade ${String(s.grade)}` : ""}</div></Td>
                      <Td><TypeBadge type={s.item_type} /></Td>
                      <Td>{s.status === "available" ? <Badge tone="green">Live</Badge> : s.status === "reserved" ? <Badge tone="amber">Being paid</Badge> : <Badge tone="gray">Hidden</Badge>}</Td>
                      <Td className="font-mono text-xs">{String(s.imei ?? "-")}</Td>
                      <Td className="font-semibold">{money(s.price_paise)}</Td>
                      <Td>{money(s.cost_paise)}</Td>
                      <Td className={Number(s.days) >= 60 ? "font-semibold text-red-700" : Number(s.days) >= 30 ? "font-semibold text-amber-700" : ""}>{days(s.days)}</Td>
                    </tr>
                  ))}
                </Table>
              </div>
            </>
          ))}
        </>
      )}
    </div>
  );
}

export default function ReportsPage() {
  return <Guard perm="reports.view"><Body /></Guard>;
}

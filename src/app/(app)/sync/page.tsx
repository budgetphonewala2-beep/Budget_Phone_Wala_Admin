"use client";
import Link from "next/link";
import { useState } from "react";
import { Guard, usePerms } from "@/components/shell";
import { Badge, Btn, Card, Empty, Field, Loading, Modal, Notice, PageHeader, Stat, Table, Td, inputCls } from "@/components/ui";
import { errText, rpc, useLoad, type Row } from "@/lib/data";
import { dateTime, rupees, toPaise } from "@/lib/format";

type Status = { devices: Row[]; runs: Row[]; changes: Row[]; waiting_price: Row[]; needs_photos: number };

const KIND: Record<string, [string, "green" | "red" | "amber" | "gray" | "blue"]> = {
  added: ["Added", "green"], linked: ["Matched", "blue"], price: ["Price changed", "amber"], sold: ["Sold in shop", "gray"],
  returned: ["Back in stock", "green"], removed: ["Removed", "red"], waiting_price: ["No price", "amber"],
  conflict: ["Check this", "red"], error: ["Error", "red"],
};

function ago(iso: unknown): string {
  if (!iso) return "never";
  const m = Math.round((Date.now() - new Date(String(iso)).getTime()) / 60000);
  if (m < 1) return "just now";
  if (m < 60) return `${m} min ago`;
  if (m < 48 * 60) return `${Math.round(m / 60)} h ago`;
  return dateTime(String(iso));
}

function changeText(c: Row): string {
  const d = (c.detail ?? {}) as Row;
  if (c.kind === "price") return `${rupees(Number(d.from))} → ${rupees(Number(d.to))}`;
  if (c.kind === "added" || c.kind === "sold") return d.price_paise ? rupees(Number(d.price_paise)) : "";
  if (c.kind === "conflict" || c.kind === "removed") return String(d.why ?? "");
  if (c.kind === "error") return String(d.error ?? "");
  return "";
}

function Body() {
  const perms = usePerms();
  const owner = perms.has("settings.manage");
  const { data, error, loading, reload } = useLoad(async () => (await rpc("admin_sync_status", {})) as unknown as Status, []);
  const [msg, setMsg] = useState<{ kind: "error" | "ok"; text: string } | null>(null);
  const [connect, setConnect] = useState<null | { name: string; token?: string }>(null);
  const [price, setPrice] = useState<null | { row: Row; value: string }>(null);
  const [busy, setBusy] = useState(false);

  async function create() {
    if (!connect) return;
    setBusy(true);
    try {
      const r = (await rpc("admin_sync_create_device", { p_name: connect.name })) as unknown as { token: string };
      setConnect({ ...connect, token: r.token });
      await reload();
    } catch (e) { setMsg({ kind: "error", text: errText(e) }); }
    finally { setBusy(false); }
  }
  async function switchOff(d: Row) {
    if (!window.confirm(`Switch off "${String(d.name)}"? It will stop sending stock until you connect it again with a new key.`)) return;
    try { await rpc("admin_sync_switch_off", { p_id: d.id }); await reload(); setMsg({ kind: "ok", text: "Switched off." }); }
    catch (e) { setMsg({ kind: "error", text: errText(e) }); }
  }
  async function savePrice() {
    if (!price) return;
    const p = toPaise(price.value);
    if (!p || Number.isNaN(p) || p <= 0) return setMsg({ kind: "error", text: "Type the selling price, like 24999." });
    setBusy(true);
    try {
      await rpc("admin_sync_set_price", { p_device: price.row.device_id, p_source_id: price.row.source_id, p_price_paise: p });
      setPrice(null); await reload();
      setMsg({ kind: "ok", text: "Phone added. It is in Phones → Needs details; add 2 photos to put it live." });
    } catch (e) { setMsg({ kind: "error", text: errText(e) }); }
    finally { setBusy(false); }
  }

  if (error) return <Notice>{error}</Notice>;
  const active = data?.devices.filter((d) => d.is_active) ?? [];
  const today = new Date().toDateString();
  const todays = (data?.changes ?? []).filter((c) => new Date(String(c.created_at)).toDateString() === today);
  const count = (k: string) => todays.filter((c) => c.kind === k).length;
  const lastRun = data?.runs[0];

  return (
    <>
      <PageHeader title="Shop PC sync" subtitle="Phones added in the shop's billing software come here by themselves every 15 minutes. Sold phones leave the app. Staff only add photos."
        actions={owner ? <Btn onClick={() => setConnect({ name: "Shop billing PC" })}>Connect a PC</Btn> : null} />
      {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}
      {loading && !data && <Loading />}
      {data && (
        <div className="space-y-5">
          {active.length === 0 ? (
            <Notice kind="info">No shop PC is connected yet. The owner presses <b>Connect a PC</b>, copies the key into the sync program on the billing PC, and phones start arriving.</Notice>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2">
              {active.map((d) => (
                <Card key={String(d.id)}>
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="text-base font-bold">{String(d.name)}</div>
                      <div className="text-sm text-neutral-600">{d.source_name ? String(d.source_name) : "Billing software"} · last sync {ago(d.last_seen_at)}</div>
                    </div>
                    <Badge tone={d.online ? "green" : "red"}>{d.online ? "Online" : "Offline"}</Badge>
                  </div>
                  {!d.online && <p className="mt-2 text-sm text-neutral-600">Check the billing PC is on, logged in and has internet.</p>}
                  {owner && <div className="mt-3"><Btn kind="ghost" onClick={() => switchOff(d)}>Switch off</Btn></div>}
                </Card>
              ))}
            </div>
          )}

          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Stat label="Added today" value={count("added") + count("linked")} />
            <Stat label="Sold in shop today" value={count("sold")} />
            <Stat label="Price changes today" value={count("price")} />
            <Stat label="Removed today" value={count("removed")} />
          </div>

          {(data.needs_photos > 0 || data.waiting_price.length > 0) && (
            <Card title="Waiting for you">
              <div className="space-y-2 text-sm">
                {data.needs_photos > 0 && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-amber-50 p-3">
                    <span><b>{data.needs_photos}</b> phone{data.needs_photos === 1 ? "" : "s"} from billing need photos (and any missing details) before going live.</span>
                    <Link href="/products?tab=needs"><Btn>Open the list</Btn></Link>
                  </div>
                )}
                {data.waiting_price.length > 0 && (
                  <div className="rounded-xl bg-amber-50 p-3">
                    <b>{data.waiting_price.length}</b> phone{data.waiting_price.length === 1 ? " has" : "s have"} no selling price in billing. Add the price in billing (it updates here in 15 minutes) or type it here:
                  </div>
                )}
              </div>
              {data.waiting_price.length > 0 && (
                <div className="mt-3"><Table head={["Phone in billing", "IMEI", "Seen", ""]}>
                  {data.waiting_price.map((w) => (
                    <tr key={String(w.source_id)}>
                      <Td><b>{[w.brand, w.model].filter(Boolean).join(" ") || String(w.label_text ?? "-")}</b><div className="text-xs text-neutral-500">{String(w.label_text ?? "")}</div></Td>
                      <Td>{w.imei ? `••••${String(w.imei).slice(-4)}` : "-"}</Td>
                      <Td>{ago(w.first_seen_at)}</Td>
                      <Td>{perms.has("products.create") && <Btn kind="ghost" onClick={() => setPrice({ row: w, value: "" })}>Set price</Btn>}</Td>
                    </tr>
                  ))}
                </Table></div>
              )}
            </Card>
          )}

          <Card title="What the sync did">
            {data.changes.length === 0 ? <Empty>Nothing yet. Changes appear here after the first sync.</Empty> : (
              <Table head={["When", "Phone", "What happened", ""]}>
                {data.changes.slice(0, 80).map((c) => {
                  const [txt, tone] = KIND[String(c.kind)] ?? [String(c.kind), "gray"];
                  return (
                    <tr key={String(c.id)}>
                      <Td className="whitespace-nowrap">{ago(c.created_at)}</Td>
                      <Td>{c.model_id ? <Link className="font-semibold text-[#D7263D] underline" href={`/products/${String(c.model_id)}`}>{String(c.phone ?? c.label_text ?? "Phone")}</Link> : String(c.label_text ?? c.source_id ?? "-")}
                        {c.label_text && c.phone ? <div className="text-xs text-neutral-500">{String(c.label_text)}</div> : null}</Td>
                      <Td><Badge tone={tone}>{txt}</Badge></Td>
                      <Td className="text-sm text-neutral-600">{changeText(c)}</Td>
                    </tr>
                  );
                })}
              </Table>
            )}
          </Card>

          {lastRun && (
            <Card title="Recent syncs">
              {data.runs.some((r) => r.removals_skipped) && (
                <Notice kind="info">A sync once sent far fewer phones than before, so nothing was removed that time (a safety check). If phones really left the shop, the next normal sync removes them.</Notice>
              )}
              <Table head={["When", "Phones read", "Added", "Sold", "Price", "Removed", "Problems"]}>
                {data.runs.slice(0, 12).map((r) => (
                  <tr key={String(r.id)}>
                    <Td className="whitespace-nowrap">{ago(r.received_at)}</Td><Td>{String(r.items_in)}</Td>
                    <Td>{Number(r.added) + Number(r.linked)}</Td><Td>{String(r.sold)}</Td><Td>{String(r.updated)}</Td><Td>{String(r.removed)}</Td>
                    <Td>{(Array.isArray(r.errors) ? r.errors.length : 0) + Number(r.conflicts) || "-"}</Td>
                  </tr>
                ))}
              </Table>
            </Card>
          )}
        </div>
      )}

      {connect && (
        <Modal title="Connect the shop PC" onClose={() => setConnect(null)}>
          {!connect.token ? (
            <div className="space-y-3">
              <Field label="Name for this PC"><input className={inputCls} value={connect.name} onChange={(e) => setConnect({ ...connect, name: e.target.value })} /></Field>
              <Btn onClick={create} disabled={busy}>{busy ? "Creating…" : "Create the sync key"}</Btn>
            </div>
          ) : (
            <div className="space-y-3 text-sm">
              <Notice kind="ok">Key created. Copy it now: it is shown only once.</Notice>
              <textarea readOnly className={`${inputCls} font-mono text-xs`} rows={3} value={connect.token} onFocus={(e) => e.currentTarget.select()} />
              <Btn onClick={() => { void navigator.clipboard?.writeText(connect.token ?? ""); setMsg({ kind: "ok", text: "Key copied." }); }}>Copy key</Btn>
              <p className="text-neutral-600">Paste it as <code>key =</code> in <code>C:\BPW_Sync\bpw_sync.ini</code> on the billing PC. Anyone with this key can send stock for your shop, so don&apos;t share it. If it leaks, switch this PC off and connect again.</p>
            </div>
          )}
        </Modal>
      )}

      {price && (
        <Modal title="Selling price" onClose={() => setPrice(null)}>
          <div className="space-y-3">
            <p className="text-sm">{[price.row.brand, price.row.model].filter(Boolean).join(" ") || String(price.row.label_text ?? "")}</p>
            <Field label="Selling price (₹)"><input className={inputCls} inputMode="decimal" autoFocus value={price.value} onChange={(e) => setPrice({ ...price, value: e.target.value })} onKeyDown={(e) => { if (e.key === "Enter") void savePrice(); }} /></Field>
            <Btn onClick={savePrice} disabled={busy}>{busy ? "Saving…" : "Add this phone"}</Btn>
          </div>
        </Modal>
      )}
    </>
  );
}

export default function Page() {
  return <Guard perm="products.read|inventory.read"><Body /></Guard>;
}

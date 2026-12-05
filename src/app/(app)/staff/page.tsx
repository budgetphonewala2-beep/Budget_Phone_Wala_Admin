"use client";
import { useState } from "react";
import { Guard, usePerms } from "@/components/shell";
import { Badge, Btn, Card, Empty, Loading, Modal, Notice, inputCls } from "@/components/ui";
import { errText, rpc, useLoad, type Row } from "@/lib/data";
import { supabaseBrowser } from "@/lib/supabase/client";
import { ABILITIES, PRESETS, abilitiesFrom, permsFor, suggestPassword } from "@/lib/abilities";

async function load() {
  const db = supabaseBrowser();
  const [staff, over, rolePerms] = await Promise.all([
    db.from("staff_members").select("*").order("created_at"),
    db.from("staff_permission_overrides").select("user_id,permission_code,effect"),
    db.from("role_template_permissions").select("role_code,permission_code"),
  ]);
  for (const r of [staff, over]) if (r.error) throw r.error;
  return { staff: (staff.data ?? []) as Row[], over: (over.data ?? []) as Row[], rolePerms: (rolePerms.data ?? []) as Row[] };
}
type Data = Awaited<ReturnType<typeof load>>;

/** Same precedence as has_permission(): deny > allow > role. */
function permsOf(d: Data, s: Row): string[] {
  const mine = d.over.filter((o) => o.user_id === s.user_id);
  const set = new Set(d.rolePerms.filter((r) => r.role_code === s.role_template).map((r) => String(r.permission_code)));
  mine.filter((o) => o.effect === "allow").forEach((o) => set.add(String(o.permission_code)));
  mine.filter((o) => o.effect === "deny").forEach((o) => set.delete(String(o.permission_code)));
  return [...set];
}

async function staffFn(body: Record<string, unknown>): Promise<Row> {
  const db = supabaseBrowser();
  const { data } = await db.auth.getSession();
  const res = await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/functions/v1/manage-staff`, {
    method: "POST",
    headers: { "Content-Type": "application/json", apikey: String(process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY), Authorization: `Bearer ${data.session?.access_token ?? ""}` },
    body: JSON.stringify(body),
  });
  const out = (await res.json().catch(() => ({}))) as Row;
  if (!res.ok || !out.ok) throw new Error(String(out.error ?? "Something went wrong"));
  return out;
}

function AbilityPicker({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) {
  const toggle = (id: string) => onChange(value.includes(id) ? value.filter((x) => x !== id) : [...value, id]);
  return (
    <div>
      <div className="mb-2 flex flex-wrap gap-2">
        <span className="self-center text-xs font-semibold uppercase tracking-wide text-neutral-500">Quick pick</span>
        {PRESETS.map((p) => (
          <button key={p.label} type="button" onClick={() => onChange(p.abilities)}
            className="min-h-9 rounded-full border border-neutral-300 bg-white px-3 text-sm font-semibold hover:border-[#D7263D] hover:text-[#D7263D]">{p.label}</button>
        ))}
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        {ABILITIES.map((a) => {
          const on = value.includes(a.id);
          return (
            <label key={a.id} className={`flex min-h-14 cursor-pointer items-start gap-3 rounded-xl border-2 p-3 transition ${on ? "border-[#D7263D] bg-red-50" : "border-neutral-200 bg-white hover:border-neutral-300"}`}>
              <input type="checkbox" className="mt-0.5 h-5 w-5 accent-[#D7263D]" checked={on} onChange={() => toggle(a.id)} />
              <span><span className="block text-sm font-semibold">{a.label}</span><span className="block text-xs text-neutral-500">{a.hint}</span></span>
            </label>
          );
        })}
      </div>
    </div>
  );
}

function Body() {
  const me = usePerms();
  const { data, error, loading, reload } = useLoad(load, []);
  const [msg, setMsg] = useState<{ kind: "error" | "ok"; text: string } | null>(null);
  const [form, setForm] = useState({ name: "", login: "", password: suggestPassword(), abilities: ["add_phones"] as string[] });
  const [created, setCreated] = useState<{ name: string; login: string; password: string } | null>(null);
  const [edit, setEdit] = useState<{ user: string; name: string; abilities: string[] } | null>(null);
  const [busy, setBusy] = useState(false);
  const canManage = me.has("staff.manage");
  const adminUrl = typeof window !== "undefined" ? window.location.origin : "";

  async function run(fn: () => Promise<unknown>, ok: string) {
    setBusy(true); setMsg(null);
    try { await fn(); setMsg({ kind: "ok", text: ok }); await reload(); } catch (e) { setMsg({ kind: "error", text: errText(e) }); } finally { setBusy(false); }
  }

  async function create() {
    const login = form.login.trim().toLowerCase();
    await run(async () => {
      if (form.abilities.length === 0) throw new Error("Tick at least one thing this person may do.");
      await staffFn({ action: "create", name: form.name.trim(), login_id: login, password: form.password, permissions: permsFor(form.abilities) });
      setCreated({ name: form.name.trim(), login, password: form.password });
      setForm({ name: "", login: "", password: suggestPassword(), abilities: ["add_phones"] });
    }, "Staff login created.");
  }

  async function resetPassword(s: Row) {
    const pw = window.prompt(`New password for ${String(s.display_name)} (at least 8 characters):`, suggestPassword());
    if (!pw) return;
    await run(async () => {
      await staffFn({ action: "password", user_id: s.user_id, password: pw });
      setCreated({ name: String(s.display_name), login: String(s.login_id ?? ""), password: pw });
    }, "Password changed.");
  }

  const shareText = created ? `BudgetPhonewala admin\n${adminUrl}/login\nAdmin ID: ${created.login}\nPassword: ${created.password}` : "";

  return (
    <div className="mx-auto max-w-4xl space-y-4">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Staff</h1>
        <p className="text-sm text-neutral-500">Give each person their own login and only the work they do. They see nothing else.</p>
      </div>
      {(error || msg) && <Notice kind={error ? "error" : msg!.kind}>{error ?? msg!.text}</Notice>}
      {loading && !data && <Loading />}

      {data && (
        <Card title={`Team · ${data.staff.length}`}>
          {data.staff.length === 0 ? <Empty>No staff yet.</Empty> : (
            <ul className="divide-y divide-neutral-100">
              {data.staff.map((s) => {
                const ab = s.is_owner ? [] : abilitiesFrom(permsOf(data, s));
                return (
                  <li key={String(s.user_id)} className={`flex flex-wrap items-start gap-3 py-3 ${s.is_active ? "" : "opacity-60"}`}>
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#D7263D] font-bold text-white" aria-hidden="true">
                      {String(s.display_name || "?").slice(0, 1).toUpperCase()}
                    </div>
                    <div className="min-w-0 flex-1 basis-56">
                      <div className="font-semibold">{String(s.display_name || "Staff")} {s.is_owner ? <Badge tone="blue">Owner · everything</Badge> : !s.is_active ? <Badge tone="red">Switched off</Badge> : null}</div>
                      {s.login_id ? <div className="font-mono text-xs text-neutral-500">Admin ID: {String(s.login_id)}</div> : null}
                      {!s.is_owner && (
                        <div className="mt-1 flex flex-wrap gap-1">
                          {ab.length === 0 ? <span className="text-xs text-neutral-500">No access</span>
                            : ab.map((id) => <span key={id} className="rounded-full bg-neutral-100 px-2 py-0.5 text-xs font-medium text-neutral-700">{ABILITIES.find((a) => a.id === id)?.label}</span>)}
                        </div>
                      )}
                    </div>
                    {canManage && !s.is_owner && (
                      <div className="flex flex-wrap gap-1.5">
                        <Btn kind="ghost" onClick={() => setEdit({ user: String(s.user_id), name: String(s.display_name || "Staff"), abilities: ab })}>Change access</Btn>
                        <Btn kind="ghost" disabled={busy} onClick={() => void resetPassword(s)}>New password</Btn>
                        <Btn kind={s.is_active ? "danger" : "ghost"} disabled={busy}
                          onClick={() => run(() => rpc("admin_set_staff_active", { p_target: s.user_id, p_active: !s.is_active }), s.is_active ? "Switched off. They are signed out of the admin." : "Switched on.")}>
                          {s.is_active ? "Switch off" : "Switch on"}</Btn>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
      )}

      {data && canManage && (
        <Card title="Add a staff member">
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="text-sm"><span className="mb-1 block font-semibold">Name</span>
              <input className={inputCls} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Raju" /></label>
            <label className="text-sm"><span className="mb-1 block font-semibold">Admin ID (login)</span>
              <input className={inputCls} value={form.login} autoCapitalize="none" onChange={(e) => setForm({ ...form, login: e.target.value.toLowerCase().replace(/\s/g, "") })} placeholder="raju" /></label>
            <label className="text-sm"><span className="mb-1 block font-semibold">Password</span>
              <div className="flex gap-1.5">
                <input className={`${inputCls} font-mono`} value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
                <button type="button" className="shrink-0 rounded-xl border border-neutral-300 px-3 text-sm" title="New password" onClick={() => setForm({ ...form, password: suggestPassword() })}>↻</button>
              </div></label>
          </div>
          <div className="mt-4">
            <div className="mb-2 text-sm font-semibold">What may this person do?</div>
            <AbilityPicker value={form.abilities} onChange={(abilities) => setForm({ ...form, abilities })} />
          </div>
          <div className="mt-4"><Btn disabled={busy || !form.name.trim() || form.login.length < 3} onClick={() => void create()}>{busy ? "Creating…" : "Create login"}</Btn></div>
        </Card>
      )}

      {created && (
        <Modal title="Send these login details" onClose={() => setCreated(null)}>
          <p className="mb-2 text-sm text-neutral-600">Give these to {created.name}. The password is not shown again (you can set a new one any time).</p>
          <pre className="whitespace-pre-wrap rounded-xl bg-neutral-100 p-3 font-mono text-sm">{shareText}</pre>
          <div className="mt-3 flex flex-wrap gap-2">
            <Btn onClick={() => void navigator.clipboard.writeText(shareText)}>Copy</Btn>
            <a href={`https://wa.me/?text=${encodeURIComponent(shareText)}`} target="_blank" rel="noopener noreferrer"><Btn kind="ghost">Send on WhatsApp</Btn></a>
            <Btn kind="ghost" onClick={() => setCreated(null)}>Done</Btn>
          </div>
        </Modal>
      )}

      {edit && (
        <Modal title={`Access for ${edit.name}`} onClose={() => setEdit(null)}>
          <AbilityPicker value={edit.abilities} onChange={(abilities) => setEdit({ ...edit, abilities })} />
          <div className="mt-4 flex gap-2">
            <Btn disabled={busy} onClick={() => run(async () => { await rpc("admin_set_staff_permissions", { p_target: edit.user, p_perms: permsFor(edit.abilities) }); setEdit(null); }, "Access saved. It applies the next time the page loads for them.")}>Save access</Btn>
            <Btn kind="ghost" onClick={() => setEdit(null)}>Cancel</Btn>
          </div>
        </Modal>
      )}
    </div>
  );
}

export default function StaffPage() {
  return <Guard perm="staff.read|staff.manage"><Body /></Guard>;
}

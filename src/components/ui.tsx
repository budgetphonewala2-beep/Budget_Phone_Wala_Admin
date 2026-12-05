"use client";
import type { ReactNode } from "react";

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: string; actions?: ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-neutral-500">{subtitle}</p>}
      </div>
      <div className="flex flex-wrap gap-2">{actions}</div>
    </div>
  );
}

export function Card({ title, children, className = "" }: { title?: string; children: ReactNode; className?: string }) {
  return (
    <section className={`rounded-2xl border border-neutral-200 bg-white p-4 shadow-sm ${className}`}>
      {title && <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-neutral-500">{title}</h2>}
      {children}
    </section>
  );
}

export function Stat({ label, value, hint }: { label: string; value: ReactNode; hint?: string }) {
  return (
    <div className="rounded-2xl border border-neutral-200 bg-white p-4 shadow-sm">
      <div className="text-xs font-medium uppercase tracking-wide text-neutral-500">{label}</div>
      <div className="mt-1 text-2xl font-bold">{value}</div>
      {hint && <div className="mt-1 text-xs text-neutral-500">{hint}</div>}
    </div>
  );
}

const tones = {
  green: "bg-green-100 text-green-800",
  red: "bg-red-100 text-red-800",
  amber: "bg-amber-100 text-amber-800",
  blue: "bg-blue-100 text-blue-800",
  gray: "bg-neutral-100 text-neutral-700",
} as const;
type Tone = keyof typeof tones;

export function Badge({ children, tone = "gray" }: { children: ReactNode; tone?: Tone }) {
  return <span className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-semibold ${tones[tone]}`}>{children}</span>;
}

export function statusTone(s: string | null | undefined): Tone {
  switch (s) {
    case "delivered": case "picked_up": case "captured": case "cod_collected": case "available": case "processed":
    case "approved": case "resolved": case "published": case "reconciled": case "accepted": case "completed":
      return "green";
    case "cancelled": case "failed": case "delivery_failed": case "rejected": case "refunded": case "archived": case "closed":
      return "red";
    case "pending_payment": case "placed": case "pending": case "reserved": case "draft": case "open": case "collected": case "new":
      return "amber";
    default:
      return "blue";
  }
}

export function Btn({ children, onClick, kind = "primary", disabled, type = "button", title }: {
  children: ReactNode; onClick?: () => void; kind?: "primary" | "ghost" | "danger"; disabled?: boolean; type?: "button" | "submit"; title?: string;
}) {
  const k =
    kind === "primary" ? "bg-[#D7263D] text-white hover:bg-[#b81f33]"
    : kind === "danger" ? "border border-red-200 bg-red-50 text-red-700 hover:bg-red-100"
    : "border border-neutral-300 bg-white hover:bg-neutral-50";
  return (
    <button type={type} title={title} disabled={disabled} onClick={onClick}
      className={`inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl px-4 py-2 text-sm font-semibold transition active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50 sm:min-h-0 sm:px-3.5 ${k}`}>
      {children}
    </button>
  );
}

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <label className="block text-sm">
      <span className="mb-1 block font-medium text-neutral-700">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-neutral-500">{hint}</span>}
    </label>
  );
}
export const inputCls =
  // 16px text on phones stops iOS from zooming into the field; 44px tall controls are easy to tap
  "w-full min-h-11 rounded-xl border border-neutral-300 bg-white px-3 py-2 text-base outline-none focus:border-[#D7263D] focus:ring-2 focus:ring-[#D7263D]/20 sm:min-h-0 sm:text-sm";

export function Notice({ kind = "error", children }: { kind?: "error" | "ok" | "info"; children: ReactNode }) {
  const c =
    kind === "error" ? "border-red-200 bg-red-50 text-red-800"
    : kind === "ok" ? "border-green-200 bg-green-50 text-green-800"
    : "border-blue-200 bg-blue-50 text-blue-800";
  return (
    <div role={kind === "error" ? "alert" : "status"} className={`mb-3 rounded-xl border px-3 py-2 text-sm ${c}`}>
      {children}
    </div>
  );
}

export function Loading() {
  return (
    <div className="space-y-3 p-2" role="status" aria-label="Loading">
      <div className="h-7 w-48 animate-pulse rounded-lg bg-neutral-200" />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => <div key={i} className="h-24 animate-pulse rounded-2xl bg-neutral-200" />)}
      </div>
      <div className="h-64 animate-pulse rounded-2xl bg-neutral-200" />
    </div>
  );
}
export function Empty({ children }: { children: ReactNode }) {
  return <div className="rounded-xl border border-dashed border-neutral-300 p-8 text-center text-sm text-neutral-500">{children}</div>;
}

export function Table({ head, children }: { head: string[]; children: ReactNode }) {
  return (
    <div className="max-h-[70vh] overflow-auto rounded-2xl border border-neutral-200 bg-white shadow-sm">
      <table className="min-w-full text-left text-sm">
        <thead className="sticky top-0 z-10 bg-neutral-50 text-xs uppercase tracking-wide text-neutral-500 shadow-[0_1px_0_0_#e5e5e5]">
          <tr>{head.map((h) => <th key={h} scope="col" className="whitespace-nowrap px-3 py-2.5 font-semibold">{h}</th>)}</tr>
        </thead>
        <tbody className="divide-y divide-neutral-100 [&>tr:hover]:bg-neutral-50/70">{children}</tbody>
      </table>
    </div>
  );
}
export const Td = ({ children, className = "" }: { children?: ReactNode; className?: string }) => (
  <td className={`px-3 py-2 align-top ${className}`}>{children}</td>
);

export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  return (
    <div role="dialog" aria-modal="true" aria-label={title} className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 sm:items-center sm:p-4" onClick={onClose}>
      <div className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-t-2xl bg-white p-5 pb-8 shadow-xl sm:rounded-2xl sm:pb-5" onClick={(e) => e.stopPropagation()}>
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-lg font-bold">{title}</h2>
          <button aria-label="Close" onClick={onClose} className="rounded-lg px-2 py-1 text-neutral-500 hover:bg-neutral-100">✕</button>
        </div>
        {children}
      </div>
    </div>
  );
}

/** Second-hand or new: the first thing the shop decides about a phone. */
export type ItemType = "used" | "new";
export const TYPE_LABEL: Record<ItemType, string> = { used: "Second-hand", new: "New" };

export function TypeBadge({ type }: { type: unknown }) {
  return type === "new" ? <Badge tone="green">New</Badge> : <Badge tone="gray">Second-hand</Badge>;
}

/** Two big buttons to choose the phone type; easy to tap on a phone. */
export function TypePicker({ value, onChange, disabled }: { value: ItemType; onChange: (v: ItemType) => void; disabled?: boolean }) {
  const opts: { v: ItemType; title: string; text: string }[] = [
    { v: "used", title: "Second-hand", text: "Used phone: grade, battery health and condition shown" },
    { v: "new", title: "New", text: "Sealed box with the brand's warranty" },
  ];
  return (
    <div role="radiogroup" aria-label="Phone type" className="grid grid-cols-2 gap-2">
      {opts.map((o) => (
        <button key={o.v} type="button" role="radio" aria-checked={value === o.v} disabled={disabled} onClick={() => onChange(o.v)}
          className={`rounded-2xl border-2 p-3 text-left transition disabled:opacity-60 ${value === o.v ? "border-[#D7263D] bg-red-50" : "border-neutral-200 bg-white hover:border-neutral-300"}`}>
          <div className="flex items-center gap-2 text-base font-bold">
            <span className={`flex h-4 w-4 items-center justify-center rounded-full border-2 ${value === o.v ? "border-[#D7263D]" : "border-neutral-300"}`}>
              {value === o.v && <span className="h-2 w-2 rounded-full bg-[#D7263D]" />}
            </span>
            {o.title}
          </div>
          <div className="mt-1 text-xs text-neutral-500">{o.text}</div>
        </button>
      ))}
    </div>
  );
}

/** Tabs that filter a list; scroll sideways on narrow screens. */
export function Tabs<T extends string>({ value, onChange, items }: { value: T; onChange: (v: T) => void; items: { v: T; label: string; count?: number }[] }) {
  return (
    <div className="-mx-4 mb-3 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:px-0" role="tablist">
      {items.map((i) => (
        <button key={i.v} role="tab" aria-selected={value === i.v} onClick={() => onChange(i.v)}
          className={`min-h-10 shrink-0 rounded-full border px-4 text-sm font-semibold transition ${value === i.v ? "border-[#D7263D] bg-[#D7263D] text-white" : "border-neutral-300 bg-white text-neutral-700 hover:bg-neutral-50"}`}>
          {i.label}{i.count != null && <span className="ml-1.5 opacity-75">{i.count}</span>}
        </button>
      ))}
    </div>
  );
}

/** Photos per phone: the shop shows 2 to 4 (front, back, sides). */
export const MIN_PHOTOS = 2;
export const MAX_PHOTOS = 4;

/** Shop warranty for one phone, in months. "" means no shop warranty (the default on the shop bill). */
export const WARRANTY_CHOICES: [string, string][] = [["", "No warranty"], ["6", "6 months"], ["12", "12 months"]];
export const warrantyText = (m: unknown) => (Number(m) > 0 ? `${Number(m)} month${Number(m) === 1 ? "" : "s"} warranty` : "No shop warranty");

export function WarrantyPicker({ value, onChange, isNew }: { value: string; onChange: (v: string) => void; isNew?: boolean }) {
  return (
    <div>
      <div className="mb-2">
        <div className="text-sm font-semibold text-neutral-800">{isNew ? "Extra shop warranty" : "Shop warranty"}</div>
        <div className="text-xs text-neutral-500">{isNew ? "New phones always have the brand's warranty. Add shop warranty only if you give extra." : "What you give on this phone. Customers see it on the phone and on their order."}</div>
      </div>
      <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Shop warranty">
        {WARRANTY_CHOICES.map(([v, l]) => (
          <button key={l} type="button" role="radio" aria-checked={value === v} onClick={() => onChange(v)}
            className={`min-h-11 rounded-xl border-2 px-3.5 py-1.5 text-sm font-semibold transition ${value === v ? "border-[#D7263D] bg-red-50 text-[#D7263D]" : "border-neutral-200 bg-white text-neutral-800 hover:border-neutral-300"}`}>
            {l}
          </button>
        ))}
        <OtherNumber value={value} choices={WARRANTY_CHOICES.map(([v]) => v)} onChange={onChange} suffix="months" max={60} label="Other warranty in months" />
      </div>
    </div>
  );
}

/** Number box next to quick-pick chips, for any value the chips do not offer (e.g. 11 months, 48 GB). */
export function OtherNumber({ value, choices, onChange, suffix, max, label }: {
  value: string; choices: string[]; onChange: (v: string) => void; suffix: string; max: number; label: string;
}) {
  const custom = value !== "" && !choices.includes(value);
  return (
    <span className={`flex min-h-10 items-center gap-1 rounded-lg border-2 px-2 text-sm ${custom ? "border-[#D7263D] bg-red-50" : "border-neutral-200 bg-white"}`}>
      <input aria-label={label} inputMode="numeric" placeholder="Other" className="w-14 bg-transparent text-sm font-semibold outline-none"
        value={custom ? value : ""} onChange={(e) => { const n = e.target.value.replace(/\D/g, "").slice(0, 4); onChange(n && Number(n) <= max ? String(Number(n)) : n ? String(max) : ""); }} />
      <span className="text-neutral-500">{suffix}</span>
    </span>
  );
}

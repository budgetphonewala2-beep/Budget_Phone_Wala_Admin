/**
 * What a staff member may do, in shop words. Each ability is a group of permission codes; the owner ticks abilities
 * and the database receives the codes. Keep labels short and plain: the owner reads them on a phone.
 */
export type Ability = { id: string; label: string; hint: string; perms: string[] };

export const ABILITIES: Ability[] = [
  { id: "add_phones", label: "Add phones", hint: "Add phones, photos and print labels", perms: ["products.read", "products.create", "products.update", "inventory.read", "inventory.imei.view"] },
  { id: "go_live", label: "Put phones live", hint: "Make phones visible in the app", perms: ["products.publish"] },
  { id: "remove_phones", label: "Hide or remove phones", hint: "Take phones off the app", perms: ["products.archive"] },
  { id: "sell_shop", label: "Sell at the shop", hint: "Scan a label and mark it sold", perms: ["inventory.adjust", "inventory.read", "products.read"] },
  { id: "cost", label: "See bought-for price & profit", hint: "Purchase prices and profit", perms: ["inventory.cost.view"] },
  { id: "reports", label: "See sales & Home", hint: "Stock & sales report and the Home page", perms: ["reports.view"] },
  { id: "orders", label: "App orders & delivery", hint: "Pack, dispatch, deliver, collect cash", perms: ["orders.read", "orders.update_status", "orders.fulfil", "cod.collect"] },
  { id: "cancel_orders", label: "Cancel orders", hint: "Cancel a customer's order", perms: ["orders.cancel"] },
  { id: "customers", label: "Customers & requests", hint: "Returns, warranty claims, sell enquiries", perms: ["customers.read", "enquiries.manage", "returns.manage", "warranty.manage", "notifications.send"] },
  { id: "money", label: "Payments & refunds", hint: "See payments and give refunds", perms: ["payments.read", "refunds.read", "refunds.issue", "finance.view", "payments.reconcile"] },
  { id: "settings", label: "Shop settings", hint: "Delivery, policies, banners, coupons", perms: ["settings.manage", "policies.manage", "delivery.configure", "coupons.manage", "marketing.send"] },
  { id: "excel", label: "Excel import / export", hint: "Download or upload stock and orders", perms: ["products.import", "products.export", "orders.export", "customers.export"] },
  { id: "staff", label: "Manage staff", hint: "Add staff and change their access", perms: ["staff.read", "staff.manage"] },
];

export const PRESETS: { label: string; abilities: string[] }[] = [
  { label: "Phones only", abilities: ["add_phones"] },
  { label: "Phones + live", abilities: ["add_phones", "go_live"] },
  { label: "Shop counter", abilities: ["add_phones", "go_live", "sell_shop"] },
  { label: "Manager", abilities: ["add_phones", "go_live", "remove_phones", "sell_shop", "reports", "orders", "cancel_orders", "customers", "settings", "excel"] },
];

export const permsFor = (abilityIds: string[]): string[] =>
  [...new Set(ABILITIES.filter((a) => abilityIds.includes(a.id)).flatMap((a) => a.perms))].sort();

/** The abilities a set of permissions fully covers (used to show and edit a person's access). */
export const abilitiesFrom = (perms: Iterable<string>): string[] => {
  const have = new Set(perms);
  return ABILITIES.filter((a) => a.perms.every((p) => have.has(p))).map((a) => a.id);
};

/** A readable password the owner can say or send on WhatsApp, e.g. "Shop-4821-Kite". */
export function suggestPassword(): string {
  const words = ["Kite", "Star", "Moon", "Rose", "Lion", "Tiger", "Mango", "River", "Cloud", "Pearl", "Eagle", "Lotus"];
  const n = (k: number) => Math.floor(Math.random() * k);
  return `Shop-${1000 + n(9000)}-${words[n(words.length)]}`;
}

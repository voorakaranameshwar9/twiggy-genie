import { randomUUID, createHash } from "node:crypto";

export type Diet = "veg" | "jain" | "eggetarian" | "nonveg";
export type Dish = { id: string; name: string; price: number; type: "veg" | "egg" | "nonveg"; jain: boolean; allergens: string[] };
export type Profile = { userId: string; diet: Diet; allergens: string[] };
export type Line = { dish: Dish; qty: number };

const norm = (s: string) => s.trim().toLowerCase();

/** Returns why a dish is unsafe for this user, or null if it is allowed. */
export function violation(p: Profile, d: Dish): string | null {
  const bad = d.allergens.map(norm).filter(a => p.allergens.map(norm).includes(a));
  if (bad.length) return `contains allergen: ${bad.join(", ")}`;
  if (p.diet === "jain" && !(d.jain && d.type === "veg")) return "not Jain";
  if (p.diet === "veg" && d.type !== "veg") return "not vegetarian";
  if (p.diet === "eggetarian" && d.type === "nonveg") return "non-veg";
  return null;
}

// Changes if the user, items, quantities or prices change.
const fingerprint = (p: Profile, cart: Line[]) =>
  createHash("sha256").update(JSON.stringify([p.userId,
    cart.map(l => [l.dish.id, l.qty, l.dish.price]).sort()])).digest("hex");

function check(p: Profile, cart: Line[]) {
  if (!cart.length) throw new Error("cart is empty");
  for (const l of cart) {
    if (!Number.isInteger(l.qty) || l.qty < 1) throw new Error("bad quantity");
    const why = violation(p, l.dish);
    if (why) throw new Error(`${l.dish.name}: ${why}`);
  }
}

// The app plugs in a database table through useStore.
type Pending = { hash: string; expires: number; needsExtra: boolean };
type Store = { get(k: string): Pending | undefined; set(k: string, v: Pending): unknown; delete(k: string): unknown };
let pending: Store = new Map<string, Pending>();
export const useStore = (s: Store) => { pending = s; };

export function previewOrder(p: Profile, cart: Line[], now = Date.now()) {
  check(p, cart);
  const total = cart.reduce((s, l) => s + l.dish.price * l.qty, 0);
  const confirmationId = randomUUID();
  const needsExtra = total > 2000;
  pending.set(confirmationId, { hash: fingerprint(p, cart), expires: now + 5 * 60_000, needsExtra });
  return { confirmationId, total, needsExtra };
}

/** highValueOk must come from the user's own second "yes", never from the model. */
export function redeem(id: string, p: Profile, cart: Line[], highValueOk = false, now = Date.now()) {
  check(p, cart);
  const c = pending.get(id);
  if (!c || c.expires <= now) throw new Error("invalid or expired confirmation id");
  if (c.hash !== fingerprint(p, cart)) throw new Error("cart changed, preview again");
  if (c.needsExtra && !highValueOk) throw new Error("order above ₹2,000 needs a second confirmation");
  pending.delete(id); // single use
}

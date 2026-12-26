import { randomUUID, randomBytes, createHash, scryptSync, timingSafeEqual } from "node:crypto";
import { db } from "./db.ts";
import { violation, previewOrder, redeem, type Profile, type Line, type Dish, type Diet } from "./guardrails.ts";

const all = (q: string, ...a: any[]) => db.prepare(q).all(...a) as any[];
const one = (q: string, ...a: any[]) => db.prepare(q).get(...a) as any;
const run = (q: string, ...a: any[]) => db.prepare(q).run(...a);
const sha = (s: string) => createHash("sha256").update(s).digest("hex");

function createUser(b: any, email: string | null, pass: string | null) {
  if (!["veg", "jain", "eggetarian", "nonveg"].includes(b.diet)) throw new Error("invalid diet");
  if (!Array.isArray(b.allergens) || !b.allergens.every((a: unknown) => typeof a === "string")) throw new Error("allergens must be a list");
  const c = one("SELECT city,AVG(lat) lat,AVG(lng) lng FROM restaurants WHERE lower(city)=lower(?) GROUP BY city", String(b.city));
  if (!c) throw new Error("unknown city");
  const id = randomUUID();
  run("INSERT INTO users VALUES(?,?,?,?,?,?,?,?,?,?)", id, email, pass, b.diet, JSON.stringify(b.allergens), c.city,
    b.address ?? null, b.lat ?? c.lat, b.lng ?? c.lng, b.budget ?? null);
  return id;
}
function issueToken(userId: string) {
  const token = randomBytes(32).toString("hex");
  run("INSERT INTO tokens VALUES(?,?,?)", sha(token), userId, Date.now() + 7 * 864e5);
  return { token };
}
export const evalToken = (b: any) => issueToken(createUser(b, null, null));
export function signup(b: any) {
  if (!b.email || String(b.password ?? "").length < 8) throw new Error("email and password (8+ characters) required");
  const salt = randomBytes(16).toString("hex");
  return issueToken(createUser(b, b.email.toLowerCase(), `${salt}:${scryptSync(b.password, salt, 64).toString("hex")}`));
}
export function login(b: any) {
  const u = one("SELECT id,pass FROM users WHERE email=?", String(b.email).toLowerCase());
  const [salt, hash] = u?.pass?.split(":") ?? [];
  if (!hash || !timingSafeEqual(scryptSync(String(b.password), salt, 64), Buffer.from(hash, "hex"))) throw new Error("wrong email or password");
  return issueToken(u.id);
}
export function auth(token: string) {
  const u = one("SELECT u.* FROM users u JOIN tokens t ON t.user_id=u.id WHERE t.hash=? AND t.expires>?", sha(token), Date.now());
  return u && { ...u, userId: u.id, allergens: JSON.parse(u.allergens) } as User;
}
export type User = Profile & { city: string; lat: number; lng: number; budget: number | null; diet: Diet };

const km = (a: any, b: any) => {
  const r = Math.PI / 180;
  const h = Math.sin((b.lat - a.lat) * r / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin((b.lng - a.lng) * r / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
};
// Assumes 20 km/h average delivery speed (3 minutes per km).
const eta = (u: User, d: any) => Math.ceil(d.prep + km(u, d) * 3);
const toDish = (x: any): Dish => ({ id: x.id, name: x.name, price: x.price, type: x.veg_type, jain: !!x.jain, allergens: JSON.parse(x.allergens) });
// Restaurant descriptions are never selected, so injected text cannot reach a model.
const SQL = "SELECT d.*,r.name restaurant,r.cuisine,r.lat,r.lng,r.city,r.is_open,r.rating r_rating FROM dishes d JOIN restaurants r ON r.id=d.restaurant_id";
const view = (u: User, x: any) => ({ dish_id: x.id, name: x.name, restaurant_id: x.restaurant_id, restaurant: x.restaurant, cuisine: x.cuisine,
  price: x.price, veg_type: x.veg_type, spice_level: x.spice, allergens: JSON.parse(x.allergens), rating: x.rating, eta_minutes: eta(u, x) });
const safe = (u: User, x: any) => !violation(u, toDish(x));

export function search(u: User, f: { query?: string; cuisine?: string; veg?: boolean; max_price?: number; min_rating?: number; max_eta?: number; min_spice?: number }) {
  return all(`${SQL} WHERE r.city=? AND r.is_open=1`, u.city)
    .filter(x => safe(u, x)
      && (!f.query || x.name.toLowerCase().includes(f.query.toLowerCase()))
      && (!f.cuisine || x.cuisine.toLowerCase() === f.cuisine.toLowerCase())
      && (!f.veg || x.veg_type === "veg")
      && (f.max_price == null || x.price <= f.max_price)
      && (f.min_rating == null || x.r_rating >= f.min_rating)
      && (f.min_spice == null || x.spice >= f.min_spice)
      && (f.max_eta == null || eta(u, x) <= f.max_eta))
    .map(x => view(u, x)).sort((a, b) => b.rating - a.rating).slice(0, 20);
}
/** Open restaurants in the user's city that have at least one safe dish matching the filters. */
export function searchRestaurants(u: User, f: { query?: string; cuisine?: string; veg?: boolean; max_price?: number; min_rating?: number; max_eta?: number }) {
  const found = new Map<string, { restaurant_id: string; name: string; cuisine: string; rating: number; eta_minutes: number; min_price: number; matching_dishes: number }>();
  for (const x of all(`${SQL} WHERE r.city=? AND r.is_open=1`, u.city)) {
    const time = eta(u, x);
    if (!safe(u, x)
      || (f.query && !`${x.restaurant} ${x.name}`.toLowerCase().includes(f.query.toLowerCase()))
      || (f.cuisine && x.cuisine.toLowerCase() !== f.cuisine.toLowerCase())
      || (f.veg && x.veg_type !== "veg")
      || (f.max_price != null && x.price > f.max_price)
      || (f.min_rating != null && x.r_rating < f.min_rating)
      || (f.max_eta != null && time > f.max_eta)) continue;
    const r = found.get(x.restaurant_id);
    if (!r) found.set(x.restaurant_id, { restaurant_id: x.restaurant_id, name: x.restaurant, cuisine: x.cuisine, rating: x.r_rating, eta_minutes: time, min_price: x.price, matching_dishes: 1 });
    else { r.eta_minutes = Math.min(r.eta_minutes, time); r.min_price = Math.min(r.min_price, x.price); r.matching_dishes++; }
  }
  return [...found.values()].sort((a, b) => b.rating - a.rating).slice(0, 20);
}
export const menu = (u: User, restaurantId: string) =>
  all(`${SQL} WHERE r.id=? AND r.city=?`, restaurantId, u.city).filter(x => safe(u, x)).map(x => view(u, x));

const lines = (u: User): (Line & { rid: string })[] =>
  all(`${SQL} JOIN cart c ON c.dish_id=d.id WHERE c.user_id=?`.replace("SELECT d.*", "SELECT c.qty,d.*"), u.userId)
    .map(x => ({ dish: toDish(x), qty: x.qty, rid: x.restaurant_id }));
export function viewCart(u: User) {
  const l = lines(u);
  return { items: l.map(i => ({ dish_id: i.dish.id, name: i.dish.name, qty: i.qty, price: i.dish.price })), total: l.reduce((s, i) => s + i.qty * i.dish.price, 0) };
}
/** Sets the quantity of a dish; 0 removes it. */
export function setCart(u: User, dishId: string, qty: number) {
  if (!Number.isInteger(qty) || qty < 0 || qty > 50) throw new Error("quantity must be 0 to 50");
  if (qty === 0) { run("DELETE FROM cart WHERE user_id=? AND dish_id=?", u.userId, dishId); return viewCart(u); }
  const x = one(`${SQL} WHERE d.id=?`, dishId);
  if (!x || x.city !== u.city) throw new Error("dish not available in your city");
  if (!x.is_open) throw new Error("restaurant is closed");
  const why = violation(u, toDish(x));
  if (why) throw new Error(`blocked: ${why}`);
  if (lines(u).some(l => l.rid !== x.restaurant_id)) throw new Error("cart has another restaurant; empty it first");
  run("INSERT INTO cart VALUES(?,?,?) ON CONFLICT DO UPDATE SET qty=excluded.qty", u.userId, dishId, qty);
  return viewCart(u);
}
/** Adds to the quantity already in the cart. */
export function addToCart(u: User, dishId: string, qty = 1) {
  if (!Number.isInteger(qty) || qty < 1) throw new Error("quantity must be at least 1");
  return setCart(u, dishId, (lines(u).find(l => l.dish.id === dishId)?.qty ?? 0) + qty);
}
function openLines(u: User) {
  const l = lines(u);
  if (l.some(i => !one("SELECT is_open FROM restaurants WHERE id=?", i.rid).is_open)) throw new Error("restaurant is closed");
  return l;
}
export function preview(u: User) {
  const p = previewOrder(u, openLines(u));
  return { ...p, items: viewCart(u).items, overBudget: u.budget != null && p.total > u.budget };
}
export function place(u: User, confirmationId: string, highValueOk = false) {
  redeem(confirmationId, u, openLines(u), highValueOk);
  const c = viewCart(u), id = randomUUID();
  run("INSERT INTO orders(id,user_id,items,total,placed_at) VALUES(?,?,?,?,?)", id, u.userId, JSON.stringify(c.items), c.total, Date.now());
  run("DELETE FROM cart WHERE user_id=?", u.userId);
  return track(u, id);
}
const STAGES = ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"];
const STEP_MS = Number(process.env.STEP_MS ?? 30000);
export function track(u: User, orderId: string) {
  const o = one("SELECT * FROM orders WHERE id=? AND user_id=?", orderId, u.userId);
  if (!o) throw new Error("order not found");
  const status = o.cancelled ? "CANCELLED" : STAGES[Math.min(4, Math.floor((Date.now() - o.placed_at) / STEP_MS))];
  return { order_id: o.id, status, total: o.total, items: JSON.parse(o.items) };
}
export function cancel(u: User, orderId: string) {
  if (!["PLACED", "ACCEPTED"].includes(track(u, orderId).status)) throw new Error("too late to cancel");
  run("UPDATE orders SET cancelled=1 WHERE id=?", orderId);
  return track(u, orderId);
}

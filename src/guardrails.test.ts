import { test } from "node:test";
import assert from "node:assert/strict";
import { violation, previewOrder, redeem, type Dish, type Profile } from "./guardrails.ts";

const p: Profile = { userId: "u1", diet: "veg", allergens: ["Peanut"] };
const d: Dish = { id: "d1", name: "Paneer", price: 300, type: "veg", jain: false, allergens: [] };

test("blocks allergen and diet", () => {
  assert.match(violation(p, { ...d, allergens: ["peanut"] })!, /allergen/);
  assert.equal(violation(p, { ...d, type: "egg" }), "not vegetarian");
});
test("confirmation is single use and tied to the cart", () => {
  const cart = [{ dish: d, qty: 1 }];
  const { confirmationId: id } = previewOrder(p, cart);
  assert.throws(() => redeem(id, p, [{ dish: d, qty: 2 }]), /cart changed/);
  redeem(id, p, cart);
  assert.throws(() => redeem(id, p, cart), /invalid/);
});
test("expiry and high value", () => {
  const cart = [{ dish: d, qty: 7 }];
  const { confirmationId: id } = previewOrder(p, cart, 0);
  assert.throws(() => redeem(id, p, cart, false, 1), /2,000/);
  assert.throws(() => redeem(id, p, cart, true, 10 * 60_000), /expired/);
});

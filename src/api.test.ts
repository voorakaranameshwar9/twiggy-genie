import { test } from "node:test";
import assert from "node:assert/strict";
process.env.DB_PATH = ":memory:";
const { server } = await import("./server.ts");

test("token, safe search, order, isolation", async () => {
  await new Promise<void>(r => server.listen(0, r));
  const base = `http://localhost:${(server.address() as any).port}/api`;
  const call = async (path: string, token = "", body?: unknown) => {
    const r = await fetch(base + path, { method: body ? "POST" : "GET", headers: { authorization: `Bearer ${token}` }, body: body ? JSON.stringify(body) : undefined });
    return { code: r.status, data: await r.json() as any };
  };
  const profile = { diet: "veg", allergens: ["peanut"], city: "Bengaluru", budget: 500 };
  const a = (await call("/eval/token", "", profile)).data.token, b = (await call("/eval/token", "", profile)).data.token;
  const found = (await call("/search?max_price=300", a)).data;
  assert.ok(found.length && found.every((d: any) => d.veg_type === "veg" && !d.allergens.includes("peanut") && d.price <= 300));
  await call("/cart", a, { dish_id: found[0].dish_id, qty: 1 });
  const p = (await call("/preview", a, {})).data;
  assert.equal((await call("/orders", a, { confirmation_id: "fake" })).code, 400);
  const order = (await call("/orders", a, { confirmation_id: p.confirmationId })).data;
  assert.equal(order.status, "PLACED");
  assert.equal((await call(`/orders/${order.order_id}`, b)).code, 400);
  assert.equal((await call("/cart")).code, 401);
  server.close();
});

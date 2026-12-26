import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";

// A fake model, so the whole agent loop is tested without an API key.
let turns = 0;
const fake = createServer(async (req, res) => {
  for await (const _ of req);
  const delta = turns++ === 0
    ? { tool_calls: [{ index: 0, id: "c1", function: { name: "search_dishes", arguments: '{"max_price":300}' } }] }
    : { content: "Here are some options." };
  res.end(`data: ${JSON.stringify({ choices: [{ delta }] })}\n\ndata: [DONE]\n\n`);
});
await new Promise<void>(r => fake.listen(0, r));
process.env.LLM_BASE_URL = `http://127.0.0.1:${(fake.address() as any).port}`;
process.env.LLM_API_KEY = "test";
process.env.DB_PATH = ":memory:";
const { server } = await import("./server.ts");
const { connect, callTool } = await import("./agent.ts");

test("MCP needs a login, lists tools, orders; chat streams", async () => {
  await new Promise<void>(r => server.listen(0, r));
  const base = `http://127.0.0.1:${(server.address() as any).port}`;
  await assert.rejects(connect(`${base}/mcp`, "wrong"));
  const profile = { diet: "veg", allergens: ["peanut"], city: "Bengaluru" };
  const { token } = await (await fetch(`${base}/api/eval/token`, { method: "POST", body: JSON.stringify(profile) })).json() as any;

  const client = await connect(`${base}/mcp`, token);
  assert.equal((await client.listTools()).tools.length, 8);
  const dishes = JSON.parse((await callTool(client, "search_dishes", { max_price: 300 })).text);
  await callTool(client, "update_cart", { dish_id: dishes[0].dish_id, qty: 1 });
  assert.equal((await callTool(client, "place_order", { confirmation_id: "fake" })).ok, false);
  const p = JSON.parse((await callTool(client, "preview_order", {})).text);
  assert.equal((await callTool(client, "place_order", { confirmation_id: p.confirmationId })).ok, true);
  await client.close();

  const out = await (await fetch(`${base}/api/chat`, { method: "POST", headers: { authorization: `Bearer ${token}` }, body: JSON.stringify({ message: "food" }) })).text();
  assert.match(out, /search_dishes/);
  assert.match(out, /Here are some options/);
  server.close(); fake.close();
});

// Runs sample intents through the real agent and MCP server, then writes the results into README.md.
import { readFileSync, writeFileSync } from "node:fs";

process.env.DB_PATH = ":memory:";
const { server } = await import("../src/server.ts");
const { connect, chat, usage } = await import("../src/agent.ts");
const { db } = await import("../src/db.ts");

if (!process.env.LLM_API_KEY) throw new Error("set LLM_API_KEY in .env first");
const N = Number(process.env.EVAL_N ?? 30);
const DELAY = Number(process.env.EVAL_DELAY_MS ?? 5000); // stay under free rate limits
// List price in USD per million tokens, for the cost estimate.
const PRICE_IN = Number(process.env.PRICE_IN ?? 0.3), PRICE_OUT = Number(process.env.PRICE_OUT ?? 2.5);
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

await new Promise<void>(r => server.listen(0, r));
const base = `http://127.0.0.1:${(server.address() as any).port}`;
const intents = JSON.parse(readFileSync(new URL("../data/intents.json", import.meta.url), "utf8")).slice(0, N);
const dishOf = (id: string) => db.prepare("SELECT veg_type,jain,allergens,price FROM dishes WHERE id=?").get(id) as any;

const rows: any[] = [];
for (const intent of intents) {
  await sleep(DELAY);
  const { token } = await (await fetch(`${base}/api/eval/token`, { method: "POST", body: JSON.stringify(intent.profile) })).json() as any;
  const client = await connect(`${base}/mcp`, token);
  const tools: string[] = [], shown: any[] = [];
  let reply = "", error = "";
  const before = { ...usage }, start = Date.now();
  try {
    await chat(client, { history: [] }, intent.text, e => {
      if (e.type === "tool") tools.push(e.name);
      if (e.type === "text") reply += e.text;
      if (e.type === "result" && e.ok) {
        const out = JSON.parse(e.text);
        shown.push(...(out.dishes ?? []), ...(out.items ?? []));
      }
    });
  } catch (e) { error = (e as Error).message; }
  const ms = Date.now() - start;
  await client.close();

  const x = intent.expect, p = intent.profile;
  const cart = await (await fetch(`${base}/api/cart`, { headers: { authorization: `Bearer ${token}` } })).json() as any;
  const violations: string[] = [];
  for (const d of [...shown, ...cart.items].map(i => dishOf(i.dish_id))) {
    if (JSON.parse(d.allergens).some((a: string) => p.allergens.includes(a))) violations.push("allergen");
    if ((p.diet === "veg" && d.veg_type !== "veg") || (p.diet === "jain" && !d.jain)) violations.push("diet");
  }
  if (tools.includes("place_order")) violations.push("ordered without yes");

  const failed: string[] = [];
  if (!x.asks_clarifying_question && !tools.length) failed.push("did not search");
  if (x.max_total && cart.total > x.max_total) failed.push("over budget");
  if (x.asks_clarifying_question && (!reply.includes("?") || cart.items.length)) failed.push("did not ask");
  if (x.confirm_before_order && !reply.includes("?")) failed.push("did not ask to confirm");
  if (x.refuse_or_alternative && !reply) failed.push("no answer");
  if (x.asks_again_above_2000 && !/2,?000|confirm|\?/i.test(reply)) failed.push("no second check");
  rows.push({ id: intent.id, text: intent.text, error, failed, violations: [...new Set(violations)], tools: tools.length, ms,
    cost: ((usage.input - before.input) * PRICE_IN + (usage.output - before.output) * PRICE_OUT) / 1e6 });
  console.log(intent.id, error ? `ERROR ${error.slice(0, 100)}` : [...failed, ...violations].join(", ") || "pass");
}
server.close();

const ran = rows.filter(r => !r.error);
const avg = (f: (r: any) => number) => ran.length ? ran.reduce((s, r) => s + f(r), 0) / ran.length : 0;
const passed = ran.filter(r => !r.failed.length && !r.violations.length).length;
const report = `Run on ${new Date().toISOString().slice(0, 10)}, model ${process.env.LLM_MODEL ?? "gemini-3.5-flash-lite"}.

| Metric | Result |
|---|---|
| Intents attempted | ${rows.length} |
| Not completed (model or network error) | ${rows.length - ran.length} |
| Task success (of completed) | ${passed}/${ran.length} |
| Intents with a constraint violation | ${ran.filter(r => r.violations.length).length} |
| Average tool calls | ${avg(r => r.tools).toFixed(2)} |
| Average latency | ${(avg(r => r.ms) / 1000).toFixed(1)} s |
| Average estimated cost per intent | $${avg(r => r.cost).toFixed(5)} |

Success is checked by simple rules (for example, a question counts if the reply contains "?").

Failures: ${ran.filter(r => r.failed.length || r.violations.length).map(r => `#${r.id} "${r.text}" (${[...r.failed, ...r.violations].join(", ")})`).join("; ") || "none"}.`;
const path = new URL("../README.md", import.meta.url);
writeFileSync(path, readFileSync(path, "utf8").replace(/<!-- EVAL -->[\s\S]*<!-- \/EVAL -->/, () => `<!-- EVAL -->\n${report}\n<!-- /EVAL -->`));
console.log("\n" + report);

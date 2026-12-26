import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import * as s from "./service.ts";
import { handleMcp } from "./mcp.ts";
import { chat, connect, callTool, type Session } from "./agent.ts";

const page = readFileSync(new URL("./web.html", import.meta.url));
const sessions = new Map<string, Session>(); // chat memory per user, cleared on restart

export const server = createServer(async (req, res) => {
  const send = (code: number, body: unknown) => res.writeHead(code, { "content-type": "application/json" }).end(JSON.stringify(body));
  try {
    const url = new URL(req.url!, "http://x"), path = url.pathname, get = req.method === "GET";
    if (get && path === "/") return res.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(page);
    let raw = "";
    for await (const c of req) { raw += c; if (raw.length > 1e5) return send(413, { error: "too large" }); }
    const b = raw ? JSON.parse(raw) : {};
    if (req.method === "POST") {
      if (path === "/api/eval/token") return send(200, s.evalToken(b));
      if (path === "/api/signup") return send(200, s.signup(b));
      if (path === "/api/login") return send(200, s.login(b));
    }
    const token = req.headers.authorization?.replace("Bearer ", "") ?? "";
    const u = s.auth(token);
    if (!u) return send(401, { error: "unauthorized" });
    if (path === "/mcp") return await handleMcp(u, req, res, raw ? b : undefined);
    const mcpUrl = `http://127.0.0.1:${(server.address() as any).port}/mcp`;
    if (req.method === "POST" && path === "/api/chat") {
      if (typeof b.message !== "string" || !b.message.trim() || b.message.length > 1000) return send(400, { error: "message must be 1 to 1000 characters" });
      res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache" });
      const emit = (e: object) => { res.write(`data: ${JSON.stringify(e)}\n\n`); };
      let client;
      try {
        client = await connect(mcpUrl, token);
        if (!sessions.has(u.userId)) sessions.set(u.userId, { history: [] });
        await chat(client, sessions.get(u.userId)!, b.message, emit);
      } catch (e) { emit({ type: "error", text: (e as Error).message }); }
      await client?.close();
      return res.end();
    }
    // The Confirm button: the user's own action places the order, through the same MCP tool.
    if (req.method === "POST" && path === "/api/confirm") {
      const client = await connect(mcpUrl, token);
      const r = await callTool(client, "place_order", { confirmation_id: b.confirmation_id, high_value_ok: b.high_value_ok === true });
      await client.close();
      if (!r.ok) return send(400, { error: r.text });
      const order = JSON.parse(r.text);
      const session = sessions.get(u.userId);
      if (session) session.pending = undefined;
      session?.history.push({ role: "user", content: `(I confirmed with the button. Order placed, id ${order.order_id}.)` }, { role: "assistant", content: "Your order is placed." });
      return send(200, order);
    }
    const [, , name, id] = path.split("/");
    const q = Object.fromEntries(url.searchParams) as any;
    for (const k of ["max_price", "min_rating", "max_eta", "min_spice"]) if (q[k]) q[k] = Number(q[k]);
    if (get && name === "search") return send(200, s.search(u, { ...q, veg: q.veg === "true" }));
    if (get && name === "restaurants") return send(200, s.searchRestaurants(u, { ...q, veg: q.veg === "true" }));
    if (get && name === "menu") return send(200, s.menu(u, id));
    if (get && name === "cart") return send(200, s.viewCart(u));
    if (req.method === "POST" && name === "cart") return send(200, s.setCart(u, b.dish_id, b.qty));
    if (req.method === "POST" && name === "preview") return send(200, s.preview(u));
    if (req.method === "POST" && name === "orders" && !id) return send(200, s.place(u, b.confirmation_id, b.high_value_ok === true));
    if (get && name === "orders") return send(200, s.track(u, id));
    if (req.method === "DELETE" && name === "orders") return send(200, s.cancel(u, id));
    send(404, { error: "not found" });
  } catch (e) { send(400, { error: (e as Error).message }); }
});
if (process.argv[1]?.endsWith("server.ts")) {
  // Demo login for reviewers.
  try { s.signup({ email: "demo@twiggy.test", password: "demo1234", diet: "veg", allergens: ["peanut"], city: "Bengaluru", budget: 500 }); }
  catch { /* already exists */ }
  const port = Number(process.env.PORT ?? 3000);
  server.listen(port, () => console.log(`Running on http://localhost:${port}`));
}

// Twiggy MCP server (Streamable HTTP, stateless). One server per request, bound to the logged-in user.
import type { IncomingMessage, ServerResponse } from "node:http";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { z } from "zod";
import * as s from "./service.ts";

// TODO: compare these names with the official brief.
function build(u: s.User) {
  const mcp = new McpServer({ name: "twiggy", version: "1.0.0" });
  const tool = (name: string, description: string, input: z.ZodRawShape, fn: (a: any) => unknown) =>
    mcp.registerTool(name, { description, inputSchema: input }, async (a: any) => {
      try { return { content: [{ type: "text" as const, text: JSON.stringify(fn(a)) }] }; }
      catch (e) { return { isError: true, content: [{ type: "text" as const, text: (e as Error).message }] }; }
    });

  tool("search_dishes", "Find dishes that are safe for this user's diet and allergies, in their city. query matches the dish name only.", {
    query: z.string().optional(), cuisine: z.string().optional(), veg: z.boolean().optional(),
    max_price: z.number().optional(), min_rating: z.number().optional(),
    max_eta: z.number().optional().describe("delivery time in minutes"),
    min_spice: z.number().optional().describe("spice level; use 3 or more for spicy"),
  }, a => s.search(u, a));
  tool("get_menu", "Safe dishes of one restaurant.", { restaurant_id: z.string() }, a => s.menu(u, a.restaurant_id));
  tool("view_cart", "Show the cart.", {}, () => s.viewCart(u));
  tool("update_cart", "Set the quantity of a dish. 0 removes it.", { dish_id: z.string(), qty: z.number().int() },
    a => s.setCart(u, a.dish_id, a.qty));
  tool("preview_order", "Get the total and a confirmation_id. Show it to the user and ask them to confirm.", {},
    () => s.preview(u));
  tool("place_order", "Place the order ONLY after the user has explicitly confirmed the preview.", {
    confirmation_id: z.string(),
    high_value_ok: z.boolean().optional().describe("true only if the user confirmed a second time for an order above ₹2,000"),
  }, a => s.place(u, a.confirmation_id, a.high_value_ok === true));
  tool("track_order", "Order status.", { order_id: z.string() }, a => s.track(u, a.order_id));
  tool("cancel_order", "Cancel an order that is PLACED or ACCEPTED.", { order_id: z.string() }, a => s.cancel(u, a.order_id));
  return mcp;
}

export async function handleMcp(u: s.User, req: IncomingMessage, res: ServerResponse, body: unknown) {
  if (req.method !== "POST") return res.writeHead(405).end();
  const mcp = build(u);
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  res.on("close", () => { transport.close(); mcp.close(); });
  await mcp.connect(transport);
  await transport.handleRequest(req, res, body);
}

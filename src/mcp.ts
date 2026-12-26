// Twiggy MCP server (Streamable HTTP, stateless). One server per request, bound to the logged-in user.
import type { IncomingMessage, ServerResponse } from "node:http";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { z } from "zod";
import * as s from "./service.ts";

const str = z.string(), num = z.number();
const dish = z.object({ dish_id: str, name: str, restaurant_id: str, restaurant: str, cuisine: str, price: num, veg_type: str,
  spice_level: num, allergens: z.array(str), rating: num, eta_minutes: num });
const restaurant = z.object({ restaurant_id: str, name: str, cuisine: str, rating: num, eta_minutes: num, min_price: num, matching_dishes: num });
const item = z.object({ dish_id: str, name: str, qty: num, price: num });
const cart = { items: z.array(item), total: num };
const order = { order_id: str, status: str, total: num, items: z.array(item) };
const filters = {
  query: str.optional(), cuisine: str.optional(), veg: z.boolean().optional(),
  max_price: num.optional(), min_rating: num.optional(),
  max_eta: num.optional().describe("delivery time in minutes"),
};

function build(u: s.User) {
  const mcp = new McpServer({ name: "twiggy", version: "1.0.0" });
  const tool = (name: string, description: string, inputSchema: z.ZodRawShape, outputSchema: z.ZodRawShape, fn: (a: any) => object) =>
    mcp.registerTool(name, { description, inputSchema, outputSchema }, async (a: any) => {
      try {
        const out = fn(a) as Record<string, unknown>;
        return { content: [{ type: "text" as const, text: JSON.stringify(out) }], structuredContent: out };
      } catch (e) { return { isError: true, content: [{ type: "text" as const, text: (e as Error).message }] }; }
    });

  tool("search_restaurants", "Open restaurants in the user's city with dishes that are safe for this user.", filters,
    { restaurants: z.array(restaurant) }, a => ({ restaurants: s.searchRestaurants(u, a) }));
  tool("search_dishes", "Find safe dishes across restaurants. query matches the dish name.",
    { ...filters, min_spice: num.optional().describe("spice level; use 3 or more for spicy") },
    { dishes: z.array(dish) }, a => ({ dishes: s.search(u, a) }));
  tool("get_menu", "Safe dishes of one restaurant.", { restaurant_id: str }, { dishes: z.array(dish) },
    a => ({ dishes: s.menu(u, a.restaurant_id) }));
  tool("add_to_cart", "Add a dish to the cart. qty is added to what is already there.",
    { dish_id: str, qty: num.int().optional() }, cart, a => s.addToCart(u, a.dish_id, a.qty));
  tool("update_cart", "Set the exact quantity of a dish. 0 removes it.", { dish_id: str, qty: num.int() }, cart,
    a => s.setCart(u, a.dish_id, a.qty));
  tool("view_cart", "Show the cart.", {}, cart, () => s.viewCart(u));
  tool("preview_order", "Get the total and a confirmation_id. Show it to the user and ask them to confirm.", {},
    { confirmation_id: str, total: num, needsExtra: z.boolean(), overBudget: z.boolean(), items: z.array(item) },
    () => { const { confirmationId, ...p } = s.preview(u); return { confirmation_id: confirmationId, ...p }; });
  tool("place_order", "Place the order ONLY after the user has explicitly confirmed the preview.", {
    confirmation_id: str,
    high_value_ok: z.boolean().optional().describe("true only if the user confirmed a second time for an order above ₹2,000"),
  }, order, a => s.place(u, a.confirmation_id, a.high_value_ok === true));
  tool("track_order", "Order status.", { order_id: str }, order, a => s.track(u, a.order_id));
  tool("cancel_order", "Cancel an order that is PLACED or ACCEPTED.", { order_id: str }, order, a => s.cancel(u, a.order_id));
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

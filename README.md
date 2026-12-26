# Twiggy Genie

Food ordering from any MCP client, or from the built-in web agent.

## Setup
Needs Node 22.13+.

    npm install
    cp .env.example .env    # put your model API key in LLM_API_KEY
    npm start               # http://localhost:3000
    npm test

## Test login
`demo@twiggy.test` / `demo1234` (vegetarian, peanut allergy, Bengaluru)

Token for evaluation:

    curl -X POST localhost:3000/api/eval/token -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'

## MCP
URL: `/mcp` (Streamable HTTP). Header: `Authorization: Bearer <token>`.
Tools: search_dishes, get_menu, view_cart, update_cart, preview_order, place_order, track_order, cancel_order.

## Feature status
Done: auth, commerce API, order-status simulator, safety guardrails, MCP server, web agent with streaming chat, tool calls and live cart.

Not done: OAuth for MCP, eval runner for `data/intents.json`.

## AI usage log
- Claude: MCP server, web agent, web page, tests for them, README and ARCHITECTURE.md drafts.
- (Add the other tools you used and what for.)

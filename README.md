# 🧞 Twiggy Genie

Order food in plain language, from Twiggy's own web chat or from an MCP client. Diet and allergy rules are enforced by the server, not by the AI.

## Features
- Streaming chat with visible tool calls and a live cart panel
- Remote MCP server (Streamable HTTP) with per-user authentication
- Vegetarian, Jain, eggetarian and allergen filtering
- Confirmation before every order, and a second one above ₹2,000
- Order status tracking and cancellation

## Tech stack
| Layer | Technology |
|---|---|
| Language | TypeScript (Node type stripping, no build step) |
| Runtime | Node.js 22.13+ |
| Backend | Node `http` module (REST API) |
| Database | SQLite (`node:sqlite`) |
| MCP | `@modelcontextprotocol/sdk`, Zod |
| AI model | Gemini (OpenAI-compatible API, configurable) |
| Frontend | HTML, CSS, vanilla JavaScript |
| Streaming | Server-sent events |
| Auth | Bearer tokens, scrypt password hashing |
| Tests | `node:test` |

## Setup

    npm install
    cp .env.example .env    # set LLM_API_KEY
    npm start               # http://localhost:3000
    npm test

## Test login
`demo@twiggy.test` / `demo1234` (vegetarian, peanut allergy, Bengaluru)

Evaluation token:

    curl -X POST localhost:3000/api/eval/token -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'

## MCP
URL: `/mcp`. Header: `Authorization: Bearer <token>`.

Tools: `search_dishes`, `get_menu`, `view_cart`, `update_cart`, `preview_order`, `place_order`, `track_order`, `cancel_order`.

## Project structure
| File | Purpose |
|---|---|
| `src/server.ts` | HTTP routes |
| `src/service.ts` | Search, cart, orders, login |
| `src/guardrails.ts` | Safety rules |
| `src/db.ts` | Tables and dataset seeding |
| `src/mcp.ts` | MCP tools |
| `src/agent.ts` | Genie agent |
| `src/web.html` | Web app |

Design and trade-offs: [ARCHITECTURE.md](ARCHITECTURE.md)

## Feature status
Done: auth, commerce API, order-status simulator, guardrails, MCP server, web agent.

Not done: OAuth for MCP, eval runner for `data/intents.json`.

## AI usage log
- Claude: MCP server, web agent, web page design, tests for them, README and ARCHITECTURE.md drafts.

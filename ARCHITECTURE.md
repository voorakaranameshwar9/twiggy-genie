# Architecture

```mermaid
flowchart LR
  Browser -->|login, chat, confirm| Server
  Server --> Genie[Genie agent]
  Genie -->|chat completions| LLM
  Genie -->|MCP over HTTP| MCP[MCP server /mcp]
  Assistant[Any MCP client] -->|MCP over HTTP| MCP
  MCP --> Service[Commerce service + guardrails]
  Server -->|REST /api| Service
  Service --> DB[(SQLite)]
```

The commerce API, MCP server and web app run in one Node process.

## Data model
users, tokens (hashed), restaurants, dishes, cart (one row per user and dish), confirmations, orders.

## Safety
- Diet and allergen rules run in code (`guardrails.ts`), not in the prompt.
- A confirmation id is single use, expires in 5 minutes and is tied to the cart contents.
- Restaurant descriptions never reach the model, which blocks prompt injection from them.
- In Genie the model has no `place_order` tool. Only the Confirm button or the user typing "yes" places an order.

## Trade-offs
- SQLite is simple, but data is lost if the host has no persistent disk.
- MCP is stateless: easy to deploy, no server-initiated messages.
- External MCP clients are trusted to ask the user before `place_order` and before setting `high_value_ok`.
- MCP uses bearer tokens; clients that require OAuth cannot connect.
- Chat memory is in process memory and is lost on restart.

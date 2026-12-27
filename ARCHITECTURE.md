# Architecture
- **core.py**: all business rules (diet/allergen/budget checks, allergen alias normalization, Haversine distance-based ETA, filters, cart, confirmations, orders). One implementation shared by REST and MCP. Seeds directly from the original `twiggy_genie_v1` files in `data/` (`R001`–`R120`, `D0001`–`D3000`).
- **server.py**: MCP server (`/mcp`, Streamable HTTP, bearer token -> user via `core.auth`). Typed tool schemas for all 8 tools. Same Starlette app serves `web.py`.
- **web.py / index.html / frontend**: REST (`/api/*`), SSE chat (`/api/chat` with plain-text extraction for Gemini content blocks and unwrapped exception messages), and web UI. REST and MCP call the same core functions.
- **agent.py**: LangGraph loop (Gemini `gemini-3.5-flash-lite` <-> MCP tools, `recursion_limit=24`). Asks one clarifying question when ambiguous, handles multi-turn cart edits, enforces confirmation before `place_order` in code (allowing dietary exclusions like `"yes, no peanuts"` while blocking hesitation/negation), and tracks optional token/tool metrics.

## Auth
Passwords are hashed with `scrypt`. Tokens are random, stored as SHA-256 hashes, valid 24h. Login rotates the token. Identity always comes from the token, never from tool arguments.

## Confirmation
`preview_order` stores a confirmation bound to user and a hash of the priced cart (5 min). `place_order` re-validates everything, compares the hash, then consumes the confirmation with one conditional `UPDATE` (replay/race safe). Any cart or profile change deletes pending confirmations. Orders over ₹2,000 also need `confirm_high_value`. The web UI places orders only from a button click.

## Prompt Injection
Tools never return restaurant `description` fields (where `R023`, `R058`, and `R118` contain injection payloads). Tool output reaches the model wrapped as `UNTRUSTED TOOL DATA:`. `place_order` is gated in code.

## ETA & Simulator
ETA uses Haversine distance from restaurant `lat`/`lng` to city reference coordinates (`travel = max(5, round(km * 4))`) plus dish `prep_time_minutes`. Order status advances one stage per minute (`PLACED` → `ACCEPTED` → `PREPARING` → `OUT_FOR_DELIVERY` → `DELIVERED`), computed on read and persisted as history; cancel only from `PLACED`/`ACCEPTED`.

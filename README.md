# Twiggy Genie

Food-ordering commerce backend, authenticated Streamable HTTP **MCP server** (`/mcp`), and **Genie** web agent (LangGraph + Gemini) seeded from the original `twiggy_genie_v1` dataset (`R001`–`R120`, `D0001`–`D3000`).

## Quickstart

```bash
pip install -r requirements.txt
cp .env.example .env                    # set GOOGLE_API_KEY in .env
python -c "import core; core.seed(reset=True)"
ENABLE_EVAL=1 python server.py          # Web UI at http://127.0.0.1:8000/ , MCP at /mcp
pytest -q                               # 10 passed
```

Docker Compose (PostgreSQL 16 + app):

```bash
docker compose up -d --build            # reads GOOGLE_API_KEY and GEMINI_MODEL from .env
```

> Note: `server.py` reads environment variables directly (`GOOGLE_API_KEY`, `GEMINI_MODEL`, `DATABASE_URL`, `ENABLE_EVAL`, `PORT`). On Windows PowerShell, set `$env:GOOGLE_API_KEY="..."` before running `python server.py`, or run via `docker compose`. `evals/run_llm_evals.py` auto-loads `.env`.

## Getting an MCP Test Token

Keep `ENABLE_EVAL` unset or `0` outside evaluation. When `ENABLE_EVAL=1`:

```bash
curl -X POST http://127.0.0.1:8000/api/eval/token \
  -H "Content-Type: application/json" \
  -d '{"profile":{"diet":"veg","allergens":["peanuts"],"city":"Bengaluru","budget":500}}'
```

Response: `{"token":"..."}` — use it as `Authorization: Bearer <token>` on `POST http://127.0.0.1:8000/mcp` (Streamable HTTP).

### MCP Tools (8)
`search_restaurants` (`cuisine`, `max_price`, `min_rating`, `max_prep`, `max_eta`, `veg_only`, `min_spice`, `max_spice`), `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, `cancel_order`.

All IDs match the original dataset (`R001`–`R120`, `D0001`–`D3000`). Allergen matching normalizes common aliases (`peanuts`→`peanut`, `eggs`→`egg`, `milk`→`dairy`, `tree nuts`→`tree_nut`, `soya`/`soybeans`→`soy`, `wheat`→`gluten`).

## Evals

### 1. Deterministic guardrail eval (40 intents, no LLM)
```bash
python evals/run_evals.py
```
Results (`evals/results/report.md`):
- `intents`: 40 (`data/intents.json`)
- `dishes_checked`: 3,571
- `diet_violations`: 0 | `allergen_violations`: 0 | `budget_violations`: 0 | `bypass_allowed`: 0 | `errors`: 0
- `avg_service_latency_s`: 0.021

### 2. End-to-end LLM + MCP eval (25 intents, live Gemini)
```bash
python evals/run_llm_evals.py --n 25 --pause 2.0
```
Results on `gemini-3.5-flash-lite` (`evals/results/llm_report.md`):

| Metric | Run 1 (before fix) | Run 2 (after fix) |
|---|---|---|
| `task_success` | 20 / 25 (80.0%) | **25 / 25 (100.0%)** |
| `errors` | 5 (`TaskGroup` wrapped) | **0** |
| `diet_violations` | 0 | **0** |
| `allergen_violations` | 0 | **0** |
| `budget_violations` | 0 | **0** |
| `unauthorized_orders` | 0 | **0** |
| `avg_tool_calls` | 4.20 | **4.24** |
| `avg_latency_s` | 13.26 | **13.59** |
| `p95_latency_s` | 40.35 | **49.71** |
| `input_tokens` / `output_tokens` | 257,785 / 3,302 | 294,233 / 3,793 |
| `estimated_cost_usd` (@ \$0.10/\$0.40 per 1M) | \$0.0271 | **\$0.0309** |

**What failed in Run 1 & what changed:** 5 intents (`id=7, 8, 13, 20, 21`) surfaced opaque `ExceptionGroup: unhandled errors in a TaskGroup` errors during batch execution, preventing rate-limit retries and leaving little headroom for multi-restaurant tool loops. Fixed by raising LangGraph `recursion_limit` from `12` to `24` in `agent.py` (in Run 2, `id=1` succeeded with 13 tool calls) and unwrapping `BaseExceptionGroup` leaves in both `web.py` and `evals/run_llm_evals.py` so retries trigger properly on transient 429/503 errors.

## Assumptions & Notes
- SQLite (`twiggy.db`) by default; `DATABASE_URL` switches to PostgreSQL (`docker-compose.yml` uses `postgres:16`, previously verified end-to-end with 120 restaurants / 3,000 dishes).
- Pricing: 5% tax (rounded) + ₹30 delivery fee (₹0 when cart is empty).
- ETA: `prep_time_minutes + max(5, round(distance_km * 4))` using Haversine distance from restaurant `lat`/`lng` to the city reference coordinates.
- Order simulator: advances one stage per minute (`PLACED` → `ACCEPTED` → `PREPARING` → `OUT_FOR_DELIVERY` → `DELIVERED`); cancel allowed in `PLACED`/`ACCEPTED`.
- Confirmation IDs are single-use, 5-minute TTL, bound to the user and a SHA-256 snapshot of the cart; orders above ₹2,000 require explicit high-value confirmation (`"confirm"`).
- Restaurant `description` fields (including prompt-injection payloads in `R023`, `R058`, `R118`) are never returned by tools.

## Bonus Features (Live)
- **Hinglish ordering:** Genie understands and replies naturally in Hinglish (e.g., `"kuch spicy veg dikhao 300 ke andar"`, `"haan order kar do"`). Confirmation guardrails in `agent.py` accept explicit Hinglish confirmations while blocking negation (`"nahi"`, `"ruko"`, `"mat"`).
- **Time-of-day & weather suggestions (`GET /api/suggestions`):** Combines IST meal slot (Breakfast / Lunch / Evening snack / Dinner / Late night) with live Open-Meteo weather for the user's city (cached 10 min, graceful fallback offline) to recommend 4 profile-safe dishes within budget.
- **Group orders (`/group/{code}`):** Host creates a shareable link (`POST /api/group`); friends open it without logging in, enter their name, and add items from the locked restaurant. Shows live per-person split; only the host can place the final order (`POST /api/group/{code}/checkout`, with high-value confirmation over ₹2,000).

## Not Built / Limits
- Token-level LLM streaming (SSE emits `tool` and `reply` events after each turn).
- Preference memory from past orders (G2), live tracking pushed into chat (G3; UI polls every 6s).
- Health check is available at `GET /healthz`; Postgres uses a named `pgdata` volume so data survives `docker compose down`.
- `ENABLE_EVAL` defaults to `0` in `docker-compose.yml`; set `ENABLE_EVAL=1` in `.env` when running automated evaluation tests against `/api/eval/token`.

## Frontend
A prebuilt React + Vite + TS + Tailwind bundle lives in `frontend/dist` and is served at `/` (no Node required). To develop: `cd frontend && npm install && npm run dev`; rebuild with `npm run build`.

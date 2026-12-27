import os, inspect, uvicorn
from starlette.responses import JSONResponse
from mcp.server.mcpserver import MCPServer, Context
from sqlalchemy.orm import Session
import core

mcp=MCPServer("twiggy")
def register(name,fn,doc):
    def tool(ctx:Context,**kw):
        token=(ctx.headers or {}).get("authorization","").removeprefix("Bearer ")
        with Session(core.engine) as s, s.begin():
            return fn(s,core.auth(s,token),**kw)
    sig=inspect.signature(fn)
    ps=[inspect.Parameter("ctx",inspect.Parameter.KEYWORD_ONLY,annotation=Context)]
    types={"max_price":int,"max_prep":int,"max_eta":int,"min_rating":float,"quantity":int,"confirm_high_value":bool,"veg_only":bool,"min_spice":int,"max_spice":int}
    for p in list(sig.parameters.values())[2:]:
        ps.append(p.replace(kind=inspect.Parameter.KEYWORD_ONLY,annotation=types.get(p.name,str)))
    tool.__signature__=inspect.Signature(ps,return_annotation=dict); tool.__annotations__={p.name:p.annotation for p in ps}|{"return":dict}
    mcp.add_tool(tool,name=name,description=doc)

for n,d in {"search_restaurants":"Search open restaurants in the user's city with dishes safe for their profile. Supports cuisine (case-insensitive), max_price, min_rating, max_prep, max_eta (prep + distance travel), veg_only, min_spice/max_spice (1=mild, 2=medium, 3=hot, 4=very_hot).",
 "get_menu":"List a restaurant's dishes that are safe for the user.",
 "add_to_cart":"Set a dish quantity in the cart (0 removes it).",
 "view_cart":"Show cart and backend-calculated totals.",
 "preview_order":"Preview the order and get a confirmation_id. Does not order. Show it to the user and ask them to confirm.",
 "place_order":"Place the previewed order. Call only after the user explicitly confirms.",
 "track_order":"Get order status (simulated).",
 "cancel_order":"Cancel an order that is not yet being prepared."}.items():
    register(n,core.cart if n=="view_cart" else getattr(core,n),d)

@mcp.custom_route("/api/eval/token",methods=["POST"])
async def token(req):
    if os.getenv("ENABLE_EVAL")!="1": return JSONResponse({"error":"disabled"},404)
    try: return JSONResponse({"token":core.new_user((await req.json())["profile"])})
    except (ValueError,KeyError,TypeError,AttributeError): return JSONResponse({"error":"invalid profile"},422)

import web; web.install(mcp)
_raw_app=mcp.streamable_http_app(stateless_http=True)
async def app(scope,receive,send):
    if scope["type"]=="http": core.ensure_seeded()
    await _raw_app(scope,receive,send)
if __name__=="__main__":
    core.seed()
    uvicorn.run(app,host=os.getenv("HOST","127.0.0.1"),port=int(os.getenv("PORT","8000")))

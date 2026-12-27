import os, re, json
from starlette.responses import JSONResponse, FileResponse, StreamingResponse
from sqlalchemy.orm import Session
import core, agent
CONV={}   # user id -> {"history": [...], "cid": confirmation id}; in memory, lost on restart
TOOLS={n:getattr(core,n) for n in ("search_restaurants","get_menu","add_to_cart","preview_order","place_order","track_order","cancel_order","orders")}|{"view_cart":core.cart}
bearer=lambda r:r.headers.get("authorization","").removeprefix("Bearer ")
def err(e): return JSONResponse({"error":str(e)},401 if str(e)=="unauthorized" else 422)
def install(mcp):
    async def body(r):
        try: return await r.json()
        except Exception: return {}
    @mcp.custom_route("/healthz",methods=["GET"])
    async def healthz(r):
        from sqlalchemy import text
        try:
            with Session(core.engine) as s: s.execute(text("SELECT 1"))
            return JSONResponse({"status":"ok"})
        except Exception: return JSONResponse({"status":"error"},503)
    @mcp.custom_route("/",methods=["GET"])
    async def index(r):
        here=os.path.dirname(__file__); built=os.path.join(here,"frontend","dist","index.html")
        return FileResponse(built if os.path.exists(built) else os.path.join(here,"index.html"))
    @mcp.custom_route("/assets/{f:path}",methods=["GET"])
    async def assets(r):
        root=os.path.realpath(os.path.join(os.path.dirname(__file__),"frontend","dist","assets"))
        p=os.path.realpath(os.path.join(root,r.path_params["f"]))
        return FileResponse(p) if p.startswith(root+os.sep) and os.path.isfile(p) else JSONResponse({"error":"not found"},404)
    @mcp.custom_route("/api/register",methods=["POST"])
    async def reg(r):
        b=await body(r)
        try: return JSONResponse({"token":core.new_user(b.get("profile",{}),b.get("email"),b.get("password"))})
        except ValueError as e: return err(e)
    @mcp.custom_route("/api/login",methods=["POST"])
    async def log(r):
        b=await body(r)
        try: return JSONResponse({"token":core.login(b.get("email"),b.get("password"))})
        except ValueError as e: return err(e)
    @mcp.custom_route("/api/profile",methods=["GET","PUT"])
    async def prof(r):
        b=await body(r) if r.method=="PUT" else {}
        try:
            with Session(core.engine) as s, s.begin():
                u=core.auth(s,bearer(r))
                if r.method=="PUT": core.set_profile(s,u,b)
                return JSONResponse({k:getattr(u,k) for k in ("email","diet","allergens","city","budget","address")})
        except (core.Err,ValueError) as e: return err(e)
    @mcp.custom_route("/api/tool/{name}",methods=["POST"])
    async def tool(r):
        fn=TOOLS.get(r.path_params["name"]); b=await body(r)
        if not fn: return JSONResponse({"error":"unknown tool"},404)
        try:
            with Session(core.engine) as s, s.begin(): return JSONResponse(fn(s,core.auth(s,bearer(r)),**b))
        except TypeError: return JSONResponse({"error":"invalid arguments"},422)
        except core.Err as e: return err(e)
    @mcp.custom_route("/group/{code}",methods=["GET"])
    async def group_page(r):
        here=os.path.dirname(__file__); built=os.path.join(here,"frontend","dist","index.html")
        return FileResponse(built if os.path.exists(built) else os.path.join(here,"index.html"))
    @mcp.custom_route("/api/suggestions",methods=["GET"])
    async def suggestions(r):
        try:
            with Session(core.engine) as s, s.begin(): return JSONResponse(core.get_suggestions(s,core.auth(s,bearer(r))))
        except core.Err as e: return err(e)
    @mcp.custom_route("/api/group",methods=["POST"])
    async def grp_create(r):
        try:
            with Session(core.engine) as s, s.begin():
                g=core.create_group(s,core.auth(s,bearer(r)))
                return JSONResponse({**g,"share_path":f"/group/{g['code']}"})
        except core.Err as e: return err(e)
    @mcp.custom_route("/api/group/{code}",methods=["GET"])
    async def grp_get(r):
        try:
            with Session(core.engine) as s: return JSONResponse(core.get_group(s,r.path_params["code"]))
        except core.Err as e: return err(e)
    @mcp.custom_route("/api/group/{code}/menu",methods=["GET"])
    async def grp_menu(r):
        try:
            with Session(core.engine) as s: return JSONResponse(core.group_menu(s,r.path_params["code"]))
        except core.Err as e: return err(e)
    @mcp.custom_route("/api/group/{code}/item",methods=["POST"])
    async def grp_item(r):
        b=await body(r)
        try:
            with Session(core.engine) as s, s.begin():
                return JSONResponse(core.add_group_item(s,r.path_params["code"],b.get("member"),b.get("dish_id"),int(b.get("quantity",1))))
        except (core.Err,ValueError,TypeError) as e: return err(e)
    @mcp.custom_route("/api/group/{code}/checkout",methods=["POST"])
    async def grp_checkout(r):
        b=await body(r)
        try:
            with Session(core.engine) as s, s.begin():
                return JSONResponse(core.checkout_group(s,core.auth(s,bearer(r)),r.path_params["code"],bool(b.get("confirm_high_value"))))
        except core.Err as e: return err(e)
    @mcp.custom_route("/api/chat",methods=["POST"])
    async def chat(r):
        b=await body(r); tok=bearer(r)
        try:
            with Session(core.engine) as s, s.begin(): uid=core.auth(s,tok).id
        except core.Err as e: return err(e)
        async def gen():
            ev=lambda d:"data: "+json.dumps(d)+"\n\n"
            try:
                c=CONV.setdefault(uid,{"history":[],"cid":None})
                mcp_url=os.getenv("MCP_URL") or (f"{str(r.base_url).rstrip('/')}/mcp" if os.getenv("VERCEL") else f"http://127.0.0.1:{os.getenv('PORT','8000')}/mcp")
                msgs,cid,trace=await agent.run_turn(mcp_url,tok,agent.gemini(),c["history"],str(b.get("message",""))[:2000],c["cid"])
                CONV[uid]={"history":msgs,"cid":cid}
                for n,a,res in trace: yield ev({"type":"tool","name":n,"args":a,"result":res})
                t=msgs[-1].content
                if isinstance(t,list): t="\n".join(x["text"] if isinstance(x,dict) and "text" in x else str(x) for x in t)
                elif not isinstance(t,str): t=json.dumps(t)
                t=re.sub(r"\*\*|__|`|^\s*#+\s+","",t,flags=re.M)
                t=re.sub(r"^\*\s+","- ",t,flags=re.M)
                yield ev({"type":"reply","text":t})
            except Exception as e:
                while isinstance(e,BaseExceptionGroup) and e.exceptions: e=e.exceptions[0]
                yield ev({"type":"error","text":str(e)[:200]})   # e.g. missing GOOGLE_API_KEY
        return StreamingResponse(gen(),media_type="text/event-stream")

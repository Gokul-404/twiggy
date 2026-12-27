import os, time, json, asyncio, subprocess, sys, httpx2, pytest
os.environ["DATABASE_URL"]="sqlite:///test.db"
import core
from sqlalchemy.orm import Session
from mcp import Client
from mcp.client.streamable_http import streamable_http_client
P={"diet":"veg","allergens":["peanuts"],"city":"Bengaluru","budget":1000}

def run(tok,fn,*a,**k):
    with Session(core.engine) as s, s.begin(): return fn(s,core.auth(s,tok),*a,**k)
def pick(tok):
    r=run(tok,core.search_restaurants)["restaurants"][0]
    return run(tok,core.get_menu,r["restaurant_id"])["dishes"][0]["dish_id"]

def test_rules():
    core.seed(True); core.seed()
    with Session(core.engine) as s:
        assert (s.query(core.Restaurant).count(),s.query(core.Dish).count())==(120,3000)
        meat=s.query(core.Dish).filter_by(diet_type="nonveg").first()
    a,b=core.new_user(P),core.new_user(P); d=pick(a)
    with pytest.raises(core.Err): run(a,core.add_to_cart,meat.dish_id)
    run(a,core.add_to_cart,d); old=run(a,core.preview_order)["confirmation_id"]
    run(a,core.add_to_cart,d,2)
    with pytest.raises(core.Err): run(a,core.place_order,old)
    cid=run(a,core.preview_order)["confirmation_id"]
    with pytest.raises(core.Err): run(b,core.place_order,cid)
    oid=run(a,core.place_order,cid)["order_id"]
    with pytest.raises(core.Err): run(a,core.place_order,cid)
    with pytest.raises(core.Err): run(b,core.track_order,oid)
    assert run(a,core.cancel_order,oid)["status"]=="CANCELLED"

def test_mcp_http():
    env={**os.environ,"DATABASE_URL":str(core.engine.url),"ENABLE_EVAL":"1","PORT":"8765"}
    p=subprocess.Popen([sys.executable,"server.py"],env=env)
    try:
        for _ in range(100):
            try: r=httpx2.post("http://127.0.0.1:8765/api/eval/token",json={"profile":P}); break
            except httpx2.ConnectError: time.sleep(.2)
        async def go():
            async with httpx2.AsyncClient(headers={"Authorization":"Bearer "+r.json()["token"]}) as h:
                async with Client(streamable_http_client("http://127.0.0.1:8765/mcp",http_client=h)) as c:
                    assert len((await c.list_tools()).tools)==8
                    res=await c.call_tool("search_restaurants",{})
                    assert not res.is_error, res
        asyncio.run(go())
    finally: p.terminate()

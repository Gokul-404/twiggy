import os, time, asyncio, subprocess, sys, httpx2, pytest
os.environ["DATABASE_URL"]="sqlite:///test_agent.db"
import core
from sqlalchemy.orm import Session
from langchain_core.messages import AIMessage
from agent import run_turn
P={"diet":"veg","allergens":["peanuts"],"city":"Bengaluru","budget":2000}

class Fake:
    """Deterministic scripted model (tests only; no Gemini)."""
    def __init__(s,script): s.script=list(script)
    def bind_tools(s,_): return s
    async def ainvoke(s,_): return s.script.pop(0)
def call(n,**a): return AIMessage("",tool_calls=[{"name":n,"args":a,"id":n+str(time.time_ns())}])

def test_agent_flow():
    core.seed(True)
    p=subprocess.Popen([sys.executable,"server.py"],env={**os.environ,"DATABASE_URL":str(core.engine.url),"ENABLE_EVAL":"1","PORT":"8766"})
    try:
        for _ in range(100):
            try: tok=httpx2.post("http://127.0.0.1:8766/api/eval/token",json={"profile":P}).json()["token"]; break
            except httpx2.ConnectError: time.sleep(.2)
        with Session(core.engine) as s, s.begin(): u=core.auth(s,tok); r=core.search_restaurants(s,u)["restaurants"][0]; d=core.get_menu(s,u,r["restaurant_id"])["dishes"][0]["dish_id"]
        url="http://127.0.0.1:8766/mcp"
        async def go():
            m,cid,_=await run_turn(url,tok,Fake([call("add_to_cart",dish_id=d,quantity=1),call("preview_order"),AIMessage("Preview shown. Confirm?")]),[],"add it and preview")
            assert cid
            # model tries to order after a non-confirmation: must be blocked in code
            m,cid2,tr=await run_turn(url,tok,Fake([call("place_order",confirmation_id="x"),AIMessage("Not placed.")]),m,"hmm, not sure",cid)
            assert "BLOCKED" in tr[0][2] and cid2==cid
            # no preview at all: blocked even with "yes"
            _,_,tr=await run_turn(url,tok,Fake([call("place_order"),AIMessage("x")]),[],"yes place it",None)
            assert "BLOCKED" in tr[0][2]
            m,cid3,tr=await run_turn(url,tok,Fake([call("place_order"),AIMessage("Placed.")]),m,"yes, place it",cid)
            assert "order_id" in tr[0][2] and cid3 is None
        asyncio.run(go())
    finally: p.terminate()

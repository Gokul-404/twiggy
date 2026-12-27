import os, time, subprocess, sys, httpx2
os.environ["DATABASE_URL"]="sqlite:///test_web.db"
import core
def test_web_flow():
    core.seed(True); B="http://127.0.0.1:8767"
    p=subprocess.Popen([sys.executable,"server.py"],env={**os.environ,"DATABASE_URL":str(core.engine.url),"PORT":"8767"})
    try:
        for _ in range(100):
            try: assert httpx2.get(B+"/").status_code==200; break
            except httpx2.ConnectError: time.sleep(.2)
        prof={"diet":"veg","allergens":["peanuts"],"city":"Bengaluru","budget":2000,"address":"1 Test Rd"}
        r=httpx2.post(B+"/api/register",json={"email":"a@x.com","password":"password1","profile":prof}); assert r.status_code==200
        assert httpx2.post(B+"/api/register",json={"email":"a@x.com","password":"password1","profile":prof}).status_code==422   # duplicate
        assert httpx2.post(B+"/api/login",json={"email":"a@x.com","password":"wrongwrong"}).status_code==422
        tok=httpx2.post(B+"/api/login",json={"email":"a@x.com","password":"password1"}).json()["token"]
        H=lambda t:{"Authorization":"Bearer "+t}
        T=lambda t,n,**b:httpx2.post(B+"/api/tool/"+n,json=b,headers=H(t))
        assert httpx2.put(B+"/api/profile",json={"budget":1500},headers=H(tok)).json()["budget"]==1500
        rid=T(tok,"search_restaurants").json()["restaurants"][0]["restaurant_id"]
        d=T(tok,"get_menu",restaurant_id=rid).json()["dishes"][0]["dish_id"]
        assert T(tok,"add_to_cart",dish_id=d,quantity=1).status_code==200
        cid=T(tok,"preview_order").json()["confirmation_id"]
        oid=T(tok,"place_order",confirmation_id=cid).json()["order_id"]
        assert len(T(tok,"orders").json()["orders"])==1
        other=httpx2.post(B+"/api/register",json={"email":"b@x.com","password":"password2","profile":prof}).json()["token"]
        assert T(other,"track_order",order_id=oid).status_code==422 and T("bad","view_cart").status_code==401
        ev=httpx2.post(B+"/api/chat",json={"message":"hi"},headers=H(tok)).text
        assert '"error"' in ev   # no GOOGLE_API_KEY: clear error, not a crash
    finally: p.terminate()

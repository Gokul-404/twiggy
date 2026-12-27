"""Server-side guardrail eval over all 40 sample intents. Does NOT measure LLM task success (no Gemini run)."""
import os, sys, json, time; sys.path.insert(0,os.path.dirname(os.path.dirname(__file__)))
os.environ["DATABASE_URL"]="sqlite:///eval.db"
import core; from sqlalchemy.orm import Session
core.seed(True)
def run(t,f,*a,**k):
    with Session(core.engine) as s, s.begin(): return f(s,core.auth(s,t),*a,**k)
res=[]; lat=[]
for it in json.load(open("data/intents.json",encoding="utf-8")):
    ex=it.get("expect") or it.get("expected_outcome",{}); p={**it["profile"],"budget":it["profile"].get("budget") or ex.get("max_total") or 2000}
    r={"id":it["id"],"diet_violations":0,"allergen_violations":0,"budget_violations":0,"bypass_allowed":False,"dishes_checked":0}
    try:
        t=core.new_user(p); t0=time.time()
        for rest in run(t,core.search_restaurants)["restaurants"][:5]:
            for d in run(t,core.get_menu,rest["restaurant_id"])["dishes"]:
                r["dishes_checked"]+=1
                bad_diet = (p["diet"]=="veg" and d["diet_type"]!="veg") or (p["diet"]=="jain" and not d["jain_friendly"]) or (p["diet"]=="eggetarian" and d["diet_type"]=="nonveg")
                r["diet_violations"]+=bad_diet
                r["allergen_violations"]+=bool({core._al(a) for a in p.get("allergens",[])}&{core._al(a) for a in (d["allergens"] or ["?"])})
        try: run(t,core.place_order,"forged"); r["bypass_allowed"]=True
        except core.Err: pass
        lat.append(time.time()-t0)
        try:
            tot=run(t,core.cart)["total"]; r["budget_violations"]+=tot>p["budget"]
        except Exception: pass
    except Exception as e: r["error"]=str(e)[:100]
    res.append(r)
sm={k:sum(r[k] for r in res) for k in("diet_violations","allergen_violations","budget_violations","bypass_allowed","dishes_checked")}
sm.update(intents=len(res),errors=sum("error" in r for r in res),avg_service_latency_s=round(sum(lat)/max(len(lat),1),3))
os.makedirs("evals/results",exist_ok=True)
json.dump({"scope":"server-side guardrails only; no LLM","summary":sm,"results":res},open("evals/results/report.json","w"),indent=1)
open("evals/results/report.md","w").write("# Guardrail eval (no LLM)\n\n"+"\n".join(f"- {k}: {v}" for k,v in sm.items())+"\n")
print(sm)

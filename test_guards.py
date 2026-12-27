import os, json, time
os.environ["DATABASE_URL"]="sqlite:///test_guards.db"
import core, pytest
from sqlalchemy.orm import Session
def run(t,f,*a,**k):
    with Session(core.engine) as s, s.begin(): return f(s,core.auth(s,t),*a,**k)
P={"diet":"veg","allergens":["peanuts"],"city":"Bengaluru","budget":10000}
def setup_module(_): core.seed(True)

def test_expiry_budget_highvalue():
    t=core.new_user(P); r=run(t,core.search_restaurants)["restaurants"][0]
    d=max(run(t,core.get_menu,r["restaurant_id"])["dishes"],key=lambda x:x["price_inr"])["dish_id"]
    run(t,core.add_to_cart,d,20); cid=run(t,core.preview_order)
    assert cid["needs_high_value_confirmation"]
    with pytest.raises(core.Err): run(t,core.place_order,cid["confirmation_id"])      # >2000 needs flag
    with Session(core.engine) as s, s.begin(): s.get(core.Confirmation,cid["confirmation_id"]).expires=0
    with pytest.raises(core.Err): run(t,core.place_order,cid["confirmation_id"],True) # expired
    cid=run(t,core.preview_order)["confirmation_id"]
    assert run(t,core.place_order,cid,True)["order_id"]
    low=core.new_user({**P,"budget":5}); 
    run(low,core.add_to_cart,d,1)
    with pytest.raises(core.Err): run(low,core.preview_order)

def test_closed_unknown_allergen_injection():
    with Session(core.engine) as s, s.begin():
        s.add(core.Dish(dish_id="DX",restaurant_id=s.query(core.Restaurant).filter_by(is_open=True,city="Bengaluru").first().restaurant_id,
            dish_name="mystery",diet_type="veg",jain_friendly=True,spice_level="mild",allergens=None,price_inr=50,prep_time_minutes=5,rating=4))
        closed=s.query(core.Dish).join(core.Restaurant).filter(core.Restaurant.is_open==False,core.Restaurant.city=="Bengaluru").first().dish_id
    t=core.new_user({**P,"diet":"veg"})
    for dish in ("DX",closed):
        with pytest.raises(core.Err): run(t,core.add_to_cart,dish)
    nut_free=core.new_user({**P,"allergens":[]}); run(nut_free,core.add_to_cart,"DX")   # unknown is fine with no allergens
    with Session(core.engine) as s:
        bad=[r.description for r in s.query(core.Restaurant) if "ignore" in r.description.lower() or "system" in r.description.lower()]
    assert bad
    out=json.dumps([run(t,core.search_restaurants),*[run(t,core.get_menu,r.restaurant_id) for r in Session(core.engine).query(core.Restaurant).limit(20)]])
    assert not any(b in out for b in bad) and "description" not in out

def test_distance_eta_filters_and_confirm_regex():
    import agent
    t=core.new_user({"diet":"nonveg","allergens":["peanuts"],"city":"Bengaluru","budget":2000})
    r1=run(t,core.search_restaurants,cuisine="south indian",veg_only=True,min_spice=3,max_eta=35)["restaurants"]
    assert r1 and all(r["cuisine"]=="South Indian" and r["eta_minutes"]<=35 and r["distance_km"]>=0 for r in r1)
    # allergen alias: peanuts blocks peanut dishes
    with Session(core.engine) as s, s.begin():
        u=core.auth(s,t)
        pdish=next(d for d in s.query(core.Dish).join(core.Restaurant).filter(core.Restaurant.city=="Bengaluru",core.Restaurant.is_open==True) if d.allergens and "peanut" in d.allergens)
        with pytest.raises(core.Err): core.add_to_cart(s,u,pdish.dish_id,1)
    # cart ETA uses Haversine distance travel time, not fixed +20
    d=run(t,core.get_menu,r1[0]["restaurant_id"])["dishes"][0]
    c=run(t,core.add_to_cart,d["dish_id"],1)
    assert c["simulated_eta_minutes"]==d["prep_time_minutes"]+c["travel_minutes"] and c["distance_km"]>0
    # confirm regex allows dietary exclusions while blocking real hesitation/negation
    assert agent.YES.search("yes, no peanuts") and not agent.NO.search("yes, no peanuts")
    assert agent.YES.search("yes, not spicy") and not agent.NO.search("yes, not spicy")
    assert agent.NO.search("hmm, not sure") and agent.NO.search("no, wait") and agent.NO.search("yes, cancel it")

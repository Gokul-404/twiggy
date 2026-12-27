import os, pytest
os.environ["DATABASE_URL"] = "sqlite:///test_bonus.db"
import core, agent
from sqlalchemy.orm import Session

def setup_module(_):
    core.seed(True)

def test_hinglish_confirmation_regex():
    assert agent.YES.search("haan order kar do") and not agent.NO.search("haan order kar do")
    assert agent.YES.search("pakka place kar do") and not agent.NO.search("pakka place kar do")
    assert agent.NO.search("nahi ruko")
    assert agent.NO.search("haan par ruko")
    assert agent.NO.search("mat karo")

def test_suggestions_safe_and_weather_aware():
    tok = core.new_user({"diet": "veg", "allergens": ["peanuts"], "city": "Bengaluru", "budget": 400})
    with Session(core.engine) as s, s.begin():
        u = core.auth(s, tok)
        s1 = core.get_suggestions(s, u, hour=21, weather_override={"temp_c": 21.0, "condition": "Rainy"})
        assert s1["slot"] == "Dinner" and "Rainy" in s1["reason"] and s1["dishes"]
        for d in s1["dishes"]:
            assert d["diet_type"] == "veg" and d["price_inr"] <= 400
            assert "peanut" not in (d["allergens"] or [])
        s2 = core.get_suggestions(s, u, hour=8, weather_override={"temp_c": 35.0, "condition": "Hot"})
        assert s2["slot"] == "Breakfast" and "Hot" in s2["reason"]

def test_group_order_lifecycle():
    host_tok = core.new_user({"diet": "veg", "allergens": [], "city": "Bengaluru", "budget": 2000})
    other_tok = core.new_user({"diet": "veg", "allergens": [], "city": "Bengaluru", "budget": 2000})
    with Session(core.engine) as s, s.begin():
        host, other = core.auth(s, host_tok), core.auth(s, other_tok)
        g = core.create_group(s, host)
        code = g["code"]
        r1 = core.search_restaurants(s, host)["restaurants"]
        d1 = core.get_menu(s, host, r1[0]["restaurant_id"])["dishes"][0]
        d2 = core.get_menu(s, host, r1[1]["restaurant_id"])["dishes"][0]
        # Friend 1 & Friend 2 add items from the same restaurant
        g1 = core.add_group_item(s, code, "Priya", d1["dish_id"], 2)
        assert g1["restaurant_id"] == r1[0]["restaurant_id"] and g1["by_member"]["Priya"] == d1["price_inr"] * 2
        # Different restaurant blocked while locked
        with pytest.raises(core.Err):
            core.add_group_item(s, code, "Amit", d2["dish_id"], 1)
        # Non-host cannot checkout
        with pytest.raises(core.Err):
            core.checkout_group(s, other, code)
        # Host checkout succeeds & creates a real trackable order
        out = core.checkout_group(s, host, code, confirm_high_value=True)
        assert out["status"] == "PLACED" and out["order_id"].startswith("O")
        assert len(core.orders(s, host)["orders"]) == 1
        # Duplicate checkout & post-order edits blocked
        with pytest.raises(core.Err):
            core.checkout_group(s, host, code)
        with pytest.raises(core.Err):
            core.add_group_item(s, code, "Priya", d1["dish_id"], 3)

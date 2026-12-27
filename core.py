import os, json, hashlib, secrets, time, math
from sqlalchemy import create_engine, update, delete, select, JSON, ForeignKey
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column as col, Session
from mcp.server.mcpserver.exceptions import ToolError as Err

def _db_url():
    u=os.getenv("DATABASE_URL","sqlite:///twiggy.db")
    if u.startswith("postgres://"): return "postgresql+psycopg://"+u[len("postgres://"):]
    if u.startswith("postgresql://"): return "postgresql+psycopg://"+u[len("postgresql://"):]
    return u
engine = create_engine(_db_url())
class Base(DeclarativeBase): pass
class Restaurant(Base):
    __tablename__="restaurants"
    restaurant_id: Mapped[str]=col(primary_key=True); name: Mapped[str]; city: Mapped[str]; area: Mapped[str]
    cuisine: Mapped[str]; rating: Mapped[float]; is_open: Mapped[bool]; location=col(JSON); description: Mapped[str]
class Dish(Base):
    __tablename__="dishes"
    dish_id: Mapped[str]=col(primary_key=True); restaurant_id: Mapped[str]=col(ForeignKey("restaurants.restaurant_id"))
    dish_name: Mapped[str]; diet_type: Mapped[str]; jain_friendly: Mapped[bool]; spice_level: Mapped[str]
    allergens=col(JSON(none_as_null=True), nullable=True); price_inr: Mapped[int]; prep_time_minutes: Mapped[int]; rating: Mapped[float]
class User(Base):
    __tablename__="users"
    email: Mapped[str|None]=col(unique=True,nullable=True); pw: Mapped[str|None]=col(nullable=True); address: Mapped[str|None]=col(nullable=True)
    id: Mapped[int]=col(primary_key=True); token_hash: Mapped[str]=col(unique=True); expires: Mapped[float]
    diet: Mapped[str]; allergens=col(JSON); city: Mapped[str]; budget: Mapped[int]
class CartItem(Base):
    __tablename__="cart"
    user_id: Mapped[int]=col(primary_key=True); dish_id: Mapped[str]=col(primary_key=True); qty: Mapped[int]
class Confirmation(Base):
    __tablename__="confirmations"
    id: Mapped[str]=col(primary_key=True); user_id: Mapped[int]; snapshot: Mapped[str]; expires: Mapped[float]; used: Mapped[bool]=col(default=False)
class Order(Base):
    __tablename__="orders"
    id: Mapped[str]=col(primary_key=True); user_id: Mapped[int]; details=col(JSON); history=col(JSON)
class GroupOrder(Base):
    __tablename__="group_orders"
    code: Mapped[str]=col(primary_key=True); host_id: Mapped[int]; city: Mapped[str]
    restaurant_id: Mapped[str|None]=col(nullable=True); status: Mapped[str]=col(default="OPEN")
    order_id: Mapped[str|None]=col(nullable=True); created: Mapped[float]
class GroupItem(Base):
    __tablename__="group_items"
    id: Mapped[int]=col(primary_key=True,autoincrement=True); code: Mapped[str]=col(ForeignKey("group_orders.code"))
    member: Mapped[str]; dish_id: Mapped[str]; qty: Mapped[int]

_DIET={"veg":"veg","jain":"jain","egg":"eggetarian","eggetarian":"eggetarian","nonveg":"nonveg"}
_SPICE={0:"mild",1:"mild",2:"medium",3:"hot",4:"very_hot",5:"very_hot"}
_AL={"peanuts":"peanut","eggs":"egg","milk":"dairy","tree nuts":"tree_nut","tree_nuts":"tree_nut","soybeans":"soy","soya":"soy","wheat":"gluten"}
def _al(x): k=x.strip().lower(); return _AL.get(k,k)
def _norm_row(model,r):
    if model is Restaurant:
        return dict(restaurant_id=r.get("restaurant_id") or r["id"],name=r["name"],city=r["city"],
            area=r.get("area") or r.get("open_hours") or "",cuisine=r["cuisine"],rating=r["rating"],
            is_open=r["is_open"],location=r.get("location") or {"lat":r["lat"],"lon":r["lng"]},description=r["description"])
    sp=r["spice_level"]
    return dict(dish_id=r.get("dish_id") or r["id"],restaurant_id=r["restaurant_id"],dish_name=r.get("dish_name") or r["name"],
        diet_type=_DIET[r.get("diet_type") or r["veg_type"]],jain_friendly=r["jain_friendly"],
        spice_level=_SPICE.get(sp,"medium") if isinstance(sp,int) else str(sp),allergens=r.get("allergens"),
        price_inr=r["price_inr"] if r.get("price_inr") is not None else r["price"],
        prep_time_minutes=r["prep_time_minutes"] if r.get("prep_time_minutes") is not None else r["prep_minutes"],rating=r["rating"])

_SEEDED=False
def ensure_seeded():
    global _SEEDED
    if _SEEDED: return
    Base.metadata.create_all(engine)
    with Session(engine) as s:
        empty=s.query(Restaurant).count()==0
    if empty: seed()
    _SEEDED=True

def seed(reset=False):
    if reset: Base.metadata.drop_all(engine)
    Base.metadata.create_all(engine)
    with Session(engine) as s, s.begin():
        ids=set()
        for model,name in ((Restaurant,"restaurants"),(Dish,"dishes")):
            for r in json.load(open(os.path.join(os.path.dirname(__file__),"data",name+".json"),encoding="utf-8")):
                row=_norm_row(model,r)
                if model is Restaurant: ids.add(row["restaurant_id"])
                elif row["restaurant_id"] not in ids: raise ValueError("orphan dish "+row["dish_id"])
                s.merge(model(**row))

def h(t): return hashlib.sha256(t.encode()).hexdigest()
from sqlalchemy.exc import IntegrityError
def _pw(p,salt=None):
    salt=salt or os.urandom(16); return salt.hex()+"$"+hashlib.scrypt(p.encode(),salt=salt,n=2**14,r=8,p=1).hex()
def _profile(p):
    diet,al,city,budget=p.get("diet"),p.get("allergens",[]),p.get("city"),p.get("budget")
    if diet not in ("veg","jain","eggetarian","nonveg") or not isinstance(al,list) or not all(isinstance(a,str) for a in al) \
       or not isinstance(city,str) or not city or type(budget) is not int or budget<=0: raise ValueError("invalid profile")
    return dict(diet=diet,allergens=[a.strip().lower() for a in al],city=city,budget=budget)
def new_user(p,email=None,password=None):
    f=_profile(p); token=secrets.token_urlsafe(32)
    if email is not None and (not isinstance(email,str) or "@" not in email or not isinstance(password,str) or len(password)<8):
        raise ValueError("invalid email or password (min 8 chars)")
    try:
        with Session(engine) as s, s.begin():
            s.add(User(token_hash=h(token),expires=time.time()+86400,email=email and email.lower(),pw=_pw(password) if email else None,address=p.get("address") if isinstance(p.get("address"),str) else None,**f))
    except IntegrityError: raise ValueError("email already registered")
    return token
def login(email,password):
    with Session(engine) as s, s.begin():
        u=s.scalar(select(User).where(User.email==str(email).lower()))
        if not u or not u.pw or not secrets.compare_digest(_pw(str(password),bytes.fromhex(u.pw.split("$")[0])),u.pw): raise ValueError("invalid credentials")
        t=secrets.token_urlsafe(32); u.token_hash=h(t); u.expires=time.time()+86400  # new login replaces old session
        return t
def set_profile(s,u,p):
    f=_profile({**dict(diet=u.diet,allergens=u.allergens,city=u.city,budget=u.budget),**{k:v for k,v in p.items() if k in("diet","allergens","city","budget")}})
    for k,v in f.items(): setattr(u,k,v)
    if isinstance(p.get("address"),str): u.address=p["address"][:200]
    s.execute(delete(Confirmation).where(Confirmation.user_id==u.id))
def orders(s,u):
    return {"orders":[track_order(s,u,o.id) for o in s.scalars(select(Order).where(Order.user_id==u.id))]}

def auth(s,token):
    u=s.scalar(select(User).where(User.token_hash==h(token),User.expires>time.time()))
    if not u: raise Err("unauthorized")
    return u

def unsafe(u,d):
    ok={"veg":d.diet_type=="veg","jain":d.diet_type=="veg" and d.jain_friendly is True,
        "eggetarian":d.diet_type in("veg","eggetarian"),"nonveg":True}[u.diet]
    if not ok: return "violates dietary profile"
    if u.allergens:
        if d.allergens is None: return "allergen information unknown"
        if {_al(a) for a in u.allergens}&{_al(a) for a in d.allergens}: return "contains a listed allergen"
def card(d): return {k:getattr(d,k) for k in ("dish_id","dish_name","price_inr","diet_type","jain_friendly","spice_level","allergens","rating","prep_time_minutes")}

_CITY_LOC={"Bengaluru":(12.9716,77.5946),"Mumbai":(19.0760,72.8777),"Delhi":(28.6139,77.2090),"Hyderabad":(17.3850,78.4867),"Chennai":(13.0827,80.2707),"Pune":(18.5204,73.8567)}
_SPICE_RANK={"mild":1,"medium":2,"hot":3,"very_hot":4}
def _haversine_km(lat1,lon1,lat2,lon2):
    r=6371.0; p1,p2=math.radians(lat1),math.radians(lat2)
    a=math.sin((p2-p1)/2)**2+math.cos(p1)*math.cos(p2)*math.sin(math.radians(lon2-lon1)/2)**2
    return 2*r*math.asin(math.sqrt(a))
def _eta(r,prep):
    loc=r.location or {}; lat,lon=loc.get("lat"),loc.get("lon"); ref=_CITY_LOC.get(r.city)
    if lat is not None and lon is not None and ref:
        km=round(_haversine_km(ref[0],ref[1],lat,lon),1); travel=max(5,round(km*4))
    else: km,travel=5.0,20
    return km,travel,prep+travel

def search_restaurants(s,u,cuisine=None,max_price=None,min_rating=0,max_prep=None,max_eta=None,veg_only=False,min_spice=None,max_spice=None):
    from sqlalchemy import func
    q=select(Restaurant,Dish).join(Dish,Dish.restaurant_id==Restaurant.restaurant_id).where(Restaurant.city==u.city,Restaurant.is_open,Restaurant.rating>=min_rating)
    if cuisine: q=q.where(func.lower(Restaurant.cuisine)==cuisine.strip().lower())
    if max_price is not None: q=q.where(Dish.price_inr<=max_price)
    if max_prep is not None: q=q.where(Dish.prep_time_minutes<=max_prep)
    if veg_only: q=q.where(Dish.diet_type=="veg")
    out={}
    for r,d in s.execute(q.order_by(Restaurant.rating.desc(),Dish.prep_time_minutes.asc())):
        if unsafe(u,d): continue
        sp=_SPICE_RANK.get(d.spice_level,2)
        if min_spice is not None and sp<min_spice: continue
        if max_spice is not None and sp>max_spice: continue
        km,travel,eta=_eta(r,d.prep_time_minutes)
        if max_eta is not None and eta>max_eta: continue
        cur=out.get(r.restaurant_id)
        if not cur or eta<cur["eta_minutes"]:
            out[r.restaurant_id]={"restaurant_id":r.restaurant_id,"name":r.name,"cuisine":r.cuisine,"rating":r.rating,"area":r.area,"distance_km":km,"eta_minutes":eta}
    return {"restaurants":list(out.values())[:10]}
def get_menu(s,u,restaurant_id):
    ds=s.scalars(select(Dish).where(Dish.restaurant_id==restaurant_id))
    return {"dishes":[card(d) for d in ds if not unsafe(u,d)]}

def cart(s,u):
    items,rest,prep=[],None,0
    for c in s.scalars(select(CartItem).where(CartItem.user_id==u.id).order_by(CartItem.dish_id)):
        d=s.get(Dish,c.dish_id); rest=s.get(Restaurant,d.restaurant_id)
        items.append({"dish_id":d.dish_id,"name":d.dish_name,"qty":c.qty,"price":d.price_inr}); prep=max(prep,d.prep_time_minutes)
    sub=sum(i["price"]*i["qty"] for i in items); tax=round(sub*.05); fee=30 if items else 0
    km,travel,eta=_eta(rest,prep) if (items and rest) else (0,0,0)
    return {"items":items,"restaurant_id":rest.restaurant_id if rest else None,"subtotal":sub,"tax":tax,"delivery_fee":fee,"total":sub+tax+fee,"distance_km":km,"travel_minutes":travel,"simulated_eta_minutes":eta}
def check(s,u,d):
    if not d: raise Err("dish not found")
    r=s.get(Restaurant,d.restaurant_id)
    if not r.is_open: raise Err("restaurant is closed")
    if r.city!=u.city: raise Err("restaurant does not deliver to your city")
    if why:=unsafe(u,d): raise Err("dish "+why)
def add_to_cart(s,u,dish_id,quantity=1):
    """quantity sets the new quantity; 0 removes the dish."""
    if not 0<=quantity<=20: raise Err("quantity must be 0 to 20")
    item=s.get(CartItem,(u.id,dish_id))
    if quantity==0:
        if item: s.delete(item)
    else:
        d=s.get(Dish,dish_id); check(s,u,d)
        if cart(s,u)["restaurant_id"] not in (None,d.restaurant_id): raise Err("cart holds another restaurant; remove those items first")
        s.merge(CartItem(user_id=u.id,dish_id=dish_id,qty=quantity))
    s.execute(delete(Confirmation).where(Confirmation.user_id==u.id)); s.flush()
    return cart(s,u)
def validated(s,u):
    c=cart(s,u)
    if not c["items"]: raise Err("cart is empty")
    for i in c["items"]: check(s,u,s.get(Dish,i["dish_id"]))
    if c["total"]>u.budget: raise Err(f"total {c['total']} exceeds budget {u.budget}")
    return c,h(json.dumps(c,sort_keys=True))
def preview_order(s,u):
    c,snap=validated(s,u); cid=secrets.token_urlsafe(16)
    s.add(Confirmation(id=cid,user_id=u.id,snapshot=snap,expires=time.time()+300))
    return {**c,"confirmation_id":cid,"delivery_address":u.address or "Simulated address, "+u.city,"needs_high_value_confirmation":c["total"]>2000}
def place_order(s,u,confirmation_id,confirm_high_value=False):
    k=s.get(Confirmation,confirmation_id)
    if not k or k.user_id!=u.id: raise Err("invalid confirmation")
    c,snap=validated(s,u)
    if snap!=k.snapshot: raise Err("cart or price changed; preview again")
    if c["total"]>2000 and not confirm_high_value: raise Err("orders above 2000 need explicit high-value confirmation")
    n=s.execute(update(Confirmation).where(Confirmation.id==k.id,Confirmation.used==False,Confirmation.expires>time.time()).values(used=True)).rowcount
    if n!=1: raise Err("confirmation expired or already used")
    o=Order(id="O"+secrets.token_hex(6),user_id=u.id,details=c,history=[["PLACED",time.time()]]); s.add(o)
    s.execute(delete(CartItem).where(CartItem.user_id==u.id))
    return {"order_id":o.id,"status":"PLACED",**c}
FLOW=["PLACED","ACCEPTED","PREPARING","OUT_FOR_DELIVERY","DELIVERED"]
def order(s,u,oid):
    o=s.get(Order,oid,with_for_update=True)
    if not o or o.user_id!=u.id: raise Err("order not found")
    hist=list(o.history)
    if hist[-1][0]!="CANCELLED":
        step=min(int((time.time()-hist[0][1])//60),4)  # simulation: one stage per minute
        hist+=[[FLOW[i],hist[0][1]+60*i] for i in range(len(hist),step+1)]; o.history=hist
    return o
def track_order(s,u,order_id):
    o=order(s,u,order_id); return {"order_id":o.id,"status":o.history[-1][0],"history":o.history,"simulated":True,**o.details}
def cancel_order(s,u,order_id):
    o=order(s,u,order_id)
    if o.history[-1][0] not in ("PLACED","ACCEPTED"): raise Err("order can no longer be cancelled")
    o.history=o.history+[["CANCELLED",time.time()]]; return {"order_id":o.id,"status":"CANCELLED"}

# ---- Bonus: Time-of-day + weather suggestions ----
_WMO_RAIN={51,53,55,56,57,61,63,65,66,67,80,81,82,95,96,99}
_W_CACHE={}
def _fetch_weather(city):
    now=time.time(); hit=_W_CACHE.get(city)
    if hit and now-hit[0]<600: return hit[1]
    ref=_CITY_LOC.get(city)
    if not ref: return None
    try:
        import urllib.request
        url=f"https://api.open-meteo.com/v1/forecast?latitude={ref[0]}&longitude={ref[1]}&current=temperature_2m,weather_code"
        with urllib.request.urlopen(url,timeout=2.5) as resp:
            cur=json.loads(resp.read().decode())["current"]
        temp=round(float(cur["temperature_2m"]),1); code=int(cur.get("weather_code",0))
        cond="Rainy" if code in _WMO_RAIN else ("Hot" if temp>=32 else ("Cool" if temp<22 else "Pleasant"))
        val={"temp_c":temp,"condition":cond}
    except Exception: val=None
    _W_CACHE[city]=(now,val); return val

def _meal_slot(hour):
    if 5<=hour<11: return "Breakfast",["South Indian","Healthy"]
    if 11<=hour<16: return "Lunch",["Biryani","North Indian","South Indian"]
    if 16<=hour<19: return "Evening snack",["Street Food","Desserts"]
    if 19<=hour<23: return "Dinner",["North Indian","Chinese","Biryani","Seafood"]
    return "Late night",["Biryani","Chinese","Street Food"]

def get_suggestions(s,u,hour=None,weather_override=None):
    ist_h=int(((time.time()+19800)//3600)%24) if hour is None else hour
    slot,cuisines=_meal_slot(ist_h)
    w=_fetch_weather(u.city) if weather_override is None else weather_override
    reason=f"Picked for {slot.lower()}"
    if w:
        c=w["condition"]
        if c=="Rainy": cuisines=["Chinese","Street Food","Biryani","North Indian"]; reason=f"{slot} · Rainy ({w['temp_c']}°C), great for warm comfort food"
        elif c=="Hot": cuisines=["Healthy","Desserts","South Indian"]; reason=f"{slot} · Hot ({w['temp_c']}°C), lighter picks for the heat"
        elif c=="Cool": cuisines=["North Indian","Biryani","Chinese","South Indian"]; reason=f"{slot} · Cool ({w['temp_c']}°C), hearty warm options"
        else: reason=f"{slot} · {w['temp_c']}°C in {u.city}"
    q=select(Restaurant,Dish).join(Dish,Dish.restaurant_id==Restaurant.restaurant_id).where(
        Restaurant.city==u.city,Restaurant.is_open,Dish.price_inr<=u.budget)
    picks=[]; seen_r=set()
    rows=list(s.execute(q.order_by(Restaurant.rating.desc(),Dish.rating.desc())))
    for want_pref in (True,False):
        for r,d in rows:
            if len(picks)>=4: break
            if r.restaurant_id in seen_r or unsafe(u,d): continue
            if want_pref and r.cuisine not in cuisines: continue
            if any(p["dish_id"]==d.dish_id for p in picks): continue
            km,travel,eta=_eta(r,d.prep_time_minutes)
            picks.append({**card(d),"restaurant_id":r.restaurant_id,"restaurant_name":r.name,"cuisine":r.cuisine,"eta_minutes":eta,"distance_km":km})
            seen_r.add(r.restaurant_id)
        if len(picks)>=4: break
    return {"slot":slot,"reason":reason,"weather":w,"dishes":picks}

# ---- Bonus: Group orders via shareable link ----
def create_group(s,u):
    code=secrets.token_hex(4).upper()
    g=GroupOrder(code=code,host_id=u.id,city=u.city,status="OPEN",created=time.time())
    s.add(g); s.flush(); return get_group(s,code)

def get_group(s,code):
    g=s.get(GroupOrder,str(code).upper())
    if not g: raise Err("group order not found")
    items=[]; by_member={}; prep=0
    rest=s.get(Restaurant,g.restaurant_id) if g.restaurant_id else None
    for gi in s.scalars(select(GroupItem).where(GroupItem.code==g.code).order_by(GroupItem.id)):
        d=s.get(Dish,gi.dish_id)
        if not d: continue
        line=d.price_inr*gi.qty; prep=max(prep,d.prep_time_minutes)
        items.append({"dish_id":d.dish_id,"name":d.dish_name,"member":gi.member,"qty":gi.qty,"price":d.price_inr,"line_total":line,"diet_type":d.diet_type,"allergens":d.allergens})
        by_member[gi.member]=by_member.get(gi.member,0)+line
    sub=sum(i["line_total"] for i in items); tax=round(sub*.05); fee=30 if items else 0
    km,travel,eta=_eta(rest,prep) if (items and rest) else (0,0,0)
    return {"code":g.code,"host_id":g.host_id,"city":g.city,"restaurant_id":g.restaurant_id,"restaurant_name":rest.name if rest else None,
        "status":g.status,"order_id":g.order_id,"items":items,"by_member":by_member,
        "subtotal":sub,"tax":tax,"delivery_fee":fee,"total":sub+tax+fee,"distance_km":km,"simulated_eta_minutes":eta}

def add_group_item(s,code,member,dish_id,quantity=1):
    g=s.get(GroupOrder,str(code).upper())
    if not g: raise Err("group order not found")
    if g.status!="OPEN": raise Err("group order is already placed")
    member=str(member or "").strip()[:40]
    if not member: raise Err("enter your name")
    if type(quantity) is not int or not 0<=quantity<=20: raise Err("quantity must be 0 to 20")
    existing=s.scalar(select(GroupItem).where(GroupItem.code==g.code,GroupItem.member==member,GroupItem.dish_id==dish_id))
    if quantity==0:
        if existing: s.delete(existing)
    else:
        d=s.get(Dish,dish_id)
        if not d: raise Err("dish not found")
        r=s.get(Restaurant,d.restaurant_id)
        if not r.is_open: raise Err("restaurant is closed")
        if r.city!=g.city: raise Err("restaurant does not deliver to "+g.city)
        if g.restaurant_id not in (None,r.restaurant_id): raise Err("group cart is locked to "+s.get(Restaurant,g.restaurant_id).name)
        g.restaurant_id=r.restaurant_id
        if existing: existing.qty=quantity
        else: s.add(GroupItem(code=g.code,member=member,dish_id=dish_id,qty=quantity))
    s.flush()
    if not s.scalar(select(GroupItem).where(GroupItem.code==g.code)): g.restaurant_id=None
    return get_group(s,g.code)

def group_menu(s,code):
    g=s.get(GroupOrder,str(code).upper())
    if not g: raise Err("group order not found")
    if g.restaurant_id:
        rs=[s.get(Restaurant,g.restaurant_id)]
    else:
        rs=list(s.scalars(select(Restaurant).where(Restaurant.city==g.city,Restaurant.is_open).order_by(Restaurant.rating.desc()).limit(6)))
    out=[]
    for r in rs:
        if not r or not r.is_open: continue
        ds=[card(d) for d in s.scalars(select(Dish).where(Dish.restaurant_id==r.restaurant_id).order_by(Dish.rating.desc()).limit(10))]
        out.append({"restaurant_id":r.restaurant_id,"name":r.name,"cuisine":r.cuisine,"rating":r.rating,"dishes":ds})
    return {"city":g.city,"locked_restaurant_id":g.restaurant_id,"restaurants":out}

def checkout_group(s,u,code,confirm_high_value=False):
    g=s.get(GroupOrder,str(code).upper())
    if not g: raise Err("group order not found")
    if g.host_id!=u.id: raise Err("only the host can place the group order")
    if g.status!="OPEN": raise Err("group order is already placed")
    info=get_group(s,g.code)
    if not info["items"]: raise Err("group cart is empty")
    rest=s.get(Restaurant,g.restaurant_id)
    if not rest or not rest.is_open: raise Err("restaurant is closed")
    if info["total"]>2000 and not confirm_high_value: raise Err("group orders above 2000 need explicit high-value confirmation")
    oid="O"+secrets.token_hex(6)
    details={"items":[{"dish_id":i["dish_id"],"name":f"{i['name']} ({i['member']})","qty":i["qty"],"price":i["price"]} for i in info["items"]],
        "restaurant_id":g.restaurant_id,"subtotal":info["subtotal"],"tax":info["tax"],"delivery_fee":info["delivery_fee"],
        "total":info["total"],"distance_km":info["distance_km"],"simulated_eta_minutes":info["simulated_eta_minutes"],"group_code":g.code}
    s.add(Order(id=oid,user_id=u.id,details=details,history=[["PLACED",time.time()]]))
    g.status="ORDERED"; g.order_id=oid
    return {"order_id":oid,"status":"PLACED","group_code":g.code,**details}

import {useEffect,useRef,useState} from 'react'
import {call,tool,chat,tok} from './api'
import Auth from './Auth'
import Hold from './Hold'
import GroupPage from './GroupPage'

const CUISINES=['','South Indian','North Indian','Biryani','Chinese','Street Food','Healthy','Seafood','Desserts']
const CITIES=['Bengaluru','Mumbai','Delhi','Hyderabad','Chennai','Pune']
const KNOWN_ALLERGENS=['peanut','dairy','gluten','soy','tree_nut','egg','shellfish']
const DIET_COLOR:any={veg:'#15803D',eggetarian:'#B45309',nonveg:'#B91C1C'}
const SPICE_TEXT:any={mild:'Mild',medium:'Medium',hot:'Hot',very_hot:'Very hot'}
const STAGES=[
  {id:'PLACED',label:'Placed'},
  {id:'ACCEPTED',label:'Accepted'},
  {id:'PREPARING',label:'Preparing'},
  {id:'OUT_FOR_DELIVERY',label:'On the way'},
  {id:'DELIVERED',label:'Delivered'},
]
const TOOL_LABEL:any={
  search_restaurants:'Searched restaurants',
  get_menu:'Checked menu',
  add_to_cart:'Updated cart',
  view_cart:'Viewed cart',
  preview_order:'Previewed order',
  place_order:'Placed order',
  track_order:'Tracked order',
  cancel_order:'Cancelled order',
}
const SUGGESTIONS=[
  'Spicy veg under ₹300 in 30 min',
  'Kuch spicy veg 300 ke andar',
  'Best South Indian near me',
  'Light healthy dinner',
]

type ChatMsg={role:'user'|'genie'|'error',text:string,tools?:string[]}

export default function App(){
  const m=window.location.pathname.match(/^\/group\/([A-Za-z0-9]+)/)
  if(m) return <GroupPage code={m[1].toUpperCase()}/>
  const [me,setMe]=useState<any>(null)
  const load=()=>call('profile',null,'GET').then(setMe).catch(()=>{tok.set('');setMe(false)})
  useEffect(()=>{tok.get()?load():setMe(false)},[])
  if(me===null) return null
  return me?<Board me={me} onProfile={setMe} out={()=>{tok.set('');setMe(false)}}/>:<Auth onIn={load}/>
}

function DietMark({type}:{type:string}){
  const c=DIET_COLOR[type]||'#15803D'
  return (
    <span title={type} className="inline-flex items-center justify-center w-3.5 h-3.5 rounded-[3px] border shrink-0" style={{borderColor:c}}>
      <span className="w-1.5 h-1.5 rounded-full" style={{background:c}}/>
    </span>
  )
}

function Board({me,onProfile,out}:any){
  const [rests,setRests]=useState<any[]>([])
  const [rid,setRid]=useState('')
  const [menu,setMenu]=useState<any[]>([])
  const [cart,setCart]=useState<any>({items:[]})
  const [pv,setPv]=useState<any>(null)
  const [orders,setOrders]=useState<any[]>([])
  const [cuisine,setCuisine]=useState('')
  const [vegOnly,setVegOnly]=useState(false)
  const [spicy,setSpicy]=useState(false)
  const [fast,setFast]=useState(false)
  const [ask,setAsk]=useState('')
  const [sending,setSending]=useState(false)
  const [msgs,setMsgs]=useState<ChatMsg[]>([
    {role:'genie',text:`Tell me what you'd like to eat in ${me.city}. Results automatically respect your ${me.diet} profile${me.allergens?.length?`, excluding ${me.allergens.join(', ')}`:''}, within ₹${me.budget}.`}
  ])
  const [over,setOver]=useState(false)
  const [toast,setToast]=useState<{kind:'err'|'ok',text:string}|null>(null)
  const [editOpen,setEditOpen]=useState(false)
  const [sug,setSug]=useState<any>(null)
  const chatEnd=useRef<HTMLDivElement>(null)
  const startGroup=async()=>{
    try{
      const g=await call('group',{})
      localStorage.setItem('g_host_code',g.code)
      window.location.href=g.share_path
    }catch(e:any){flash(e.message)}
  }

  const flash=(text:string,kind:'err'|'ok'='err')=>{
    setToast({kind,text}); setTimeout(()=>setToast(null),3800)
  }
  const loadRestaurants=(ov?:{cuisine?:string,vegOnly?:boolean,spicy?:boolean,fast?:boolean})=>{
    const c=ov?.cuisine??cuisine, v=ov?.vegOnly??vegOnly, s=ov?.spicy??spicy, f=ov?.fast??fast
    const params:any={}
    if(c) params.cuisine=c
    if(v) params.veg_only=true
    if(s) params.min_spice=3
    if(f) params.max_eta=30
    return tool('search_restaurants',params).then(r=>setRests(r.restaurants)).catch(e=>flash(e.message))
  }
  const refresh=()=>{
    tool('view_cart').then(setCart).catch(e=>flash(e.message))
    tool('orders').then(r=>setOrders(r.orders)).catch(()=>{})
  }
  useEffect(()=>{
    loadRestaurants(); refresh()
    call('suggestions',null,'GET').then(setSug).catch(()=>{})
    const t=setInterval(()=>tool('orders').then(r=>setOrders(r.orders)).catch(()=>{}),6000)
    return()=>clearInterval(t)
  },[])
  useEffect(()=>{chatEnd.current?.scrollIntoView({behavior:'smooth',block:'nearest'})},[msgs,sending])

  const open=(id:string)=>{
    setRid(id)
    tool('get_menu',{restaurant_id:id}).then(r=>setMenu(r.dishes)).catch(e=>flash(e.message))
  }
  const qty=(id:string)=>cart.items?.find((i:any)=>i.dish_id===id)?.qty||0
  const setQ=(id:string,q:number)=>{
    setPv(null)
    tool('add_to_cart',{dish_id:id,quantity:q}).then(setCart).catch(e=>flash(e.message))
  }
  const wish=async(text?:string)=>{
    const m=(text??ask).trim()
    if(!m||sending) return
    setAsk(''); setSending(true)
    setMsgs(prev=>[...prev,{role:'user',text:m}])
    const tools:string[]=[]
    try{
      await chat(m,e=>{
        if(e.type==='tool'){
          tools.push(TOOL_LABEL[e.name]||e.name)
        }else if(e.type==='error'){
          setMsgs(prev=>[...prev,{role:'error',text:e.text,tools:tools.length?[...tools]:undefined}])
        }else{
          setMsgs(prev=>[...prev,{role:'genie',text:e.text,tools:tools.length?[...tools]:undefined}])
        }
      })
    }catch(e:any){
      setMsgs(prev=>[...prev,{role:'error',text:e.message||'Could not reach Genie.'}])
    }finally{
      setSending(false); setPv(null); refresh()
    }
  }
  const preview=()=>tool('preview_order').then(setPv).catch(e=>flash(e.message))
  const place=()=>tool('place_order',{confirmation_id:pv.confirmation_id,confirm_high_value:pv.needs_high_value_confirmation})
    .then(r=>{
      setPv(null); refresh()
      flash(`Order ${r.order_id} placed.`,'ok')
      setMsgs(prev=>[...prev,{role:'genie',text:`Order ${r.order_id} (₹${r.total}) is placed. You can track it in the Orders section below.`}])
    }).catch(e=>flash(e.message))
  const drop=(e:any)=>{e.preventDefault();setOver(false);const id=e.dataTransfer.getData('dish');if(id)setQ(id,qty(id)+1)}
  const selRest=rests.find(r=>r.restaurant_id===rid)
  const budgetPct=Math.min(100,Math.round(((cart.total||0)/Math.max(me.budget,1))*100))
  const overBudget=(cart.total||0)>me.budget

  return (
    <div className="min-h-screen bg-[#F9F8F6] pb-16">
      {/* Simple sticky navbar */}
      <header className="sticky top-0 z-30 bg-white border-b border-stone-200">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <span className="text-lg font-extrabold tracking-tight text-stone-900 shrink-0">
              Twiggy <span className="text-[#E5532D]">Genie</span>
            </span>
            <span className="hidden sm:inline text-stone-300">|</span>
            <span className="hidden sm:inline text-xs text-stone-500 truncate max-w-[240px]">
              {me.address||me.city}
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button onClick={startGroup}
              className="rounded-lg border border-stone-200 bg-white hover:border-[#E5532D] hover:text-[#E5532D] px-2.5 sm:px-3 py-1.5 text-xs font-semibold text-stone-700 transition-colors">
              <span className="sm:hidden">Group</span>
              <span className="hidden sm:inline">Group order</span>
            </button>
            <button onClick={()=>setEditOpen(true)}
              className="flex items-center gap-1.5 rounded-lg border border-stone-200 bg-stone-50 hover:border-stone-400 px-2.5 sm:px-3 py-1.5 text-xs font-medium text-stone-700 transition-colors">
              <DietMark type={me.diet==='jain'?'veg':me.diet}/>
              <span className="capitalize">{me.diet}</span>
              <span className="hidden md:inline text-stone-400">·</span>
              <span className="hidden md:inline">₹{me.budget}</span>
              {me.allergens?.length>0&&<span className="hidden md:inline text-red-700">· no {me.allergens.join(', ')}</span>}
              <span className="text-[#E5532D] font-semibold ml-1">Edit</span>
            </button>
            <button onClick={out}
              className="rounded-lg border border-stone-200 hover:border-stone-400 px-3 py-1.5 text-xs font-semibold text-stone-700 transition-colors">
              Log out
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 pt-6 grid gap-6 lg:grid-cols-[1fr_340px]">
        <div className="space-y-8 min-w-0">

          {/* Genie AI Assistant */}
          <section className="rounded-2xl bg-white border border-stone-200 p-4 sm:p-5 space-y-4">
            <div className="flex items-center justify-between gap-2 border-b border-stone-100 pb-3">
              <div>
                <h1 className="text-base font-bold text-stone-900">Genie Assistant</h1>
                <p className="text-xs text-stone-500">Order in plain language or edit your cart across turns</p>
              </div>
              <span className="text-[11px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-md px-2 py-0.5">
                Online
              </span>
            </div>

            <div className="max-h-56 overflow-y-auto space-y-2.5 pr-1">
              {msgs.map((m,i)=>(
                <div key={i} className={'flex flex-col '+(m.role==='user'?'items-end':'items-start')}>
                  {m.tools&&m.tools.length>0&&(
                    <div className="flex flex-wrap gap-1 mb-1">
                      {m.tools.map((t,k)=>(
                        <span key={k} className="rounded border border-stone-200 bg-stone-50 px-1.5 py-0.5 text-[10px] font-medium text-stone-500">
                          {t}
                        </span>
                      ))}
                    </div>
                  )}
                  <div className={
                    'max-w-[88%] rounded-xl px-3.5 py-2 text-sm leading-relaxed whitespace-pre-wrap '+
                    (m.role==='user'
                      ?'bg-[#E5532D] text-white font-medium'
                      :m.role==='error'
                      ?'bg-red-50 border border-red-200 text-red-700'
                      :'bg-stone-100 text-stone-800')
                  }>{m.text}</div>
                </div>
              ))}
              {sending&&(
                <div className="flex items-start">
                  <div className="rounded-xl bg-stone-100 px-3.5 py-2 text-sm text-stone-500">
                    Checking restaurants and menus…
                  </div>
                </div>
              )}
              <div ref={chatEnd}/>
            </div>

            <div className="flex gap-2 overflow-x-auto no-scrollbar">
              {SUGGESTIONS.map(q=>(
                <button key={q} type="button" onClick={()=>wish(q)} disabled={sending}
                  className="shrink-0 rounded-lg border border-stone-200 bg-stone-50 hover:border-[#E5532D] hover:text-[#E5532D] px-2.5 py-1 text-xs font-medium text-stone-600 transition-colors disabled:opacity-50">
                  {q}
                </button>
              ))}
            </div>

            <form onSubmit={e=>{e.preventDefault();wish()}} className="flex gap-2">
              <input
                value={ask} onChange={e=>setAsk(e.target.value)}
                placeholder='Ask in English or Hinglish, e.g. "kuch spicy veg 300 ke andar"'
                className="flex-1 min-w-0 rounded-lg border border-stone-300 bg-white px-3.5 py-2.5 text-sm outline-none transition-colors focus:border-[#E5532D]"
              />
              <button type="submit" disabled={sending||!ask.trim()}
                className="rounded-lg bg-[#E5532D] hover:bg-[#CC4521] text-white font-semibold text-sm px-4 py-2.5 transition-colors disabled:opacity-50 shrink-0">
                {sending?'Sending…':'Send'}
              </button>
            </form>
          </section>

          {/* Time-of-day & Weather Suggestions */}
          {sug?.dishes?.length>0&&(
            <section className="space-y-2.5">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="text-base font-bold text-stone-900">Picked for now</h2>
                <span className="text-xs text-stone-500">{sug.reason}</span>
              </div>
              <div className="grid gap-3 grid-cols-1 sm:grid-cols-2 xl:grid-cols-4">
                {sug.dishes.map((d:any)=>(
                  <div key={d.dish_id} className="rounded-xl bg-white border border-stone-200 p-3.5 flex flex-col justify-between gap-2">
                    <div className="space-y-1">
                      <div className="flex items-center gap-1.5">
                        <DietMark type={d.diet_type}/>
                        <span className="text-xs text-stone-500 truncate">{d.restaurant_name}</span>
                      </div>
                      <div className="text-sm font-semibold text-stone-900 leading-snug">{d.dish_name}</div>
                      <div className="text-[11px] text-stone-500">{d.cuisine} · {d.eta_minutes} min</div>
                    </div>
                    <div className="flex items-center justify-between pt-1">
                      <span className="text-sm font-bold text-stone-900">₹{d.price_inr}</span>
                      <button onClick={()=>setQ(d.dish_id,qty(d.dish_id)+1)}
                        className="rounded-md border border-[#E5532D] text-[#E5532D] hover:bg-[#E5532D] hover:text-white text-xs font-semibold px-2.5 py-1 transition-colors">
                        Add
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Filters & Restaurants */}
          <section className="space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
              <h2 className="text-lg font-bold text-stone-900">Restaurants in {me.city}</h2>
              <span className="text-xs text-stone-500">{rests.length} open and safe for your profile</span>
            </div>

            <div className="space-y-2.5">
              <div className="flex gap-2 overflow-x-auto no-scrollbar pb-0.5">
                {CUISINES.map(c=>{
                  const active=cuisine===c
                  return (
                    <button key={c||'all'} type="button"
                      onClick={()=>{setCuisine(c);loadRestaurants({cuisine:c})}}
                      className={'shrink-0 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors '+(active?'bg-stone-900 border-stone-900 text-white':'bg-white border-stone-200 text-stone-700 hover:border-stone-400')}>
                      {c||'All cuisines'}
                    </button>
                  )
                })}
              </div>
              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={()=>{const v=!vegOnly;setVegOnly(v);loadRestaurants({vegOnly:v})}}
                  className={'rounded-md border px-2.5 py-1 text-xs font-medium transition-colors '+(vegOnly?'border-emerald-600 bg-emerald-50 text-emerald-800':'border-stone-200 bg-white text-stone-600 hover:border-stone-400')}>
                  Pure veg
                </button>
                <button type="button" onClick={()=>{const v=!spicy;setSpicy(v);loadRestaurants({spicy:v})}}
                  className={'rounded-md border px-2.5 py-1 text-xs font-medium transition-colors '+(spicy?'border-red-600 bg-red-50 text-red-800':'border-stone-200 bg-white text-stone-600 hover:border-stone-400')}>
                  Spicy
                </button>
                <button type="button" onClick={()=>{const v=!fast;setFast(v);loadRestaurants({fast:v})}}
                  className={'rounded-md border px-2.5 py-1 text-xs font-medium transition-colors '+(fast?'border-amber-600 bg-amber-50 text-amber-800':'border-stone-200 bg-white text-stone-600 hover:border-stone-400')}>
                  Under 30 min
                </button>
              </div>
            </div>

            {rests.length?(
              <div className="grid gap-3 grid-cols-1 sm:grid-cols-2 xl:grid-cols-3">
                {rests.map(r=>{
                  const active=rid===r.restaurant_id
                  return (
                    <button key={r.restaurant_id} onClick={()=>open(r.restaurant_id)}
                      className={'text-left rounded-xl bg-white border p-4 transition-colors '+(active?'border-[#E5532D] bg-orange-50/40':'border-stone-200 hover:border-stone-400')}>
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-bold text-sm text-stone-900 truncate">{r.name}</div>
                          <div className="text-xs text-stone-500 mt-0.5">{r.cuisine}</div>
                        </div>
                        <span className="shrink-0 rounded bg-emerald-50 border border-emerald-200 text-emerald-800 px-1.5 py-0.5 text-xs font-bold">
                          {r.rating} ★
                        </span>
                      </div>
                      <div className="mt-3 pt-2.5 border-t border-stone-100 flex items-center justify-between text-xs text-stone-500">
                        <span>{r.eta_minutes} min · {r.distance_km} km</span>
                        <span>{r.area}</span>
                      </div>
                    </button>
                  )
                })}
              </div>
            ):(
              <div className="rounded-xl bg-white border border-dashed border-stone-300 p-8 text-center text-sm text-stone-500">
                No restaurants match these filters. Try clearing one.
              </div>
            )}
          </section>

          {/* Menu */}
          {rid&&(
            <section className="space-y-3">
              <div className="flex items-baseline justify-between gap-2">
                <div>
                  <h2 className="text-lg font-bold text-stone-900">{selRest?.name||'Menu'}</h2>
                  <p className="text-xs text-stone-500">Showing {menu.length} dishes safe for your profile</p>
                </div>
              </div>
              <div className="rounded-xl bg-white border border-stone-200 divide-y divide-stone-100">
                {menu.map(d=>{
                  const q=qty(d.dish_id)
                  return (
                    <div key={d.dish_id} draggable onDragStart={e=>e.dataTransfer.setData('dish',d.dish_id)}
                      className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <DietMark type={d.diet_type}/>
                          <span className="font-semibold text-sm text-stone-900">{d.dish_name}</span>
                          {d.jain_friendly&&<span className="rounded bg-amber-50 border border-amber-200 text-amber-800 px-1.5 py-0.5 text-[10px] font-semibold">Jain</span>}
                        </div>
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-stone-500">
                          <span>{SPICE_TEXT[d.spice_level]||'Medium'} spice</span>
                          <span>{d.prep_time_minutes} min prep</span>
                          <span>{d.rating} ★</span>
                          {d.allergens?.length>0&&<span className="text-stone-600">Contains: {d.allergens.join(', ')}</span>}
                        </div>
                      </div>
                      <div className="flex items-center justify-between sm:justify-end gap-4 shrink-0">
                        <span className="text-sm font-bold text-stone-900">₹{d.price_inr}</span>
                        {q===0?(
                          <button onClick={()=>setQ(d.dish_id,1)}
                            className="rounded-lg border border-[#E5532D] text-[#E5532D] hover:bg-[#E5532D] hover:text-white font-semibold text-xs px-4 py-1.5 transition-colors">
                            Add
                          </button>
                        ):(
                          <div className="inline-flex items-center gap-3 rounded-lg bg-[#E5532D] text-white px-2.5 py-1 text-xs font-semibold">
                            <button onClick={()=>setQ(d.dish_id,q-1)} aria-label="decrease" className="w-4 text-center">−</button>
                            <span>{q}</span>
                            <button onClick={()=>setQ(d.dish_id,q+1)} aria-label="increase" className="w-4 text-center">+</button>
                          </div>
                        )}
                      </div>
                    </div>
                  )
                })}
              </div>
            </section>
          )}

          {/* Orders */}
          <section className="space-y-3">
            <h2 className="text-lg font-bold text-stone-900">Orders</h2>
            {orders.length?(
              <div className="space-y-3">
                {orders.map(o=>{
                  const idx=STAGES.findIndex(s=>s.id===o.status)
                  const cancelled=o.status==='CANCELLED'
                  return (
                    <div key={o.order_id} className="rounded-xl bg-white border border-stone-200 p-4 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <div className="text-sm font-bold text-stone-900">{o.order_id}</div>
                          <div className="text-xs text-stone-500">₹{o.total} · {o.simulated_eta_minutes} min ETA (simulated)</div>
                        </div>
                        <div className="flex items-center gap-3">
                          <span className={'rounded-md px-2 py-0.5 text-xs font-semibold '+(cancelled?'bg-red-50 text-red-700 border border-red-200':idx===4?'bg-emerald-50 text-emerald-700 border border-emerald-200':'bg-orange-50 text-[#C94320] border border-orange-200')}>
                            {cancelled?'Cancelled':STAGES[idx]?.label||o.status}
                          </span>
                          {!cancelled&&idx<2&&(
                            <button onClick={()=>tool('cancel_order',{order_id:o.order_id}).then(()=>{refresh();flash('Order cancelled.','ok')}).catch(e=>flash(e.message))}
                              className="text-xs font-medium text-stone-500 hover:text-red-600 underline">
                              Cancel
                            </button>
                          )}
                        </div>
                      </div>
                      {!cancelled&&(
                        <div className="grid grid-cols-5 gap-1.5">
                          {STAGES.map((st,k)=>(
                            <div key={st.id} className="space-y-1">
                              <div className={'h-1.5 rounded-full transition-colors '+(k<=idx?'bg-[#E5532D]':'bg-stone-200')}/>
                              <div className={'text-[10px] text-center truncate '+(k<=idx?'text-stone-800 font-semibold':'text-stone-400')}>{st.label}</div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            ):(
              <div className="rounded-xl bg-white border border-dashed border-stone-300 p-6 text-center text-sm text-stone-500">
                No orders yet.
              </div>
            )}
          </section>
        </div>

        {/* Sticky cart */}
        <aside className="lg:sticky lg:top-20 self-start space-y-3">
          <div onDragOver={e=>{e.preventDefault();setOver(true)}} onDragLeave={()=>setOver(false)} onDrop={drop}
            className={'rounded-2xl bg-white border p-5 space-y-4 transition-colors '+(over?'border-[#E5532D] bg-orange-50/40':'border-stone-200')}>
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-stone-900">Your Cart</h3>
              {cart.items?.length>0&&<span className="text-xs font-medium text-stone-500">{cart.items.reduce((a:number,i:any)=>a+i.qty,0)} items</span>}
            </div>

            {cart.items?.length>0?(
              <>
                <div className="divide-y divide-stone-100">
                  {cart.items.map((i:any)=>(
                    <div key={i.dish_id} className="py-2.5 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-sm font-medium text-stone-800 truncate">{i.name}</div>
                        <div className="text-xs text-stone-400">₹{i.price} each</div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <div className="inline-flex items-center gap-2 rounded-md border border-stone-200 bg-stone-50 px-2 py-0.5 text-xs font-semibold">
                          <button onClick={()=>setQ(i.dish_id,i.qty-1)} aria-label="less" className="text-stone-700 hover:text-[#E5532D]">−</button>
                          <span>{i.qty}</span>
                          <button onClick={()=>setQ(i.dish_id,i.qty+1)} aria-label="more" className="text-stone-700 hover:text-[#E5532D]">+</button>
                        </div>
                        <span className="text-sm font-semibold text-stone-900 w-12 text-right">₹{i.price*i.qty}</span>
                      </div>
                    </div>
                  ))}
                </div>

                <div className="space-y-1">
                  <div className="flex justify-between text-xs">
                    <span className="text-stone-500">Budget</span>
                    <span className={overBudget?'text-red-600 font-semibold':'text-stone-700 font-medium'}>₹{cart.total} / ₹{me.budget}</span>
                  </div>
                  <div className="h-1.5 rounded-full bg-stone-100 overflow-hidden">
                    <div className={'h-full rounded-full transition-colors '+(overBudget?'bg-red-500':budgetPct>80?'bg-amber-500':'bg-emerald-600')} style={{width:budgetPct+'%'}}/>
                  </div>
                </div>

                <div className="rounded-lg bg-stone-50 border border-stone-100 p-3 space-y-1.5 text-xs">
                  <div className="flex justify-between text-stone-600"><span>Item total</span><span>₹{cart.subtotal}</span></div>
                  <div className="flex justify-between text-stone-600"><span>Taxes (5%)</span><span>₹{cart.tax}</span></div>
                  <div className="flex justify-between text-stone-600"><span>Delivery ({cart.distance_km} km)</span><span>₹{cart.delivery_fee}</span></div>
                  <div className="border-t border-stone-200 pt-2 mt-1 flex justify-between text-sm font-bold text-stone-900">
                    <span>Total</span><span>₹{cart.total}</span>
                  </div>
                  <div className="text-xs text-stone-500 pt-0.5">Estimated delivery: {cart.simulated_eta_minutes} min</div>
                </div>

                {!pv?(
                  <button onClick={preview}
                    className="w-full rounded-xl bg-[#E5532D] hover:bg-[#CC4521] text-white font-semibold text-sm py-3 transition-colors">
                    Review Order · ₹{cart.total}
                  </button>
                ):(
                  <div className="space-y-2.5">
                    <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-stone-700 space-y-1">
                      <div className="font-semibold text-stone-900">Confirm delivery details</div>
                      <div>{pv.delivery_address}</div>
                      <div>Total <b>₹{pv.total}</b> · ~{pv.simulated_eta_minutes} min (simulated)</div>
                      {pv.needs_high_value_confirmation&&(
                        <div className="text-amber-900 font-semibold">High-value order (over ₹2,000)</div>
                      )}
                    </div>
                    <Hold label={`Place Order · ₹${pv.total}`} onDone={place}/>
                  </div>
                )}
              </>
            ):(
              <div className="py-8 text-center space-y-1">
                <div className="text-sm font-semibold text-stone-700">Your cart is empty</div>
                <p className="text-xs text-stone-500">Add dishes from a menu or ask Genie.</p>
              </div>
            )}
          </div>

          {toast&&(
            <div role="alert" className={'rounded-xl px-4 py-2.5 text-sm font-medium border '+(toast.kind==='ok'?'bg-emerald-50 border-emerald-200 text-emerald-800':'bg-red-50 border-red-200 text-red-700')}>
              {toast.text}
            </div>
          )}
        </aside>
      </main>

      {editOpen&&<ProfileModal me={me} onClose={()=>setEditOpen(false)} onSave={p=>{onProfile(p);setEditOpen(false);loadRestaurants();call('suggestions',null,'GET').then(setSug).catch(()=>{});flash('Profile updated.','ok')}}/>}
    </div>
  )
}

function ProfileModal({me,onClose,onSave}:any){
  const [f,setF]=useState({diet:me.diet,city:me.city,budget:me.budget,address:me.address||''})
  const [chips,setChips]=useState<string[]>(me.allergens||[])
  const [err,setErr]=useState('')
  const toggle=(a:string)=>setChips(cs=>cs.includes(a)?cs.filter(x=>x!==a):[...cs,a])
  const save=async()=>{
    try{
      const p=await call('profile',{...f,budget:+f.budget,allergens:chips},'PUT')
      onSave(p)
    }catch(e:any){setErr(e.message)}
  }
  const input='w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm outline-none focus:border-[#E5532D]'
  return (
    <div className="fixed inset-0 z-50 bg-black/40 grid place-items-center p-4">
      <div className="w-full max-w-md rounded-2xl bg-white border border-stone-200 p-6 shadow-xl space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-base font-bold text-stone-900">Edit profile</h3>
          <button onClick={onClose} className="text-stone-400 hover:text-stone-700 text-xl leading-none">×</button>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="text-xs font-semibold text-stone-700 block mb-1">Diet</label>
            <select className={input} value={f.diet} onChange={e=>setF({...f,diet:e.target.value})}>
              {['veg','jain','eggetarian','nonveg'].map(d=><option key={d}>{d}</option>)}
            </select>
          </div>
          <div>
            <label className="text-xs font-semibold text-stone-700 block mb-1">City</label>
            <select className={input} value={f.city} onChange={e=>setF({...f,city:e.target.value})}>
              {CITIES.map(c=><option key={c}>{c}</option>)}
            </select>
          </div>
        </div>
        <div>
          <label className="text-xs font-semibold text-stone-700 block mb-1">Budget per order (₹)</label>
          <input className={input} type="number" min={1} value={f.budget} onChange={e=>setF({...f,budget:+e.target.value})}/>
        </div>
        <div>
          <label className="text-xs font-semibold text-stone-700 block mb-1">Allergens to block</label>
          <div className="flex flex-wrap gap-1.5">
            {KNOWN_ALLERGENS.map(a=>(
              <button key={a} type="button" onClick={()=>toggle(a)}
                className={'rounded-md border px-2.5 py-1 text-xs font-medium transition-colors '+(chips.includes(a)?'border-red-400 bg-red-50 text-red-700':'border-stone-200 bg-stone-50 text-stone-600')}>
                {a.replace('_',' ')}
              </button>
            ))}
          </div>
        </div>
        <div>
          <label className="text-xs font-semibold text-stone-700 block mb-1">Delivery address</label>
          <input className={input} value={f.address} onChange={e=>setF({...f,address:e.target.value})}/>
        </div>
        {err&&<p className="text-xs text-red-600">{err}</p>}
        <div className="flex gap-2 pt-1">
          <button onClick={onClose} className="flex-1 rounded-lg border border-stone-300 py-2 text-sm font-semibold text-stone-700 hover:bg-stone-50">Cancel</button>
          <button onClick={save} className="flex-1 rounded-lg bg-[#E5532D] hover:bg-[#CC4521] py-2 text-sm font-semibold text-white">Save</button>
        </div>
      </div>
    </div>
  )
}

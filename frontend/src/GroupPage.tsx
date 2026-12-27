import {useEffect,useState} from 'react'
import {call,tok} from './api'
import Hold from './Hold'

const DIET_COLOR:any={veg:'#15803D',eggetarian:'#B45309',nonveg:'#B91C1C'}
function DietMark({type}:{type:string}){
  const c=DIET_COLOR[type]||'#15803D'
  return <span title={type} className="inline-flex items-center justify-center w-3.5 h-3.5 rounded-[3px] border shrink-0" style={{borderColor:c}}>
    <span className="w-1.5 h-1.5 rounded-full" style={{background:c}}/>
  </span>
}

export default function GroupPage({code}:{code:string}){
  const [grp,setGrp]=useState<any>(null)
  const [menu,setMenu]=useState<any>(null)
  const [me,setMe]=useState<any>(null)
  const [name,setName]=useState(localStorage.getItem('gname')||'')
  const [copied,setCopied]=useState(false)
  const [msg,setMsg]=useState<{kind:'err'|'ok',text:string}|null>(null)
  const [err,setErr]=useState('')

  const flash=(text:string,kind:'err'|'ok'='err')=>{setMsg({kind,text});setTimeout(()=>setMsg(null),4000)}
  const load=()=>Promise.all([
    fetch(`/api/group/${code}`).then(async r=>{const j=await r.json();if(!r.ok)throw new Error(j.error);return j}),
    fetch(`/api/group/${code}/menu`).then(async r=>{const j=await r.json();if(!r.ok)throw new Error(j.error);return j}),
  ]).then(([g,m])=>{setGrp(g);setMenu(m);setErr('')}).catch(e=>setErr(e.message))

  useEffect(()=>{
    load()
    if(tok.get()) call('profile',null,'GET').then(setMe).catch(()=>setMe(null))
    const t=setInterval(load,4000)
    return()=>clearInterval(t)
  },[code])

  const myQty=(did:string)=>grp?.items?.find((i:any)=>i.dish_id===did&&i.member===name.trim())?.qty||0
  const setItem=async(did:string,qty:number)=>{
    if(!name.trim()) return flash('Enter your name first before adding items.')
    localStorage.setItem('gname',name.trim())
    const r=await fetch(`/api/group/${code}/item`,{
      method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({member:name.trim(),dish_id:did,quantity:qty})
    })
    const j=await r.json()
    if(!r.ok) return flash(j.error||'Could not update item.')
    setGrp(j); load()
  }
  const copyLink=async()=>{
    try{await navigator.clipboard.writeText(window.location.href);setCopied(true);setTimeout(()=>setCopied(false),2500)}
    catch{flash('Copy the URL from your browser address bar.','ok')}
  }
  const checkout=async()=>{
    try{
      const r=await call(`group/${code}/checkout`,{confirm_high_value:(grp?.total||0)>2000})
      flash(`Group order ${r.order_id} placed!`,'ok'); load()
    }catch(e:any){flash(e.message)}
  }

  const isHost=me&&grp&&me.email&&grp.items&&localStorage.getItem('g_host_code')===code
  // Also show host button whenever logged in (backend strictly verifies host_id)
  const canTryHost=!!me&&grp?.status==='OPEN'&&grp?.items?.length>0

  if(err) return (
    <div className="min-h-screen bg-[#F9F8F6] grid place-items-center p-6">
      <div className="max-w-sm w-full bg-white rounded-2xl border border-stone-200 p-6 text-center space-y-3">
        <h1 className="text-lg font-bold text-stone-900">Group order not found</h1>
        <p className="text-sm text-stone-500">{err}</p>
        <a href="/" className="inline-block rounded-lg bg-[#E5532D] text-white text-sm font-semibold px-4 py-2">Back to Twiggy Genie</a>
      </div>
    </div>
  )
  if(!grp||!menu) return <div className="min-h-screen bg-[#F9F8F6] grid place-items-center text-sm text-stone-500">Loading group order…</div>

  return (
    <div className="min-h-screen bg-[#F9F8F6] pb-16">
      <header className="sticky top-0 z-30 bg-white border-b border-stone-200">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-3">
          <a href="/" className="text-lg font-extrabold tracking-tight text-stone-900">
            Twiggy <span className="text-[#E5532D]">Genie</span>
          </a>
          <div className="flex items-center gap-2">
            <span className="text-xs font-semibold text-stone-600 bg-stone-100 border border-stone-200 rounded-md px-2.5 py-1">
              Group: {grp.code}
            </span>
            <button onClick={copyLink} className="rounded-lg bg-[#E5532D] hover:bg-[#CC4521] text-white text-xs font-semibold px-3 py-1.5 transition-colors">
              {copied?'Link copied':'Copy invite link'}
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-4 sm:px-6 pt-6 grid gap-6 lg:grid-cols-[1fr_340px]">
        <div className="space-y-6 min-w-0">
          <div className="rounded-xl bg-white border border-stone-200 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h1 className="text-base font-bold text-stone-900">
                Shared group order in {grp.city}
                {grp.restaurant_name?` · ${grp.restaurant_name}`:''}
              </h1>
              <p className="text-xs text-stone-500 mt-0.5">
                {grp.status==='OPEN'
                  ?(grp.restaurant_name?'Cart is locked to this restaurant so everyone orders together.':'Pick any dish below — the first item locks the restaurant for the group.')
                  :`Order placed (${grp.order_id}).`}
              </p>
            </div>
            <span className={'shrink-0 rounded-md border px-2 py-0.5 text-xs font-semibold '+(grp.status==='OPEN'?'bg-emerald-50 border-emerald-200 text-emerald-700':'bg-stone-100 border-stone-200 text-stone-700')}>
              {grp.status}
            </span>
          </div>

          {grp.status==='OPEN'&&(
            <div className="rounded-xl bg-white border border-stone-200 p-4">
              <label htmlFor="g-name" className="block text-xs font-semibold text-stone-700 mb-1.5">Your name (shown next to items you add)</label>
              <input id="g-name" value={name} onChange={e=>setName(e.target.value)} placeholder="e.g. Priya"
                className="w-full sm:max-w-xs rounded-lg border border-stone-300 px-3 py-2 text-sm outline-none focus:border-[#E5532D]"/>
            </div>
          )}

          {grp.status==='OPEN'&&menu.restaurants.map((r:any)=>(
            <section key={r.restaurant_id} className="space-y-2.5">
              <div className="flex items-baseline justify-between">
                <h2 className="text-base font-bold text-stone-900">{r.name}</h2>
                <span className="text-xs text-stone-500">{r.cuisine} · {r.rating} ★</span>
              </div>
              <div className="rounded-xl bg-white border border-stone-200 divide-y divide-stone-100">
                {r.dishes.map((d:any)=>{
                  const q=myQty(d.dish_id)
                  return (
                    <div key={d.dish_id} className="p-3.5 flex items-center justify-between gap-3">
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex items-center gap-2">
                          <DietMark type={d.diet_type}/>
                          <span className="text-sm font-semibold text-stone-900 truncate">{d.dish_name}</span>
                        </div>
                        <div className="text-xs text-stone-500">
                          {d.prep_time_minutes} min prep{d.allergens?.length?` · Contains: ${d.allergens.join(', ')}`:''}
                        </div>
                      </div>
                      <div className="flex items-center gap-3 shrink-0">
                        <span className="text-sm font-bold text-stone-900">₹{d.price_inr}</span>
                        {q===0?(
                          <button onClick={()=>setItem(d.dish_id,1)}
                            className="rounded-lg border border-[#E5532D] text-[#E5532D] hover:bg-[#E5532D] hover:text-white text-xs font-semibold px-3 py-1 transition-colors">
                            Add
                          </button>
                        ):(
                          <div className="inline-flex items-center gap-2.5 rounded-lg bg-[#E5532D] text-white px-2 py-1 text-xs font-semibold">
                            <button onClick={()=>setItem(d.dish_id,q-1)} aria-label="decrease">−</button>
                            <span>{q}</span>
                            <button onClick={()=>setItem(d.dish_id,q+1)} aria-label="increase">+</button>
                          </div>
                        )}
                      </div>
                    </div>
                  )
                })}
              </div>
            </section>
          ))}
        </div>

        <aside className="lg:sticky lg:top-20 self-start space-y-3">
          <div className="rounded-2xl bg-white border border-stone-200 p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-stone-900">Shared Cart</h3>
              <span className="text-xs text-stone-500">{grp.items.reduce((a:number,i:any)=>a+i.qty,0)} items</span>
            </div>

            {grp.items.length>0?(
              <>
                <div className="divide-y divide-stone-100">
                  {grp.items.map((i:any,k:number)=>(
                    <div key={k} className="py-2 flex items-center justify-between gap-2 text-sm">
                      <div className="min-w-0">
                        <div className="font-medium text-stone-800 truncate">{i.name} ×{i.qty}</div>
                        <div className="text-xs text-stone-500">Added by {i.member}</div>
                      </div>
                      <span className="font-semibold text-stone-900 shrink-0">₹{i.line_total}</span>
                    </div>
                  ))}
                </div>

                <div className="rounded-lg bg-stone-50 border border-stone-100 p-3 space-y-1 text-xs">
                  <div className="font-semibold text-stone-700 mb-1">Split by person (pre-tax)</div>
                  {Object.entries(grp.by_member).map(([m,v]:any)=>(
                    <div key={m} className="flex justify-between text-stone-600"><span>{m}</span><span>₹{v}</span></div>
                  ))}
                </div>

                <div className="rounded-lg bg-stone-50 border border-stone-100 p-3 space-y-1 text-xs">
                  <div className="flex justify-between text-stone-600"><span>Subtotal</span><span>₹{grp.subtotal}</span></div>
                  <div className="flex justify-between text-stone-600"><span>Taxes (5%)</span><span>₹{grp.tax}</span></div>
                  <div className="flex justify-between text-stone-600"><span>Delivery ({grp.distance_km} km)</span><span>₹{grp.delivery_fee}</span></div>
                  <div className="border-t border-stone-200 pt-1.5 mt-1 flex justify-between text-sm font-bold text-stone-900">
                    <span>Total</span><span>₹{grp.total}</span>
                  </div>
                </div>

                {canTryHost&&(
                  <div className="space-y-2">
                    {grp.total>2000&&<p className="text-xs font-semibold text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5">High-value group order (over ₹2,000)</p>}
                    <Hold label={`Place Group Order · ₹${grp.total}`} onDone={checkout}/>
                    {!isHost&&<p className="text-[11px] text-stone-400 text-center">Only the group host can place the final order.</p>}
                  </div>
                )}
              </>
            ):(
              <p className="text-sm text-stone-500 py-6 text-center">No items added yet. Share the link and start adding dishes.</p>
            )}
          </div>
          {msg&&(
            <div role="alert" className={'rounded-xl px-4 py-2.5 text-sm font-medium border '+(msg.kind==='ok'?'bg-emerald-50 border-emerald-200 text-emerald-800':'bg-red-50 border-red-200 text-red-700')}>
              {msg.text}
            </div>
          )}
        </aside>
      </main>
    </div>
  )
}

import {useMemo,useState} from 'react'
import {call,tok} from './api'

const CITIES=['Bengaluru','Mumbai','Delhi','Hyderabad','Chennai','Pune']
const DIETS=[
  {id:'veg',label:'Veg'},
  {id:'jain',label:'Jain'},
  {id:'eggetarian',label:'Eggetarian'},
  {id:'nonveg',label:'Non-Veg'},
]
const KNOWN_ALLERGENS=['peanut','dairy','gluten','soy','tree_nut','egg','shellfish']
const COMMON=['password','password1','password123','12345678','qwerty123','admin123','letmein123']

function checkPassword(pw:string){
  const rules=[
    {label:'At least 8 characters',ok:pw.length>=8},
    {label:'Uppercase letter (A–Z)',ok:/[A-Z]/.test(pw)},
    {label:'Lowercase letter (a–z)',ok:/[a-z]/.test(pw)},
    {label:'Number (0–9)',ok:/[0-9]/.test(pw)},
    {label:'Symbol (!@#$...)',ok:/[^A-Za-z0-9]/.test(pw)},
  ]
  const isCommon=COMMON.includes(pw.toLowerCase())
  const met=rules.filter(r=>r.ok).length
  let score=0
  if(pw.length>0){
    if(isCommon||pw.length<8) score=1
    else if(met<=2) score=1
    else if(met===3) score=2
    else if(met===4) score=3
    else score=4
  }
  const meta=[
    {label:'',color:'bg-stone-200',text:'text-stone-400'},
    {label:isCommon?'Weak (too common)':'Weak',color:'bg-red-500',text:'text-red-600'},
    {label:'Fair',color:'bg-amber-400',text:'text-amber-600'},
    {label:'Good',color:'bg-lime-500',text:'text-lime-700'},
    {label:'Strong',color:'bg-emerald-500',text:'text-emerald-700'},
  ][score]
  return {rules,score,isCommon,...meta}
}

export default function Auth({onIn}:{onIn:()=>void}){
  const [mode,setMode]=useState<'login'|'register'>('login')
  const [f,setF]=useState({email:'',password:'',confirm:'',diet:'veg',allergens:'',city:'Bengaluru',budget:500,address:''})
  const [chips,setChips]=useState<string[]>([])
  const [showPw,setShowPw]=useState(false)
  const [busy,setBusy]=useState(false)
  const [err,setErr]=useState('')
  const pw=useMemo(()=>checkPassword(f.password),[f.password])
  const set=(k:string)=>(e:any)=>{setErr('');setF({...f,[k]:e.target.value})}
  const toggleChip=(a:string)=>setChips(cs=>cs.includes(a)?cs.filter(x=>x!==a):[...cs,a])
  const switchMode=(m:'login'|'register')=>{setMode(m);setErr('')}

  const submit=async(e:any)=>{
    e.preventDefault(); setErr('')
    if(!f.email.trim()||!f.email.includes('@')) return setErr('Enter a valid email address.')
    if(!f.password) return setErr('Enter your password.')
    if(mode==='register'){
      if(f.password.length<8) return setErr('Password must be at least 8 characters.')
      if(pw.isCommon||pw.score<2) return setErr('Choose a stronger password (mix uppercase, lowercase, numbers, or symbols).')
      if(f.password!==f.confirm) return setErr('Passwords do not match.')
      if(!(+f.budget>0)) return setErr('Budget must be greater than ₹0.')
    }
    const extra=f.allergens.split(',').map(x=>x.trim().toLowerCase()).filter(Boolean)
    const allergens=[...new Set([...chips,...extra])]
    setBusy(true)
    try{
      const body=mode==='login'
        ? {email:f.email.trim(),password:f.password}
        : {email:f.email.trim(),password:f.password,profile:{diet:f.diet,allergens,city:f.city,budget:+f.budget,address:f.address.trim()}}
      const r=await call(mode,body)
      tok.set(r.token); onIn()
    }catch(ex:any){setErr(ex.message)}finally{setBusy(false)}
  }

  const input='w-full rounded-lg border border-stone-300 bg-white px-3.5 py-2.5 text-sm text-stone-900 placeholder:text-stone-400 outline-none transition-colors focus:border-[#E5532D]'
  const label='block text-xs font-semibold text-stone-700 mb-1.5'

  return (
    <div className="min-h-screen flex flex-col bg-[#F9F8F6]">
      <header className="border-b border-stone-200 bg-white">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between">
          <div className="text-lg font-extrabold tracking-tight text-stone-900">
            Twiggy <span className="text-[#E5532D]">Genie</span>
          </div>
          <span className="hidden sm:inline text-xs text-stone-500">Bengaluru · Mumbai · Delhi · Hyderabad · Chennai · Pune</span>
        </div>
      </header>

      <main className="flex-1 grid place-items-center p-4 sm:p-8">
        <div className="w-full max-w-5xl grid md:grid-cols-2 gap-8 md:gap-12 items-center">
          {/* Clean left copy */}
          <div className="hidden md:block space-y-5">
            <p className="text-xs font-semibold uppercase tracking-wider text-[#E5532D]">AI Food Delivery Assistant</p>
            <h1 className="text-4xl font-extrabold leading-tight tracking-tight text-stone-900">
              Order food that fits your diet, allergies, and budget.
            </h1>
            <p className="text-sm text-stone-600 leading-relaxed max-w-md">
              Browse 120 open kitchens across 6 cities or chat naturally with Genie. Every dish, allergen, and total is verified on the server before you place an order.
            </p>
            <ul className="space-y-2.5 text-sm text-stone-700 pt-1">
              <li className="flex items-start gap-2.5">
                <span className="mt-1.5 w-1.5 h-1.5 rounded-full bg-[#E5532D] shrink-0"/>
                <span>Strict diet and allergen blocking enforced in code.</span>
              </li>
              <li className="flex items-start gap-2.5">
                <span className="mt-1.5 w-1.5 h-1.5 rounded-full bg-[#E5532D] shrink-0"/>
                <span>Distance-based delivery ETAs and real-time order tracking.</span>
              </li>
              <li className="flex items-start gap-2.5">
                <span className="mt-1.5 w-1.5 h-1.5 rounded-full bg-[#E5532D] shrink-0"/>
                <span>Explicit preview and confirmation required before every order.</span>
              </li>
            </ul>
          </div>

          {/* Simple clean auth card */}
          <div className="w-full max-w-md mx-auto bg-white rounded-2xl border border-stone-200 shadow-sm p-6 sm:p-7 space-y-5">
            <div className="space-y-1">
              <h2 className="text-xl font-bold text-stone-900">
                {mode==='login'?'Log in to your account':'Create an account'}
              </h2>
              <p className="text-sm text-stone-500">
                {mode==='login'?'Access saved preferences, cart, and order history.':'Set your dietary preferences once — we filter every menu automatically.'}
              </p>
            </div>

            <div className="grid grid-cols-2 rounded-lg bg-stone-100 p-1">
              <button type="button" onClick={()=>switchMode('login')}
                className={'rounded-md py-2 text-sm font-semibold transition-colors '+(mode==='login'?'bg-white text-stone-900 shadow-sm':'text-stone-500 hover:text-stone-800')}>
                Log In
              </button>
              <button type="button" onClick={()=>switchMode('register')}
                className={'rounded-md py-2 text-sm font-semibold transition-colors '+(mode==='register'?'bg-white text-stone-900 shadow-sm':'text-stone-500 hover:text-stone-800')}>
                Sign Up
              </button>
            </div>

            <form onSubmit={submit} className="space-y-4">
              <div>
                <label className={label} htmlFor="auth-email">Email</label>
                <input id="auth-email" className={input} type="email" autoComplete="email" placeholder="you@example.com" value={f.email} onChange={set('email')}/>
              </div>

              <div>
                <label className={label} htmlFor="auth-pw">Password</label>
                <div className="relative">
                  <input id="auth-pw" className={input+' pr-16'} type={showPw?'text':'password'}
                    autoComplete={mode==='login'?'current-password':'new-password'}
                    placeholder={mode==='login'?'Enter your password':'Minimum 8 characters'}
                    value={f.password} onChange={set('password')}/>
                  <button type="button" onClick={()=>setShowPw(s=>!s)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-xs font-semibold text-stone-500 hover:text-stone-900 transition-colors">
                    {showPw?'Hide':'Show'}
                  </button>
                </div>

                {mode==='register'&&f.password.length>0&&(
                  <div className="mt-2.5 space-y-2 rounded-lg border border-stone-200 bg-stone-50 p-3">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-stone-600">Password strength</span>
                      <span className={'font-semibold '+pw.text}>{pw.label}</span>
                    </div>
                    <div className="grid grid-cols-4 gap-1.5">
                      {[1,2,3,4].map(n=><div key={n} className={'h-1.5 rounded-full transition-colors '+(pw.score>=n?pw.color:'bg-stone-200')}/>)}
                    </div>
                    <ul className="grid grid-cols-1 sm:grid-cols-2 gap-1 text-xs pt-0.5">
                      {pw.rules.map(r=>(
                        <li key={r.label} className={r.ok?'text-emerald-700':'text-stone-500'}>
                          {r.ok?'✓':'·'} {r.label}
                        </li>
                      ))}
                    </ul>
                    {pw.isCommon&&<p className="text-xs text-red-600">This password is too common.</p>}
                  </div>
                )}
              </div>

              {mode==='register'&&(
                <>
                  <div>
                    <label className={label} htmlFor="auth-cpw">Confirm password</label>
                    <input id="auth-cpw" className={input} type={showPw?'text':'password'} autoComplete="new-password"
                      placeholder="Re-enter your password" value={f.confirm} onChange={set('confirm')}/>
                    {f.confirm.length>0&&(
                      <p className={'text-xs mt-1 '+(f.password===f.confirm?'text-emerald-700':'text-red-600')}>
                        {f.password===f.confirm?'Passwords match':'Passwords do not match'}
                      </p>
                    )}
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className={label} htmlFor="auth-diet">Diet</label>
                      <select id="auth-diet" className={input} value={f.diet} onChange={set('diet')}>
                        {DIETS.map(d=><option key={d.id} value={d.id}>{d.label}</option>)}
                      </select>
                    </div>
                    <div>
                      <label className={label} htmlFor="auth-city">City</label>
                      <select id="auth-city" className={input} value={f.city} onChange={set('city')}>
                        {CITIES.map(c=><option key={c} value={c}>{c}</option>)}
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className={label} htmlFor="auth-budget">Budget per order (₹)</label>
                    <input id="auth-budget" className={input} type="number" min={1} value={f.budget} onChange={set('budget')}/>
                  </div>

                  <div>
                    <span className={label}>Allergens to avoid</span>
                    <div className="flex flex-wrap gap-1.5 mb-2">
                      {KNOWN_ALLERGENS.map(a=>(
                        <button type="button" key={a} onClick={()=>toggleChip(a)}
                          className={'rounded-md border px-2.5 py-1 text-xs font-medium transition-colors '+(chips.includes(a)?'border-red-400 bg-red-50 text-red-700':'border-stone-200 bg-stone-50 text-stone-600 hover:border-stone-300')}>
                          {a.replace('_',' ')}
                        </button>
                      ))}
                    </div>
                    <input className={input} placeholder="Other allergens (comma separated)" value={f.allergens} onChange={set('allergens')}/>
                  </div>

                  <div>
                    <label className={label} htmlFor="auth-addr">Delivery address</label>
                    <input id="auth-addr" className={input} placeholder="Flat 4B, Indiranagar, Bengaluru" value={f.address} onChange={set('address')}/>
                  </div>
                </>
              )}

              {err&&<div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{err}</div>}

              <button type="submit" disabled={busy}
                className="w-full rounded-lg bg-[#E5532D] hover:bg-[#CC4521] py-2.5 text-sm font-semibold text-white transition-colors disabled:opacity-60">
                {busy?'Please wait…':mode==='login'?'Log In':'Create Account'}
              </button>
            </form>

            <p className="text-center text-xs text-stone-500">
              {mode==='login'
                ? <>New here? <button type="button" onClick={()=>switchMode('register')} className="font-semibold text-[#E5532D] hover:underline">Sign up</button></>
                : <>Already registered? <button type="button" onClick={()=>switchMode('login')} className="font-semibold text-[#E5532D] hover:underline">Log in</button></>}
            </p>
          </div>
        </div>
      </main>
    </div>
  )
}

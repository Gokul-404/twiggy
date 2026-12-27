import {useRef,useState} from 'react'

// Press and hold to confirm: deliberate human action before place_order.
export default function Hold({label,onDone}:{label:string,onDone:()=>void}){
  const [p,setP]=useState(0)
  const raf=useRef(0),t0=useRef(0)
  const stop=()=>{cancelAnimationFrame(raf.current);setP(0)}
  const tick=()=>{
    const v=(performance.now()-t0.current)/1200
    if(v>=1){setP(0);onDone();return}
    setP(v); raf.current=requestAnimationFrame(tick)
  }
  const start=()=>{t0.current=performance.now();raf.current=requestAnimationFrame(tick)}
  return (
    <button
      type="button"
      onPointerDown={start}
      onPointerUp={stop}
      onPointerLeave={stop}
      onKeyDown={e=>{if((e.key===' '||e.key==='Enter')&&!e.repeat)start()}}
      onKeyUp={stop}
      className="relative w-full overflow-hidden rounded-xl bg-orange-50 border border-[#E5532D] py-3 text-sm font-semibold select-none"
    >
      <span
        className="absolute inset-y-0 left-0 bg-[#E5532D]"
        style={{width:p*100+'%'}}
      />
      <span className={'relative '+(p>.48?'text-white':'text-[#C94320]')}>
        {p>0?'Keep holding to confirm…':'Hold to '+label}
      </span>
    </button>
  )
}

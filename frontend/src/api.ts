export const tok={get:()=>localStorage.getItem('t')||'',set:(t:string)=>localStorage.setItem('t',t)}
const H=()=>({'Content-Type':'application/json',Authorization:'Bearer '+tok.get()})
export async function call(path:string,body?:any,method='POST'){
  const r=await fetch('/api/'+path,{method,headers:H(),body:method==='GET'?undefined:JSON.stringify(body??{})})
  const j=await r.json(); if(!r.ok) throw new Error(j.error||'Something went wrong'); return j}
export const tool=(n:string,b:any={})=>call('tool/'+n,b)
export async function chat(message:string,on:(e:any)=>void){
  const r=await fetch('/api/chat',{method:'POST',headers:H(),body:JSON.stringify({message})})
  const rd=r.body.getReader(),dc=new TextDecoder();let buf=''
  for(;;){const{value,done}=await rd.read();if(done)break;buf+=dc.decode(value)
    const parts=buf.split('\n\n');buf=parts.pop();parts.forEach(p=>on(JSON.parse(p.slice(6))))}}

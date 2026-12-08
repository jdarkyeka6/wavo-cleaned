import {useEffect,useState,useRef} from "react";
import {supabase} from "./supabaseClient";

const year=2026;
const metrics=[
["messages","sender_id","DMs sent","💬"],
["messages","receiver_id","DMs received","📬"],
["group_messages","sender_id","Space messages sent","🌊"],
["waves","author_id","Waves published","⚡"],
["posts","author_id","Posts published","✨"],
["plans","created_by","Plans created","📅"]
];
export default function WavoWrapped({userId}){
 const [open,setOpen]=useState(false),[stats,setStats]=useState(null),[page,setPage]=useState(0);
 const touch=useRef(null);
 useEffect(()=>{if(!open||!userId)return;let alive=true;
 Promise.all(metrics.map(async ([table,col])=>{try{const {count,error}=await supabase.from(table).select("id",{count:"exact",head:true}).eq(col,userId).gte("created_at",year+"-01-01T00:00:00Z").lt("created_at",(year+1)+"-01-01T00:00:00Z");return error||count===null?null:count;}catch{return null;}})).then(values=>{if(alive)setStats(values);});return()=>{alive=false;};
 },[open,userId]);
 function close(){setOpen(false);setStats(null);setPage(0);}
 if(!userId)return null;
 const last=metrics.length+1;
 return <section><button type="button" onClick={()=>setOpen(true)} style={{width:"100%",padding:20,border:0,borderRadius:20,background:"linear-gradient(125deg,#3421aa,#006c83)",color:"white",textAlign:"left",cursor:"pointer"}}><strong style={{fontSize:23}}>🌊 WavoX Wrapped 2026</strong><div>Your year, one wave at a time. Tap to explore.</div></button>
 {open&&<div role="dialog" aria-modal="true" aria-label="WavoX Wrapped" onKeyDown={e=>{if(e.key==="Escape")close();if(e.key==="ArrowRight")setPage(p=>Math.min(last,p+1));if(e.key==="ArrowLeft")setPage(p=>Math.max(0,p-1));}} style={{position:"fixed",inset:0,zIndex:10000,background:"rgba(8,12,30,.96)",color:"white",display:"grid",placeItems:"center",padding:"max(20px, env(safe-area-inset-top)) 20px max(20px, env(safe-area-inset-bottom))",overflow:"auto"}}><div style={{width:"100%",maxWidth:480}}>
 <div style={{display:"flex",gap:4,marginBottom:16}}>{Array.from({length:last+1},(_,i)=><span key={i} style={{flex:1,height:4,borderRadius:4,background:i<=page?"#fff":"#ffffff44"}}/>)}</div>
 <button autoFocus type="button" onClick={close} style={{float:"right",background:"transparent",border:0,color:"white",fontSize:20}}>✕ Close</button>
 <div onTouchStart={e=>{touch.current=e.touches[0].clientX;}} onTouchEnd={e=>{if(touch.current===null)return;const delta=e.changedTouches[0].clientX-touch.current;touch.current=null;if(Math.abs(delta)>45)setPage(p=>Math.max(0,Math.min(last,p+(delta<0?1:-1))));}} style={{clear:"both",borderRadius:30,padding:30,minHeight:360,display:"flex",flexDirection:"column",justifyContent:"center",background:["#3522a5","#006474","#85325d","#244c9a"][page%4]}}>
 <small>WAVOX WRAPPED · {year}</small>
 {page===0?<><h1 style={{fontSize:48}}>Your year in waves.</h1><p>A look at your recorded activity this year.</p></>:page===last?<><h1 style={{fontSize:38}}>That's a wrap!</h1><p>Thanks for being part of WavoX.</p></>:<><div style={{fontSize:54}}>{metrics[page-1][3]}</div><strong style={{fontSize:48}}>{!stats?"…":stats[page-1]===null?"Unavailable":stats[page-1].toLocaleString()}</strong><h2>{metrics[page-1][2]}</h2></>}
 <small>Year to date · UTC · visible retained records only</small></div>
 <div style={{display:"flex",justifyContent:"space-between",marginTop:16}}><button disabled={page===0} onClick={()=>setPage(p=>p-1)}>Back</button><span>{page+1} / {last+1}</span><button onClick={()=>page===last?close():setPage(p=>p+1)}>{page===last?"Finish":"Next"}</button></div>
 </div></div>}</section>;
}

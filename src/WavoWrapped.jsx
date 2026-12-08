import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { supabase } from "./supabaseClient";

const WRAPPED_YEAR = 2026;
async function wrappedRows(table, fields, userId, start, end, signal) {
  const rows = [];
  const size = 500;
  for (let offset = 0; ; ) {
    const {data, error} = await supabase.from(table).select(fields)
      .eq("sender_id", userId).gte("created_at", start).lt("created_at", end)
      .order("created_at", {ascending:true}).order("id", {ascending:true})
      .range(offset, offset + size - 1).abortSignal(signal);
    if (error) throw error;
    if (!data?.length) return rows;
    rows.push(...data);
    offset += data.length;
    if (signal.aborted) throw new Error("Cancelled");
  }
}

async function loadWrapped(userId, signal) {
  const start = new Date(WRAPPED_YEAR, 0, 1).toISOString();
  const end = new Date(Math.min(Date.now(), new Date(WRAPPED_YEAR + 1, 0, 1).getTime())).toISOString();
  const [dm, groups, received, calls, posts, rankings] = await Promise.allSettled([
    wrappedRows("messages", "id,created_at,chat_id,receiver_id", userId, start, end, signal),
    wrappedRows("group_messages", "id,created_at,group_id", userId, start, end, signal),
    supabase.from("messages").select("id", {count:"exact",head:true})
      .eq("receiver_id",userId).gte("created_at",start).lt("created_at",end).abortSignal(signal)
      .then(({count,error}) => { if(error) throw error; return count; })
    ,supabase.from("call_sessions").select("id",{count:"exact",head:true}).eq("caller_id",userId).gte("created_at",start).lt("created_at",end).abortSignal(signal).then(({count,error})=>{if(error)throw error;return count;})
    ,supabase.from("posts").select("id",{count:"exact",head:true}).eq("author_id",userId).gte("created_at",start).lt("created_at",end).abortSignal(signal).then(({count,error})=>{if(error)throw error;return count;})
    ,supabase.rpc("wavox_wrapped_percentiles_2026").abortSignal(signal).then(({data,error})=>{if(error)throw error;return data;})
  ]);
  if (signal.aborted) throw new Error("Cancelled");
  const direct = dm.status === "fulfilled" ? dm.value : null;
  const spaces = groups.status === "fulfilled" ? groups.value : null;
  const rows = [...(direct || []), ...(spaces || [])];
  const days = new Map();
  const months = Array(12).fill(0);
  const hours = Array(24).fill(0);
  const people = new Map();
  for(const row of direct || []) if(row.receiver_id) people.set(row.receiver_id,(people.get(row.receiver_id)||0)+1);
  const topPerson=[...people.entries()].sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0]))[0];
  let topName=null;
  if(topPerson){try{const {data,error}=await supabase.from("profiles").select("username").eq("id",topPerson[0]).abortSignal(signal).maybeSingle();if(!error)topName=data?.username||null;}catch{ /* optional label */ }}
  const dateKey = date => [date.getFullYear(), String(date.getMonth()+1).padStart(2,"0"), String(date.getDate()).padStart(2,"0")].join("-");
  for (const row of rows) {
    const date = new Date(row.created_at);
    if (!Number.isFinite(date.getTime())) continue;
    const key = dateKey(date);
    days.set(key,(days.get(key)||0)+1);
    months[date.getMonth()]++; hours[date.getHours()]++;
  }
  const best = [...days.entries()].sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0]))[0];
  let streak=0, longest=0, prev=null;
  for(const day of [...days.keys()].sort()) {
    const n = Date.parse(day+"T00:00:00Z");
    streak = prev !== null && n-prev===86400000 ? streak+1 : 1;
    longest=Math.max(longest,streak); prev=n;
  }
  return {
    direct: direct?.length ?? null, spaces: spaces?.length ?? null,
    received: received.status==="fulfilled" ? received.value : null,
    chats: direct ? new Set(direct.map(r=>r.chat_id).filter(Boolean)).size : null,
    complete: direct !== null && spaces !== null,
    total: rows.length, active: days.size, best, longest, months, hours,
    topName, topCount:topPerson?.[1]||0, spaceCount:spaces?new Set(spaces.map(r=>r.group_id).filter(Boolean)).size:null,
    calls:calls.status==="fulfilled"?calls.value:null, posts:posts.status==="fulfilled"?posts.value:null,
    rankings:rankings.status==="fulfilled"?rankings.value:null
  };
}


export default function WavoWrapped({userId,announce=false,invitationOnly=false,previewStats=null}) {
  const preview=previewStats!==null;
  const [open,setOpen]=useState(false);
  const [attempt,setAttempt]=useState(0);
  const [stats,setStats]=useState(null);
  const [failed,setFailed]=useState(false);
  const [slide,setSlide]=useState(0);
  const [shareStatus,setShareStatus]=useState("");
  const [board,setBoard]=useState(null);
  const [boardBusy,setBoardBusy]=useState(false);
  const [boardError,setBoardError]=useState("");
  const [invitationDismissed,setInvitationDismissed]=useState(false);
  const [invitation,setInvitation]=useState(null);
  const [inviteError,setInviteError]=useState("");
  const [inviteAttempt,setInviteAttempt]=useState(0);
  const inviteRef=useRef(null);
  const showInvitation=!preview&&announce&&!open&&!invitationDismissed&&invitation?.pending===true;
  useEffect(()=>{
    if(preview||!userId||!announce)return;
    let live=true;
    const check=async()=>{try{const {data,error}=await supabase.rpc("wavox_wrapped_invitation_2026");if(error)throw error;if(live){setInvitation(data);setInviteError("");}}catch{if(live)setInviteError("Could not check your Wrapped invitation.");}};
    check();
    return ()=>{live=false;};
  },[userId,announce,inviteAttempt,preview]);
  useEffect(()=>{
    if(!showInvitation)return;
    const dialog=inviteRef.current;
    if(dialog&&!dialog.open){try{dialog.showModal();}catch{dialog.setAttribute("open","");}}
    return ()=>{if(dialog?.open)dialog.close();};
  },[showInvitation]);
  useEffect(()=>{
    if(preview||!userId||!open)return;
    let active=true;
    supabase.rpc("wavox_wrapped_leaderboard_2026").then(({data,error})=>{if(active){if(error)setBoardError("Leaderboard unavailable. Reopen Wrapped to retry.");else {setBoard(data);setBoardError("");}}}).catch(()=>{if(active)setBoardError("Leaderboard unavailable.");});
    return ()=>{active=false;};
  },[userId,open,announce,preview]);
  async function chooseLeaderboard(p_share){
    if(preview||boardBusy)return;
    setBoardBusy(true);setBoardError("");
    try{const {data,error}=await supabase.rpc("wavox_wrapped_leaderboard_consent_2026",{p_share});if(error)throw error;setBoard(data);setInvitation(prev=>({...prev,pending:false,choice:p_share}));}
    catch{setBoardError("Could not save your choice. Please try again.");}
    finally{setBoardBusy(false);}
  }
  const categoryName={messages:"Messages sent",days:"Active days",streak:"Messaging streak"};
  const choice=board?.choice??invitation?.choice;
  const canShare=board?.mine?.length>0||invitation?.pending===true;
  const consentPrompt=!preview&&(canShare||choice===true)?<div style={{padding:16,margin:"12px 0",border:"1px solid #87cbd966",borderRadius:14,background:"#19343c",color:"#fff"}}>
    <strong>{choice===true?"Your leaderboard sharing is enabled":choice===false?"Your ranking is private":"🏆 You placed in the top three!"}</strong>
    {board?.mine?.length>0&&<p style={{fontSize:13}}>{board.mine.map(x=>categoryName[x.category]+": #"+x.place).join(" · ")}</p>}
    <p style={{fontSize:13}}>Choose whether all signed-in WavoX users may see your current username and top-three placements for 2026, including historical messaging activity. You can change this choice at any time. No message contents, contacts or email addresses are shared.</p>
    <div style={{display:"flex",gap:8,flexWrap:"wrap"}}>{choice!==true&&canShare&&<button type="button" className="wx-wrap-btn" disabled={boardBusy} onClick={()=>chooseLeaderboard(true)}>Yes, share my username and rankings</button>}{choice!==false&&<button type="button" className="wx-wrap-btn secondary" disabled={boardBusy} onClick={()=>chooseLeaderboard(false)}>{choice===true?"Stop sharing":"Keep private"}</button>}</div>
    {boardError&&<p role="alert">{boardError}</p>}
  </div>:null;
  const dialogRef=useRef(null);
  const triggerRef=useRef(null);
  useEffect(()=>{
    if(!open) return;
    const dialog=dialogRef.current;
    if(dialog&&!dialog.open)dialog.showModal();
    return ()=>{if(dialog?.open)dialog.close();};
  },[open]);
  useEffect(()=>{
    if(!open)return;
    if(preview){setStats(previewStats);setFailed(false);setSlide(0);setShareStatus("");return;}
    if(!userId)return;
    const controller=new AbortController();
    setStats(null);setFailed(false);setSlide(0);setShareStatus("");
    loadWrapped(userId,controller.signal).then(v=>{if(!controller.signal.aborted)setStats(v);}).catch(()=>{if(!controller.signal.aborted)setFailed(true);});
    return ()=>controller.abort();
  },[open,userId,attempt,preview,previewStats]);
  const fmt=v=>v==null?"Unavailable":v.toLocaleString();
  const complete=stats?.complete;
  const total=complete?fmt(stats.total):"Partial data";
  const hour=stats?stats.hours.indexOf(Math.max(...stats.hours)):0;
  const time=new Date(2026,0,1,hour).toLocaleTimeString(undefined,{hour:"numeric"});
  const month=stats?stats.months.indexOf(Math.max(...stats.months)):0;
  const monthName=new Date(2026,month,1).toLocaleString(undefined,{month:"long"});
  const archetype=!complete?"The Unwritten Story":!stats.total?"The Fresh Start":stats.hours.slice(22).concat(stats.hours.slice(0,5)).reduce((a,b)=>a+b,0)>stats.total*.4?"The Night Owl":stats.longest>=14?"The Streak Keeper":stats.chats>=10?"The Connector":stats.spaces>stats.direct?"The Space Captain":"The Wave Maker";
  const ranks=stats?.rankings?.status==="ready"?stats.rankings:null;
  const rankMetrics=[["Messages sent",ranks?.messages_top_pct,ranks?.messages_place,ranks?.messages_tied],["Active days",ranks?.active_days_top_pct,ranks?.active_days_place,ranks?.active_days_tied],["Messaging streak",ranks?.streak_top_pct,ranks?.streak_place,ranks?.streak_tied]].filter(([,pct])=>Number.isInteger(pct)&&pct>=5&&pct<=100);
  const bestRank=[...rankMetrics].sort((a,b)=>(a[2]??Infinity)-(b[2]??Infinity)||a[1]-b[1])[0];
  const ordinal=n=>n+([11,12,13].includes(n%100)?"th":({1:"st",2:"nd",3:"rd"}[n%10]||"th"));
  const rankLabel=(pct,place,tied)=>Number.isInteger(place)&&place>0?(tied?"Tied ":"")+ordinal(place)+" place":Number.isInteger(pct)&&pct>=5&&pct<=100?"Top "+pct+"%":null;
  const rankText=(pct,place,tied)=>{const label=rankLabel(pct,place,tied);return label?label+" among eligible active users":null;};
  const cards=stats?[
    {k:"01 / THE INTRO",v:"2026",h:"Your year in waves.",d:"A little closer, one conversation at a time.",bg:"#102737",accent:"#7de2ed"},
    {k:"02 / THE NUMBERS",v:total,h:"Messages sent.",d:complete?(stats.total===0?"Your story is just getting started.":"All the little moments added up."):"Some of your history could not be loaded.",extra:"Direct messages: "+fmt(stats.direct)+"  ·  Spaces: "+fmt(stats.spaces),rank:rankText(ranks?.messages_top_pct,ranks?.messages_place,ranks?.messages_tied),bg:"#142b46",accent:"#9fc9ff"},
    {k:"03 / THE CONNECTIONS",v:fmt(stats.chats),h:"Different direct chats.",d:"You sent messages across your circle.",extra:fmt(stats.received)+" DMs received  ·  "+fmt(stats.spaceCount)+" Spaces you messaged",bg:"#103638",accent:"#8be4d3"},
    {k:"04 / YOUR MOST-MESSAGED",v:stats.direct===null?"Unavailable":stats.topCount?stats.topName?"@"+stats.topName:"Your top chat":"No DMs yet",h:stats.topCount?fmt(stats.topCount)+" messages sent to them.":"Your most-messaged person.",d:"Some people make a bigger splash.",bg:"#2e2941",accent:"#e5b8e6"},
    {k:"05 / THE STREAK",v:complete?fmt(stats.longest):"Unavailable",h:"Days in a row.",d:complete?fmt(stats.active)+" different days with a message sent.":"Not enough complete history.",extra:complete&&stats.active?fmt(Math.round(stats.total/stats.active))+" messages per active day on average":"",rank:rankText(ranks?.streak_top_pct,ranks?.streak_place,ranks?.streak_tied),bg:"#342b36",accent:"#ffca9b"},
    {k:"06 / PEAK HOURS",v:complete&&stats.total?time:complete?"No activity":"Unavailable",h:"Your busiest hour of the day.",d:complete&&stats.total?"You sent "+fmt(stats.hours[hour])+" messages during this hour across the year.":"No complete activity to show.",extra:complete&&stats.best?"Busiest date: "+new Date(stats.best[0]+"T12:00:00").toLocaleDateString(undefined,{month:"long",day:"numeric"})+" · "+fmt(stats.best[1])+" messages":"",bg:"#17283e",accent:"#a8bfff"},
    {k:"07 / THE TIMELINE",v:complete&&stats.total?monthName:complete?"No activity":"Unavailable",h:"Your biggest month.",d:"Your messaging rhythm, from January to December.",chart:complete,bg:"#282b46",accent:"#c4b9ff"},
    {k:"08 / BEYOND THE CHAT",v:fmt(stats.calls),h:"Direct calls you started.",d:"Some conversations needed more than a text.",extra:fmt(stats.posts)+" posts shared",bg:"#113744",accent:"#8cd9ee"},
    {k:"09 / THE RANKINGS",v:bestRank?rankLabel(bestRank[1],bestRank[2],bestRank[3]):"Not ranked yet",h:bestRank?"Your strongest ranking: "+bestRank[0].toLowerCase()+".":"Your place in the WavoX community.",d:bestRank?"See where you made the biggest waves.":"Your ranking is not available yet.",ranking:true,bg:"#19343c",accent:"#91e2db"},
    {k:"10 / YOUR WAVOX TYPE",v:archetype,h:"Your messaging personality.",d:!complete?"Your type is not available yet.":"Your own rhythm, your own way to connect.",bg:"#252c48",accent:"#b9c8ff"},
    {k:"11 / THE FINALE",v:"Look what you made.",h:"Your year in waves.",d:"Here’s to the conversations still to come.",summary:true,bg:"#102737",accent:"#7de2ed"}
  ]:[];
  const card=cards[slide];
  const close=()=>{setOpen(false);triggerRef.current?.focus();};
  const go=delta=>{setSlide(i=>Math.max(0,Math.min(cards.length-1,i+delta)));setShareStatus("");};
  const shareText=()=>["My WavoX Year in Waves 2026",archetype,complete?fmt(stats.total)+" messages sent":null,stats.chats!==null?fmt(stats.chats)+" direct chats":null,complete?fmt(stats.longest)+"-day longest streak":null,bestRank&&(bestRank[2]||bestRank[1]<100)?rankLabel(bestRank[1],bestRank[2],bestRank[3])+" for "+bestRank[0].toLowerCase()+" among eligible active WavoX users":null,"wavo.lol"].filter(Boolean).join("\n");
  async function share(){
    try{
      if(navigator.share){await navigator.share({title:"WavoX Year in Waves 2026",text:shareText()});setShareStatus("Shared");}
      else if(navigator.clipboard){await navigator.clipboard.writeText(shareText());setShareStatus("Copied recap");}
      else setShareStatus("Sharing is unavailable on this device.");
    }catch(e){if(e?.name!=="AbortError")setShareStatus("Could not share. Please try again.");}
  }
  function saveCard(){
    try {
      const canvas=document.createElement("canvas");canvas.width=1080;canvas.height=1350;
      const ctx=canvas.getContext("2d");if(!ctx)throw Error("Canvas unavailable");
      const gradient=ctx.createLinearGradient(0,0,1080,1350);gradient.addColorStop(0,"#102737");gradient.addColorStop(1,"#183d50");ctx.fillStyle=gradient;ctx.fillRect(0,0,1080,1350);
      ctx.save();ctx.strokeStyle="#7de2ed";ctx.globalAlpha=.16;ctx.lineWidth=3;for(let i=0;i<7;i++){ctx.beginPath();ctx.moveTo(-100,980+i*47);ctx.bezierCurveTo(320,580+i*47,670,1400+i*47,1200,680+i*47);ctx.stroke();}ctx.restore();
      ctx.fillStyle="#7de2ed";ctx.font="bold 46px sans-serif";ctx.fillText("WAVOX  /  YEAR IN WAVES",76,110);ctx.font="bold 230px sans-serif";ctx.fillText("2026",65,345);
      ctx.fillStyle="#fff";ctx.font="bold 53px sans-serif";ctx.fillText(archetype,76,440,928);
      const vals=[[complete?fmt(stats.total):"Unavailable","MESSAGES SENT"],[fmt(stats.chats),"DIRECT CHATS"],[complete?fmt(stats.longest):"Unavailable","DAY STREAK"]];
      vals.forEach(([value,label],i)=>{let y=570+i*205;ctx.fillStyle="#7de2ed";ctx.font="bold 82px sans-serif";ctx.fillText(value,76,y,928);ctx.fillStyle="#fff";ctx.font="bold 29px sans-serif";ctx.fillText(label,80,y+49);});
      if(bestRank&&(bestRank[2]||bestRank[1]<100)){ctx.fillStyle="#7de2ed";ctx.font="bold 37px sans-serif";ctx.fillText(rankLabel(bestRank[1],bestRank[2],bestRank[3]).toUpperCase()+"  •  "+bestRank[0].toUpperCase(),76,1190,928);}
      ctx.fillStyle="#ddd";ctx.font="30px sans-serif";ctx.fillText("wavo.lol  /  2026",76,1310);
      canvas.toBlob(blob=>{if(!blob){setShareStatus("Could not create image.");return;}const url=URL.createObjectURL(blob);const a=document.createElement("a");a.href=url;a.download="WavoX-Year-in-Waves-2026.png";document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);setShareStatus("Image created");},"image/png");
    }catch{setShareStatus("Could not create image on this device.");}
  }
  return <section aria-label="WavoX Year in Waves 2026">
    <style>{`
      .wx-invite-dialog[open]{display:block!important;position:fixed!important;inset:0!important;margin:auto!important;z-index:2147483647!important}.wx-invite-dialog::backdrop{background:rgba(0,0,0,.66)}
      .wx-wrap-launch{width:100%;display:flex;align-items:center;justify-content:space-between;text-align:left;gap:12px;padding:20px;border:0;border-radius:18px;background:linear-gradient(125deg,#102737,#175166);color:white;cursor:pointer;overflow:hidden;margin:8px 0;box-shadow:0 8px 30px #10273733}
      .wx-wrap-dialog{position:fixed!important;inset:0!important;width:100vw!important;max-width:none!important;height:100dvh!important;max-height:none!important;margin:0!important;border:0!important;padding:0!important;background:#102737;color:#fff;overflow:auto;box-sizing:border-box;z-index:2147483647}
      .wx-wrap-dialog::backdrop{background:#0a1c29}
      .wx-wrap-stage{position:relative;isolation:isolate;display:flex;flex-direction:column;min-height:100%;box-sizing:border-box;padding:max(20px,env(safe-area-inset-top)) max(22px,env(safe-area-inset-right)) max(20px,env(safe-area-inset-bottom)) max(22px,env(safe-area-inset-left));overflow:hidden}
      .wx-wrap-orbit{position:absolute;z-index:-1;inset:0;width:100%;height:100%;color:var(--wx-accent);opacity:.19;pointer-events:none}.wx-wrap-stage::before{content:"";position:absolute;z-index:-1;inset:0;background:radial-gradient(ellipse at 90% 25%,#ffffff0d,transparent 60%);pointer-events:none}
      .wx-wrap-story{width:min(100%,790px);margin:auto;flex:1;display:flex;flex-direction:column;justify-content:center;padding:32px 0;animation:wxStory .42s cubic-bezier(.2,.8,.2,1) both}
      @keyframes wxStory{from{opacity:0;transform:translateY(22px) scale(.98)}to{opacity:1;transform:none}}
      .wx-wrap-big{font-weight:750;font-size:clamp(38px,8vw,100px);line-height:1.02;letter-spacing:-.045em;overflow-wrap:anywhere;margin:18px 0;color:var(--wx-accent)}
      .wx-wrap-actions{display:flex;align-items:center;justify-content:space-between;gap:10px;max-width:790px;width:100%;margin:0 auto}
      .wx-wrap-btn{border:0;border-radius:12px;padding:13px 22px;background:var(--wx-accent,#7de2ed);color:#102737;font-weight:800;cursor:pointer;min-height:44px}
      .wx-wrap-btn.secondary{background:#ffffff20;color:#fff}.wx-wrap-btn:disabled{opacity:.3;cursor:default}
      .wx-wrap-bars{display:flex;align-items:end;gap:5px;height:130px;margin-top:24px}
      .wx-wrap-bar{min-width:0;flex:1;text-align:center;font-size:10px}
      .wx-wrap-summary{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:9px;margin:24px 0}
      .wx-wrap-summary>div{padding:14px 8px;border:1px solid #ffffff24;border-radius:14px;background:#ffffff09;overflow-wrap:anywhere}
      @media(max-width:480px){.wx-wrap-summary>div{padding:10px 5px}.wx-wrap-btn{padding:12px 16px}.wx-wrap-big{font-size:clamp(34px,10vw,70px)}}
      @media(prefers-reduced-motion:reduce){.wx-wrap-story{animation:none}}
    `}</style>
    {!invitationOnly&&<button ref={triggerRef} className="wx-wrap-launch" type="button" aria-haspopup="dialog" onClick={()=>setOpen(true)}>
      <span><span style={{display:"block",fontSize:11,letterSpacing:2,fontWeight:800,color:"#a4eaf0"}}>2026 / WAVOX</span><strong style={{display:"block",fontSize:25,letterSpacing:-1,margin:"6px 0"}}>{preview?"Open Wrapped preview":"Your Year in Waves"}</strong><span style={{fontSize:13}}>Your year. Your people. Your story. →</span></span><svg aria-hidden="true" width="82" height="52" viewBox="0 0 82 52" fill="none" stroke="#a4eaf0" strokeWidth="2.5" strokeLinecap="round">{[0,1,2].map(i=><path key={i} d={`M 4 ${13+i*12} C 22 ${-3+i*12}, 54 ${29+i*12}, 78 ${9+i*12}`}/>)}</svg>
    </button>}
    {showInvitation&&createPortal(<dialog ref={inviteRef} aria-label="WavoX leaderboard invitation" onCancel={e=>{e.preventDefault();setInvitationDismissed(true);}} className="wx-invite-dialog" style={{width:"min(92vw,480px)",maxHeight:"85dvh",overflow:"auto",padding:16,border:"1px solid #87cbd966",borderRadius:18,background:"#19343c",color:"#fff",boxSizing:"border-box"}}>
      {consentPrompt}
      <button type="button" className="wx-wrap-btn secondary" disabled={boardBusy} onClick={()=>setInvitationDismissed(true)}>Not now</button>
    </dialog>,document.body)}
    {announce&&!open&&invitationDismissed&&invitation?.pending===true&&consentPrompt}
    {announce&&!open&&inviteError&&<p role="status">{inviteError} <button type="button" className="text-btn" onClick={()=>setInviteAttempt(v=>v+1)}>Retry</button></p>}
    {open&&<dialog ref={dialogRef} className="wx-wrap-dialog" aria-label="Your WavoX Year in Waves" onCancel={e=>{e.preventDefault();close();}} onKeyDown={e=>{if(e.target?.tagName==="BUTTON")return;if(e.key==="ArrowRight"){e.preventDefault();go(1);}if(e.key==="ArrowLeft"){e.preventDefault();go(-1);}}}>
      <div className="wx-wrap-stage" style={{background:card?.bg||"#102737","--wx-accent":card?.accent||"#7de2ed"}}>
        <svg aria-hidden="true" className="wx-wrap-orbit" viewBox="0 0 1200 800" preserveAspectRatio="xMidYMid slice" fill="none" stroke="currentColor" strokeWidth="1.5">{Array.from({length:8},(_,i)=><path key={i} d={`M -120 ${560+i*35} C 280 ${200+i*35}, 720 ${990+i*35}, 1320 ${360+i*35}`}/>)}</svg>
        <div style={{display:"flex",gap:5,maxWidth:790,width:"100%",margin:"0 auto"}}>{cards.map((_,i)=><span key={i} style={{flex:1,height:4,borderRadius:8,background:i<=slide?"var(--wx-accent)":"#ffffff33"}}/>)}</div>
        <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",maxWidth:790,width:"100%",margin:"12px auto",gap:12}}><strong style={{letterSpacing:2,fontSize:13}}>{preview?"WAVOX / SAMPLE PREVIEW":"WAVOX / YEAR IN WAVES"}</strong><button type="button" className="wx-wrap-btn secondary" onClick={close} aria-label="Close recap">✕</button></div>
        {!card&&<div className="wx-wrap-story"><div className="wx-wrap-big">{failed?"Try again.":"Making waves."}</div><p role={failed?"alert":"status"}>{failed?"We couldn't load your activity.":"Counting your year in conversations…"}</p>{failed&&<button className="wx-wrap-btn" type="button" onClick={()=>setAttempt(v=>v+1)}>Retry</button>}</div>}
        {card&&<div className="wx-wrap-story" key={slide} aria-live="polite">
          <div style={{fontWeight:800,letterSpacing:2,fontSize:12}}>{card.k}</div>
          <div className="wx-wrap-big">{card.v}</div>
          <h2 style={{fontSize:"clamp(23px,4vw,44px)",lineHeight:1.12,margin:"6px 0",color:"#fff"}}>{card.h}</h2>
          <p style={{fontSize:"clamp(15px,2vw,20px)",lineHeight:1.45,maxWidth:580,color:"#fff",opacity:.87}}>{card.d}</p>
          {card.extra&&<p style={{fontSize:15,fontWeight:700,color:"var(--wx-accent)"}}>{card.extra}</p>}
          {card.rank&&<div style={{alignSelf:"flex-start",fontWeight:800,fontSize:"clamp(16px,3vw,26px)",border:"1px solid var(--wx-accent)",color:"var(--wx-accent)",padding:"10px 17px",borderRadius:999,marginTop:12}}>{card.rank}</div>}
          {card.ranking&&<><div style={{display:"grid",gap:15,marginTop:18}}>{rankMetrics.map(([label,pct,place,tied])=><div key={label}><div style={{display:"flex",justifyContent:"space-between",gap:12,marginBottom:6,fontWeight:700}}><span>{label}</span><span>{rankLabel(pct,place,tied)}</span></div><div style={{height:10,borderRadius:99,background:"#ffffff20"}}><div style={{height:"100%",width:Math.min(100,100-pct+5)+"%",borderRadius:99,background:"var(--wx-accent)"}}/></div></div>)}</div></>}
          {card.ranking&&!preview&&<section style={{marginTop:24}}><h3>Community top three</h3><p style={{fontSize:13,opacity:.85}}>Only winners who choose to share appear here. Tied placements may be shared.</p>{board?.status==="ready"?Object.entries(categoryName).map(([category,label])=><div key={category} style={{padding:"10px 0",borderTop:"1px solid #ffffff25"}}><strong>{label}</strong>{(board.leaders||[]).filter(x=>x.category===category).length?(board.leaders||[]).filter(x=>x.category===category).map((x,i)=><div key={i} style={{display:"flex",justifyContent:"space-between",gap:12,padding:"6px 0"}}><span>#{x.place}</span><span>@{x.username}</span></div>):<p style={{fontSize:13,opacity:.8}}>No published placements yet.</p>}</div>):<p role="status">{boardError||"Loading leaderboard…"}</p>}{consentPrompt}</section>}
          {card.chart&&<div className="wx-wrap-bars" role="img" aria-label={"Monthly messages: "+stats.months.join(", ")}>{stats.months.map((n,i)=><div key={i} className="wx-wrap-bar" title={new Date(2026,i,1).toLocaleString(undefined,{month:"long"})+": "+n}><div style={{height:Math.max(2,n/Math.max(1,...stats.months)*105),background:"var(--wx-accent)",borderRadius:5}}/><span>{new Date(2026,i,1).toLocaleString("en",{month:"short"})}</span></div>)}</div>}
          {card.summary&&<><div className="wx-wrap-summary">{[[complete?fmt(stats.total):"Unavailable","Sent"],[fmt(stats.chats),"Chats"],[complete?fmt(stats.longest):"Unavailable","Day streak"]].map(([value,label])=><div key={label}><strong style={{display:"block",fontSize:"clamp(15px,4vw,33px)",color:"var(--wx-accent)"}}>{value}</strong><span style={{fontSize:12}}>{label}</span></div>)}</div><div style={{display:"flex",flexWrap:"wrap",gap:8}}><button className="wx-wrap-btn" type="button" disabled={preview} onClick={share}>Share recap</button><button className="wx-wrap-btn secondary" type="button" disabled={preview} onClick={saveCard}>Save image</button></div><p role="status">{shareStatus}</p>{(!complete||stats.received===null||stats.calls===null||stats.posts===null||stats.rankings===null)&&<button className="wx-wrap-btn secondary" type="button" onClick={()=>setAttempt(v=>v+1)}>Retry unavailable stats</button>}</>}
        </div>}
        {card&&<div className="wx-wrap-actions"><button type="button" className="wx-wrap-btn secondary" disabled={slide===0} onClick={()=>go(-1)}>← Back</button><span style={{fontSize:12}}>{slide+1} / {cards.length}</span><button type="button" className="wx-wrap-btn" onClick={()=>slide===cards.length-1?setSlide(0):go(1)}>{slide===cards.length-1?"Replay ↻":"Next →"}</button></div>}
      </div>
    </dialog>}
  </section>;
}


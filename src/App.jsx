import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  Bell,
  CalendarDays,
  Check,
  ChevronLeft,
  Clock3,
  Gamepad2,
  Home,
  LogOut,
  MapPin,
  MessageCircle,
  Plus,
  Search,
  Send,
  Settings,
  Shield,
  Sparkles,
  User,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import { supabase } from "./supabaseClient";
import ConsoleLinkSettings from "./ConsoleLinkSettings";
import { PUBLIC_PROFILES } from "./lib/profileReads";
import { registerServiceWorker, ensureNotificationPermission, subscribeToPush } from "./push";
import {
  createActivity,
  createPlan,
  createPoll,
  createPost,
  createSpace,
  createWave,
  getActiveLocationShares,
  getActivities,
  getDmMessages,
  getFriends,
  getIncomingFriendRequests,
  getPlans,
  getPolls,
  getPosts,
  getPrivacySettings,
  getProfile,
  getSpaceMessages,
  getSpaceInvitations,
  respondSpaceInvitation,
  getSpaces,
  getWaves,
  reactToWave,
  reactToPost,
  deletePost,
  respondFriendRequest,
  searchProfiles,
  sendDmMessage,
  sendFriendRequest,
  sendSpaceMessage,
  setRsvp,
  sharePlanLocation,
  stopAllLocationSharing,
  updatePrivacySettings,
  votePoll,
} from "./wavoData";
import "./styles.css";
import AuthScreen from "./AuthScreen";
import ConversationExperience from "./ConversationExperience";
import CommandPalette from "./CommandPalette";
import "./mobile-ux.css";
import { OfflineBanner, Onboarding, UniversalSearch, QuickAccess, ChatTools, ReactionSettings } from "./MobileUX";
import { cacheAppData, loadCachedAppData, cacheMessages, loadCachedMessages, getDraft, setDraft, getUxPrefs, updateUxPrefs, rememberRecent, queueOutbox, getOutbox, removeOutboxItem } from "./offline";
import { getChatPins, setChatPinned, getNicknames, setNickname, deleteDmMessage, deleteSpaceMessage, scheduleDmMessage, markDmRead } from "./uxData";
import { DeepPage, FluidBar, Presence, PullToRefresh, Surface, TabPill, ToggleRow, useTabMotion } from "./motion";
import { useOptimisticData } from "./useOptimisticData";
import { nextReaction } from "./lib/optimistic";
import { useIsMobileUi } from "./lib/useUiMode";

const GENERIC_ERROR = "Sorry, something went wrong. Please try again.";
const NO_DATA = { profile: null, friends: [], requests: [], invitations: [], spaces: [], posts: [], waves: [], plans: [], polls: [], activities: [], privacy: null, locations: [], pins: [], nicknames: {} };
const CREATE_TYPES = [
  { id: "post", label: "Post", hint: "Share something that stays", icon: MessageCircle },
  { id: "wave", label: "Wave", hint: "Share something quick", icon: Sparkles },
  { id: "plan", label: "Plan", hint: "Get everyone organised", icon: CalendarDays },
  { id: "poll", label: "Poll", hint: "Decide together", icon: Check },
  { id: "activity", label: "Activity", hint: "Start something together", icon: Gamepad2 },
  { id: "space", label: "Space", hint: "Create a home for your group", icon: Users },
];

function initials(name) {
  return (name?.trim()?.[0] || "W").toUpperCase();
}

function Avatar({ profile, size = "md" }) {
  return (
    <div className={`avatar avatar-${size}`}>
      {profile?.avatar_url ? <img src={profile.avatar_url} alt="" /> : initials(profile?.username)}
    </div>
  );
}

function formatRelative(ts) {
  if (!ts) return "";
  const diff = Date.now() - new Date(ts).getTime();
  const mins = Math.max(0, Math.floor(diff / 60000));
  if (mins < 1) return "now";
  if (mins < 60) return `${mins}m`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h`;
  return `${Math.floor(hrs / 24)}d`;
}

function formatPlanTime(ts) {
  if (!ts) return "";
  return new Date(ts).toLocaleString([], {
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function Toast({ message, onClose }) {
  return <Presence>{message && (
    <Surface as="button" kind="toast" className="toast" onDismiss={onClose} onClick={onClose}>
      {message}
    </Surface>
  )}</Presence>;
}

const TABS = [
  ["home", "Home", Home],
  ["spaces", "Spaces", Users],
  ["inbox", "Inbox", MessageCircle],
  ["you", "You", User],
];
const tabIndex = (tab) => TABS.findIndex(([id]) => id === tab);

function BottomNav({ tab, setTab }) {
  return (
    <nav className="bottom-nav">
      <TabPill index={tabIndex(tab)} count={TABS.length} onPick={(index) => setTab(TABS[index][0])} />
      {TABS.map(([id, label, Icon]) => (
        <button key={id} className={tab === id ? "active" : ""} onClick={() => setTab(id)}>
          <Icon size={20} />
          <span>{label}</span>
        </button>
      ))}
    </nav>
  );
}

function Header({ pendingCount, onBell, onSearch, onCreate }) {
  return (
    <header className="app-header">
      <div className="brand-lockup"><div className="mini-mark">W</div><strong>Wavo</strong></div>
      <button className="mobile-search-trigger" onClick={onSearch} aria-label="Search Wavo"><Search size={19} /></button>
      <button className="icon-button header-create" onClick={onCreate} aria-label="Create"><Plus size={20} /></button>
      <button className="icon-button" onClick={onBell} aria-label="Notifications">
        <Bell size={20} />
        {pendingCount > 0 && <span className="badge-dot">{pendingCount > 9 ? "9+" : pendingCount}</span>}
      </button>
    </header>
  );
}

function PlanCard({ plan, userId, onRsvp, onShareLocation }) {
  const mine = plan.rsvps?.find((r) => r.user_id === userId)?.response;
  const going = plan.rsvps?.filter((r) => r.response === "going").length || 0;
  return (
    <article className="plan-card">
      <div className="plan-icon"><CalendarDays size={20} /></div>
      <div className="plan-main">
        <div className="card-row"><strong>{plan.title}</strong><span className="tiny-pill">{going} going</span></div>
        <span className="subline"><Clock3 size={14} /> {formatPlanTime(plan.starts_at)}</span>
        {plan.location && <span className="subline"><MapPin size={14} /> {plan.location}</span>}
        <div className="button-row compact">
          {[
            ["going", "Going"],
            ["maybe", "Maybe"],
            ["not_going", "Can't"],
          ].map(([value, label]) => <button key={value} className={mine === value ? "chip active" : "chip"} onClick={() => onRsvp(plan.id, value)}>{label}</button>)}
          <button className="chip location-chip" onClick={() => onShareLocation(plan)}><MapPin size={13} /> Share arrival</button>
        </div>
      </div>
    </article>
  );
}

function PollCard({ poll, userId, onVote }) {
  const total = poll.votes?.length || 0;
  const myVotes = new Set((poll.votes || []).filter((v) => v.user_id === userId).map((v) => v.option_id));
  return (
    <article className="poll-card">
      <span className="eyebrow">GROUP DECISION</span>
      <h3>{poll.question}</h3>
      <div className="poll-options">
        {(poll.options || []).map((option) => {
          const count = (poll.votes || []).filter((v) => v.option_id === option.id).length;
          const pct = total ? Math.round((count / total) * 100) : 0;
          return (
            <button key={option.id} className={myVotes.has(option.id) ? "poll-option selected" : "poll-option"} onClick={() => onVote(poll, option.id)}>
              <span>{option.label}</span><strong>{pct}%</strong><FluidBar percent={pct} />
            </button>
          );
        })}
      </div>
      <span className="muted small">{total} vote{total === 1 ? "" : "s"}</span>
    </article>
  );
}

function WaveCard({ wave, onReact }) {
  const counts = (wave.reactions || []).reduce((acc, r) => ({ ...acc, [r.emoji]: (acc[r.emoji] || 0) + 1 }), {});
  return (
    <article className="wave-card">
      <div className="wave-head">
        <Avatar profile={wave.author} size="sm" />
        <div><strong>{wave.author?.username || "Wavo user"}</strong><span>{formatRelative(wave.created_at)}</span></div>
        <span className="wave-mark">〰</span>
      </div>
      <p>{wave.body}</p>
      <div className="reaction-row">
        {["❤️", "😂", "⚡", "👀"].map((emoji) => <button key={emoji} onClick={() => onReact(wave.id, emoji)}>{emoji}{counts[emoji] ? ` ${counts[emoji]}` : ""}</button>)}
      </div>
    </article>
  );
}


function PostCard({ post, userId, onReact, onDelete }) {
  const counts = (post.reactions || []).reduce((acc, r) => ({ ...acc, [r.emoji]: (acc[r.emoji] || 0) + 1 }), {});
  const mine = (post.reactions || []).find((r) => r.user_id === userId)?.emoji;
  const ownPost = post.author_id === userId;
  return (
    <article className="post-card">
      <div className="wave-head">
        <Avatar profile={post.author} size="sm" />
        <div><strong>{post.author?.username || "Wavo user"}</strong><span>{formatRelative(post.created_at)}</span></div>
        <span className="tiny-pill">{post.visibility === "selected" ? "SELECTED" : "ALL FRIENDS"}</span>
      </div>
      <p>{post.body}</p>
      <div className="post-card-actions">
        <div className="reaction-row">
          {["❤️", "😂", "🔥", "👀"].map((emoji) => (
            <button key={emoji} className={mine === emoji ? "selected" : ""} onClick={() => onReact(post.id, emoji)}>
              {emoji}{counts[emoji] ? ` ${counts[emoji]}` : ""}
            </button>
          ))}
        </div>
        {ownPost && <button className="post-delete" onClick={() => onDelete(post.id)} aria-label="Delete post"><X size={15} /></button>}
      </div>
    </article>
  );
}


const WRAPPED_YEAR = 2026;
async function wrappedRows(table, fields, userId, start, end, signal) {
  const rows = [];
  const size = 500;
  for (let offset = 0; ; ) {
    const {data, error} = await supabase.from(table).select(fields)
      .eq("sender_id", userId).is("deleted_at",null).gte("created_at", start).lt("created_at", end)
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
  const start = new Date(Date.UTC(WRAPPED_YEAR, 0, 1)).toISOString();
  const end = new Date(Math.min(Date.now(), Date.UTC(WRAPPED_YEAR + 1, 0, 1))).toISOString();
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
  if(topPerson){try{const {data,error}=await supabase.from(PUBLIC_PROFILES).select("username").eq("id",topPerson[0]).abortSignal(signal).maybeSingle();if(!error)topName=data?.username||null;}catch{ /* optional label */ }}
  const dateKey = date => date.toISOString().slice(0,10);
  for (const row of rows) {
    const date = new Date(row.created_at);
    if (!Number.isFinite(date.getTime())) continue;
    const key = dateKey(date);
    days.set(key,(days.get(key)||0)+1);
    months[date.getUTCMonth()]++; hours[date.getUTCHours()]++;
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


function WavoWrapped({userId,announce=false,invitationOnly=false}) {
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
  const showInvitation=announce&&!open&&!invitationDismissed&&invitation?.pending===true;
  useEffect(()=>{
    if(!userId||!announce)return;
    let live=true;
    const check=async()=>{try{const {data,error}=await supabase.rpc("wavox_wrapped_invitation_2026");if(error)throw error;if(live){setInvitation(data);setInviteError("");}}catch{if(live)setInviteError("Could not check your Wrapped invitation.");}};
    check();
    return ()=>{live=false;};
  },[userId,announce,inviteAttempt]);
  useEffect(()=>{
    if(!showInvitation)return;
    const dialog=inviteRef.current;
    if(dialog&&!dialog.open){try{dialog.showModal();}catch{dialog.setAttribute("open","");}}
    return ()=>{if(dialog?.open)dialog.close();};
  },[showInvitation]);
  useEffect(()=>{
    if(!userId||!open)return;
    let active=true;
    supabase.rpc("wavox_wrapped_leaderboard_2026").then(({data,error})=>{if(active){if(error)setBoardError("Leaderboard unavailable. Reopen Wrapped to retry.");else {setBoard(data);setBoardError("");}}}).catch(()=>{if(active)setBoardError("Leaderboard unavailable.");});
    return ()=>{active=false;};
  },[userId,open,announce]);
  async function chooseLeaderboard(p_share){
    if(boardBusy)return;
    setBoardBusy(true);setBoardError("");
    try{const {data,error}=await supabase.rpc("wavox_wrapped_leaderboard_consent_2026",{p_share});if(error)throw error;setBoard(data);setInvitation(prev=>({...prev,pending:false,choice:p_share}));}
    catch{setBoardError("Could not save your choice. Please try again.");}
    finally{setBoardBusy(false);}
  }
  const categoryName={messages:"Messages sent",days:"Active days",streak:"Messaging streak"};
  const choice=board?.choice??invitation?.choice;
  const ownPlacements=board?.mine??invitation?.mine??[];
  const canShare=board?.mine?.length>0||invitation?.pending===true;
  const consentPrompt=(canShare||choice===true)?<div style={{padding:16,margin:"12px 0",border:"1px solid #87cbd966",borderRadius:14,background:"#19343c",color:"#fff"}}>
    <strong>{choice===true?"Your leaderboard sharing is enabled":choice===false?"Your ranking is private":"🏆 You placed in the top three!"}</strong>
    {ownPlacements.length>0&&<p style={{fontSize:13}}>{ownPlacements.map(x=>categoryName[x.category]+": #"+x.place).join(" · ")}</p>}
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
    if(!open || !userId)return;
    const controller=new AbortController();
    setStats(null);setFailed(false);setSlide(0);setShareStatus("");
    loadWrapped(userId,controller.signal).then(v=>{if(!controller.signal.aborted)setStats(v);}).catch(()=>{if(!controller.signal.aborted)setFailed(true);});
    return ()=>controller.abort();
  },[open,userId,attempt]);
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
    {k:"05 / THE STREAK",v:complete?fmt(stats.longest):"Unavailable",h:"Days in a row.",d:complete?fmt(stats.active)+" different days with a message sent (UTC).":"Not enough complete history.",extra:complete&&stats.active?fmt(Math.round(stats.total/stats.active))+" messages per active day on average":"",rank:rankText(ranks?.streak_top_pct,ranks?.streak_place,ranks?.streak_tied),bg:"#342b36",accent:"#ffca9b"},
    {k:"06 / PEAK HOURS",v:complete&&stats.total?time:complete?"No activity":"Unavailable",h:"Your busiest hour of the day (UTC).",d:complete&&stats.total?"You sent "+fmt(stats.hours[hour])+" messages during this hour across the year.":"No complete activity to show.",extra:complete&&stats.best?"Busiest date: "+new Date(stats.best[0]+"T12:00:00").toLocaleDateString(undefined,{month:"long",day:"numeric"})+" · "+fmt(stats.best[1])+" messages":"",bg:"#17283e",accent:"#a8bfff"},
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
      <span><span style={{display:"block",fontSize:11,letterSpacing:2,fontWeight:800,color:"#a4eaf0"}}>2026 / WAVOX</span><strong style={{display:"block",fontSize:25,letterSpacing:-1,margin:"6px 0"}}>Your Year in Waves</strong><span style={{fontSize:13}}>Your year. Your people. Your story. →</span></span><svg aria-hidden="true" width="82" height="52" viewBox="0 0 82 52" fill="none" stroke="#a4eaf0" strokeWidth="2.5" strokeLinecap="round">{[0,1,2].map(i=><path key={i} d={`M 4 ${13+i*12} C 22 ${-3+i*12}, 54 ${29+i*12}, 78 ${9+i*12}`}/>)}</svg>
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
        <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",maxWidth:790,width:"100%",margin:"12px auto",gap:12}}><strong style={{letterSpacing:2,fontSize:13}}>WAVOX / YEAR IN WAVES</strong><button type="button" className="wx-wrap-btn secondary" onClick={close} aria-label="Close recap">✕</button></div>
        {!card&&<div className="wx-wrap-story"><div className="wx-wrap-big">{failed?"Try again.":"Making waves."}</div><p role={failed?"alert":"status"}>{failed?"We couldn't load your activity.":"Counting your year in conversations…"}</p>{failed&&<button className="wx-wrap-btn" type="button" onClick={()=>setAttempt(v=>v+1)}>Retry</button>}</div>}
        {card&&<div className="wx-wrap-story" key={slide} aria-live="polite">
          <div style={{fontWeight:800,letterSpacing:2,fontSize:12}}>{card.k}</div>
          <div className="wx-wrap-big">{card.v}</div>
          <h2 style={{fontSize:"clamp(23px,4vw,44px)",lineHeight:1.12,margin:"6px 0",color:"#fff"}}>{card.h}</h2>
          <p style={{fontSize:"clamp(15px,2vw,20px)",lineHeight:1.45,maxWidth:580,color:"#fff",opacity:.87}}>{card.d}</p>
          {card.extra&&<p style={{fontSize:15,fontWeight:700,color:"var(--wx-accent)"}}>{card.extra}</p>}
          {card.rank&&<div style={{alignSelf:"flex-start",fontWeight:800,fontSize:"clamp(16px,3vw,26px)",border:"1px solid var(--wx-accent)",color:"var(--wx-accent)",padding:"10px 17px",borderRadius:999,marginTop:12}}>{card.rank}</div>}
          {card.ranking&&<><div style={{display:"grid",gap:15,marginTop:18}}>{rankMetrics.map(([label,pct,place,tied])=><div key={label}><div style={{display:"flex",justifyContent:"space-between",gap:12,marginBottom:6,fontWeight:700}}><span>{label}</span><span>{rankLabel(pct,place,tied)}</span></div><div style={{height:10,borderRadius:99,background:"#ffffff20"}}><div style={{height:"100%",width:Math.min(100,100-pct+5)+"%",borderRadius:99,background:"var(--wx-accent)"}}/></div></div>)}</div></>}
          {card.ranking&&<section style={{marginTop:24}}><h3>Community top three</h3><p style={{fontSize:13,opacity:.85}}>Only winners who choose to share appear here. Tied placements may be shared.</p>{board?.status==="ready"?Object.entries(categoryName).map(([category,label])=><div key={category} style={{padding:"10px 0",borderTop:"1px solid #ffffff25"}}><strong>{label}</strong>{(board.leaders||[]).filter(x=>x.category===category).length?(board.leaders||[]).filter(x=>x.category===category).map((x,i)=><div key={i} style={{display:"flex",justifyContent:"space-between",gap:12,padding:"6px 0"}}><span>#{x.place}</span><span>@{x.username}</span></div>):<p style={{fontSize:13,opacity:.8}}>No published placements yet.</p>}</div>):<p role="status">{boardError||"Loading leaderboard…"}</p>}{consentPrompt}</section>}
          {card.chart&&<div className="wx-wrap-bars" role="img" aria-label={"Monthly messages: "+stats.months.join(", ")}>{stats.months.map((n,i)=><div key={i} className="wx-wrap-bar" title={new Date(2026,i,1).toLocaleString(undefined,{month:"long"})+": "+n}><div style={{height:Math.max(2,n/Math.max(1,...stats.months)*105),background:"var(--wx-accent)",borderRadius:5}}/><span>{new Date(2026,i,1).toLocaleString("en",{month:"short"})}</span></div>)}</div>}
          {card.summary&&<><div className="wx-wrap-summary">{[[complete?fmt(stats.total):"Unavailable","Sent"],[fmt(stats.chats),"Chats"],[complete?fmt(stats.longest):"Unavailable","Day streak"]].map(([value,label])=><div key={label}><strong style={{display:"block",fontSize:"clamp(15px,4vw,33px)",color:"var(--wx-accent)"}}>{value}</strong><span style={{fontSize:12}}>{label}</span></div>)}</div><div style={{display:"flex",flexWrap:"wrap",gap:8}}><button className="wx-wrap-btn" type="button" onClick={share}>Share recap</button><button className="wx-wrap-btn secondary" type="button" onClick={saveCard}>Save image</button></div><p role="status">{shareStatus}</p>{(!complete||stats.received===null||stats.calls===null||stats.posts===null||stats.rankings===null)&&<button className="wx-wrap-btn secondary" type="button" onClick={()=>setAttempt(v=>v+1)}>Retry unavailable stats</button>}</>}
        </div>}
        {card&&<div className="wx-wrap-actions"><button type="button" className="wx-wrap-btn secondary" disabled={slide===0} onClick={()=>go(-1)}>← Back</button><span style={{fontSize:12}}>{slide+1} / {cards.length}</span><button type="button" className="wx-wrap-btn" onClick={()=>slide===cards.length-1?setSlide(0):go(1)}>{slide===cards.length-1?"Replay ↻":"Next →"}</button></div>}
      </div>
    </dialog>}
  </section>;
}

function HomeScreen({ profile, friends, spaces, posts, waves, plans, polls, requests, activities, pins, userId, actions }) {
  const upcoming = plans.filter((p) => new Date(p.starts_at) >= new Date()).slice(0, 4);
  const needsVote = polls.filter((p) => !(p.votes || []).some((v) => v.user_id === userId)).slice(0, 2);
  // A poll you answer here stays, so you see the result under your finger.
  const [answered, setAnswered] = useState([]);
  const shownPolls = polls.filter((p) => answered.includes(p.id) || needsVote.includes(p));
  const vote = (poll, option) => { setAnswered((ids) => ids.includes(poll.id) ? ids : [...ids, poll.id]); return actions.vote(poll, option); };
  return (
    <div className="screen home-screen">
      <section className="home-summary">
        <div>
          <span className="eyebrow">HOME</span>
          <h1>Hey {profile?.username || "there"}.</h1>
        </div>
        <span>{spaces.length} Spaces · {upcoming.length} plans</span>
      </section>
      <WavoWrapped key={userId} userId={userId} />
      <QuickAccess userId={userId} friends={friends} spaces={spaces} pins={pins || []} onFriend={actions.openFriend} onSpace={actions.openSpace} />

      {(requests.length > 0 || needsVote.length > 0) && (
        <section>
          <div className="section-heading"><div><span className="eyebrow">NEEDS YOU</span><h2>Quick decisions</h2></div></div>
          <div className="attention-grid">
            {requests.slice(0, 2).map((r) => <div className="attention-card" key={r.id}><UserPlus size={20} /><div><strong>{r.sender?.username || "Someone"}</strong><span>wants to be friends</span></div><button onClick={() => actions.respondRequest(r.id, "accepted")}>Accept</button></div>)}
            {needsVote.map((p) => <div className="attention-card" key={p.id}><Check size={20} /><div><strong>Vote needed</strong><span>{p.question}</span></div></div>)}
          </div>
        </section>
      )}

      <section>
        <div className="section-heading"><div><span className="eyebrow">HAPPENING</span><h2>Plans</h2></div><button className="text-btn" onClick={() => actions.openCreate("plan")}>New plan</button></div>
        {upcoming.length ? <div className="cards-stack">{upcoming.map((plan) => <PlanCard key={plan.id} plan={plan} userId={userId} onRsvp={actions.rsvp} onShareLocation={actions.shareLocation} />)}</div> : <div className="empty-card"><CalendarDays /><strong>Nothing planned yet</strong><span>Make a plan and stop losing decisions inside 150 messages.</span><button onClick={() => actions.openCreate("plan")}>Create a plan</button></div>}
      </section>

      {shownPolls.map((poll) => <PollCard key={poll.id} poll={poll} userId={userId} onVote={vote} />)}


      <details className="secondary-panel">
        <summary>
          <div><strong>More</strong><span>Posts, Waves and activities</span></div>
          <Plus size={18} />
        </summary>
        <div className="secondary-panel-content">
          <section>
            <div className="section-heading"><div><span className="eyebrow">POSTS</span><h2>From friends</h2></div><button className="text-btn" onClick={() => actions.openCreate("post")}>New post</button></div>
            {posts.length ? <div className="cards-stack">{posts.map((post) => <PostCard key={post.id} post={post} userId={userId} onReact={actions.reactPost} onDelete={actions.deletePost} />)}</div> : <div className="empty-card"><MessageCircle /><strong>No posts yet</strong><span>Posts stay around, and you choose which friends get to see each one.</span><button onClick={() => actions.openCreate("post")}>Post something</button></div>}
          </section>

          <section>
            <div className="section-heading"><div><span className="eyebrow">WAVES</span><h2>From your people</h2></div><button className="text-btn" onClick={() => actions.openCreate("wave")}>Send Wave</button></div>
            {waves.length ? <div className="cards-stack">{waves.map((wave) => <WaveCard key={wave.id} wave={wave} onReact={actions.react} />)}</div> : <div className="empty-card"><Sparkles /><strong>No Waves yet</strong><span>A Wave is a quick update for friends or a Space, not a public performance.</span><button onClick={() => actions.openCreate("wave")}>Send the first one</button></div>}
          </section>

          {activities.length > 0 && <section><div className="section-heading"><div><span className="eyebrow">ACTIVE</span><h2>Things your Spaces started</h2></div></div><div className="mini-grid">{activities.slice(0, 4).map((a) => <div className="mini-card" key={a.id}><Gamepad2 /><strong>{a.title}</strong><span>{a.type.replaceAll("_", " ")}</span></div>)}</div></section>}
        </div>
      </details>
    </div>
  );
}

function SpaceInvitations({ invitations, friends, onRespond }) {
  const [pending, setPending] = useState([]);
  async function respond(id, accept) {
    if (pending.includes(id)) return;
    setPending((prev) => [...prev, id]);
    try { await onRespond(id, accept); } finally { setPending((prev) => prev.filter((x) => x !== id)); }
  }
  if (!invitations.length) return null;
  return <section><div className="section-heading"><h2>Space invitations</h2><span className="tiny-pill">{invitations.length}</span></div><div className="request-list">{invitations.map((invite) => {
    const sender = friends.find((f) => f.id === invite.inviter_id);
    return <div className="friend-row" key={invite.id}><Avatar profile={sender} size="sm" /><div><strong>{invite.space_name}</strong><span>{sender?.username || "A friend"} invited you</span></div><button className="chip active" disabled={pending.includes(invite.id)} onClick={() => respond(invite.id, true)}>Accept</button><button className="chip" disabled={pending.includes(invite.id)} onClick={() => respond(invite.id, false)}>Decline</button></div>;
  })}</div></section>;
}

function SpaceRoom({ selectedSpace, onBack, messages, messageText, setMessageText, sendMessage, plans, polls, activities, userId, actions }) {
  const spacePlans = plans.filter((p) => p.group_id === selectedSpace.id);
  const spacePolls = polls.filter((p) => p.group_id === selectedSpace.id);
  const spaceActivities = activities.filter((a) => a.group_id === selectedSpace.id);
  return (
    <div className="screen space-conversation-screen">
      <div className="mobile-detail-bar"><button className="back-button" onClick={onBack}><ChevronLeft size={18} /> Spaces</button><button className="mobile-tools-button" onClick={() => actions.openChatTools("space", selectedSpace)} aria-label="Space tools"><Settings size={18}/></button></div>
      <section className="space-hero">
        <div className="space-emoji large">{selectedSpace.emoji || "🌊"}</div>
        <div><span className="eyebrow">SPACE</span><h1>{selectedSpace.name}</h1><p>{selectedSpace.description || "Your shared corner of Wavo."}</p></div>
      </section>
      <details className="compact-action-menu">
        <summary><Plus size={18} /><span>Create in this Space</span></summary>
        <div className="compact-action-grid">
          <button onClick={() => actions.openCreate("plan", selectedSpace.id)}><CalendarDays />Plan</button>
          <button onClick={() => actions.openCreate("poll", selectedSpace.id)}><Check />Poll</button>
          <button onClick={() => actions.openCreate("activity", selectedSpace.id)}><Gamepad2 />Activity</button>
          <button onClick={() => actions.openCreate("wave", selectedSpace.id)}><Sparkles />Wave</button>
        </div>
      </details>
      {(spacePlans.length > 0 || spacePolls.length > 0 || spaceActivities.length > 0) && (
        <details className="space-conversation-extras">
          <summary><span>Plans, decisions & activities</span><Plus size={16} /></summary>
          <div className="space-conversation-extras-content">
          {spacePlans.length > 0 && <section><div className="section-heading"><h2>Plans</h2></div><div className="cards-stack">{spacePlans.slice(0, 3).map((p) => <PlanCard key={p.id} plan={p} userId={userId} onRsvp={actions.rsvp} onShareLocation={actions.shareLocation} />)}</div></section>}
          {spacePolls.length > 0 && <section><div className="section-heading"><h2>Decisions</h2></div>{spacePolls.slice(0, 2).map((p) => <PollCard key={p.id} poll={p} userId={userId} onVote={actions.vote} />)}</section>}
          {spaceActivities.length > 0 && <section><div className="section-heading"><h2>Activities</h2></div><div className="mini-grid">{spaceActivities.map((a) => <div key={a.id} className="mini-card"><Gamepad2 /><strong>{a.title}</strong><span>{a.type.replaceAll("_", " ")}</span></div>)}</div></section>}
          </div>
        </details>
      )}
      <ConversationExperience kind="space" space={selectedSpace} userId={userId} messages={messages} messageText={messageText} setMessageText={setMessageText} sendMessage={sendMessage} onTools={() => actions.openChatTools("space", selectedSpace)} name={selectedSpace.name} Avatar={Avatar}/>
    </div>
  );
}

function SpacesScreen({ spaces, invitations = [], friends = [], setSelectedSpace, room, actions }) {
  if (room) return room;

  return (
    <div className="screen">
      <div className="screen-title"><div><span className="eyebrow">YOUR GROUPS</span><h1>Spaces</h1><p>A shared home for plans, decisions, activities and chat.</p></div><button className="round-action" onClick={() => actions.openCreate("space")}><Plus /></button></div>
      <SpaceInvitations invitations={invitations} friends={friends} onRespond={actions.respondInvitation} />
      {spaces.length ? <div className="space-grid">{spaces.map((space) => <button className="space-card" key={space.id} onClick={() => setSelectedSpace(space)}><div className="space-emoji">{space.emoji || "🌊"}</div><div><strong>{space.name}</strong><span>{space.description || "Open your Space"}</span></div><span className="tiny-pill">{space.role}</span></button>)}</div> : <div className="empty-card big"><Users /><strong>Your first Space starts here</strong><span>Create one for your closest friends, gaming crew, team or whatever group actually matters.</span><button onClick={() => actions.openCreate("space")}>Create Space</button></div>}
    </div>
  );
}

function InboxScreen({ friends, requests, invitations = [], setSelectedFriend, room, userId, actions }) {
  const [search, setSearch] = useState("");
  const [results, setResults] = useState([]);
  const [searching, setSearching] = useState(false);

  async function runSearch(e) {
    e.preventDefault();
    setSearching(true);
    try { setResults(await searchProfiles(search, userId)); } catch (err) { console.error(err); }
    setSearching(false);
  }

  if (room) return room;

  return (
    <div className="screen">
      <div className="screen-title"><div><span className="eyebrow">MESSAGES</span><h1>Inbox</h1><p>Persistent conversations with people you actually added.</p></div></div>
      {requests.length > 0 && <section><div className="section-heading"><h2>Friend requests</h2></div><div className="request-list">{requests.map((r) => <div className="friend-row" key={r.id}><Avatar profile={r.sender} size="sm" /><div><strong>{r.sender?.username}</strong><span>wants to connect</span></div><button className="chip active" onClick={() => actions.respondRequest(r.id, "accepted")}>Accept</button><button className="chip" onClick={() => actions.respondRequest(r.id, "declined")}>Decline</button></div>)}</div></section>}
      <WavoWrapped key={userId} userId={userId} />
      <SpaceInvitations invitations={invitations} friends={friends} onRespond={actions.respondInvitation} />
      <details className="compact-action-menu add-friend-menu">
        <summary><UserPlus size={18} /><span>Add someone</span></summary>
        <div className="add-friend-card"><form onSubmit={runSearch}><Search size={17} /><input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search username" /><button>{searching ? "…" : "Search"}</button></form>{results.map((p) => <div className="friend-row search-result" key={p.id}><Avatar profile={p} size="sm" /><div><strong>{p.username}</strong><span>{p.status || "Wavo user"}</span></div><button onClick={() => actions.addFriend(p.id)}>Add</button></div>)}</div>
      </details>
      <section><div className="section-heading"><h2>Friends</h2><span className="tiny-pill">{friends.length}</span></div>{friends.length ? <div className="friend-list">{friends.map((friend) => <button className="friend-row friend-button" key={friend.id} onClick={() => setSelectedFriend(friend)}><Avatar profile={friend} size="md" /><div><strong>{friend.username}</strong><span>{friend.status || "Tap to message"}</span></div><MessageCircle size={18} /></button>)}</div> : <div className="empty-card"><MessageCircle /><strong>No conversations yet</strong><span>Add a friend above, then messages stay here instead of disappearing.</span></div>}</section>
    </div>
  );
}

function ProfileScreen({ profile, posts, userId, onPostReact, onPostDelete, onNewPost, privacy, locations, onPrivacy, onProfileSaved, onEnableNotifications, onStopLocations, onLogout }) {
  const [bio, setBio] = useState(profile?.bio || "");
  const [status, setStatus] = useState(profile?.status || "");
  const [saving, setSaving] = useState(false);

  useEffect(() => { setBio(profile?.bio || ""); setStatus(profile?.status || ""); }, [profile]);

  async function saveProfile(e) {
    e.preventDefault();
    setSaving(true);
    const { error } = await supabase.from("profiles").update({ bio: bio.trim() || null, status: status.trim() || null, last_active: new Date().toISOString() }).eq("id", profile.id);
    setSaving(false);
    if (!error) onProfileSaved();
  }

  return (
    <div className="screen">
      <div className="profile-hero"><Avatar profile={profile} size="xl" /><div><span className="eyebrow">YOUR WAVO</span><h1>{profile?.username}</h1><p>@{profile?.username}</p></div></div>

      <section>
        <div className="section-heading"><div><span className="eyebrow">YOUR POSTS</span><h2>What you've shared</h2></div><button className="text-btn" onClick={onNewPost}>New post</button></div>
        {posts.length ? <div className="cards-stack">{posts.map((post) => <PostCard key={post.id} post={post} userId={userId} onReact={onPostReact} onDelete={onPostDelete} />)}</div> : <div className="empty-card"><MessageCircle /><strong>Nothing posted yet</strong><span>Your persistent friend posts will live here.</span></div>}
      </section>
      <details className="profile-settings-menu">
        <summary><div><Settings size={19} /><strong>Settings</strong></div><span>Profile, privacy and notifications</span></summary>
        <div className="settings-stack">
          <WavoWrapped key={userId} userId={userId} />
          <ConsoleLinkSettings userId={userId} />
          <form className="settings-card" onSubmit={saveProfile}><div className="settings-head"><Sparkles /><div><strong>Identity</strong><span>Status, bio and reactions.</span></div></div><label>Status<input value={status} onChange={(e) => setStatus(e.target.value)} placeholder="Gaming, studying, out…" /></label><label>Bio<textarea value={bio} onChange={(e) => setBio(e.target.value)} maxLength={180} placeholder="A sentence about you" /></label><ReactionSettings userId={userId} /><button className="secondary-btn">{saving ? "Saving…" : "Save profile"}</button></form>

          <section className="settings-card"><div className="settings-head"><Shield /><div><strong>Privacy Centre</strong><span>Online status, receipts and requests.</span></div></div>
            {privacy && <>
              <ToggleRow label="Show online status" value={privacy.show_online} onChange={(value) => onPrivacy({ show_online: value })} />
              <ToggleRow label="Read receipts" value={privacy.read_receipts} onChange={(value) => onPrivacy({ read_receipts: value })} />
              <ToggleRow label="Allow friend requests" value={privacy.allow_friend_requests} onChange={(value) => onPrivacy({ allow_friend_requests: value })} />
              <label>Default location sharing<select value={privacy.location_default} onChange={(e) => onPrivacy({ location_default: e.target.value })}><option value="off">Off</option><option value="approximate">Approximate</option><option value="precise">Precise</option></select></label>
            </>}
          </section>

          <section className="settings-card"><div className="settings-head"><MapPin /><div><strong>Location sharing</strong><span>{locations.length ? `${locations.length} active share${locations.length === 1 ? "" : "s"}` : "Nothing is being shared"}</span></div></div>{locations.length > 0 && <button className="danger-soft" onClick={onStopLocations}>Stop all location sharing</button>}</section>
          <section className="settings-card"><div className="settings-head"><Bell /><div><strong>Notifications</strong><span>Message and plan alerts.</span></div></div><button className="secondary-btn" onClick={onEnableNotifications}>Enable notifications</button></section>
        </div>
      </details>
      <button className="logout-button" onClick={onLogout}><LogOut size={18} /> Log out</button>
    </div>
  );
}

function CreateModal({ mode, setMode, spaces, friends, presetSpace, onClose, onCreated, userId }) {
  const [busy, setBusy] = useState(false);
  const [createError, setCreateError] = useState("");
  const [inviteSearch, setInviteSearch] = useState("");
  const [form, setForm] = useState({
    body: "", postVisibility: "friends", postRecipients: [], audience: presetSpace ? "space" : "friends", groupId: presetSpace || spaces[0]?.id || "", title: "", location: "", startsAt: "", notes: "", question: "", option1: "", option2: "", option3: "", activityType: "would_you_rather", items: "", name: "", description: "", emoji: "🌊", spaceInvitees: [],
  });

  async function submit(e) {
    e.preventDefault();
    if (busy) return;
    setCreateError("");
    setBusy(true);
    try {
      if (mode === "post") await createPost(userId, { body: form.body, visibility: form.postVisibility, recipientIds: form.postRecipients });
      if (mode === "wave") await createWave(userId, { body: form.body, audience: form.audience, groupId: form.audience === "space" ? form.groupId : null });
      if (mode === "plan") await createPlan(userId, { groupId: form.groupId, title: form.title, location: form.location, startsAt: new Date(form.startsAt).toISOString(), notes: form.notes });
      if (mode === "poll") await createPoll(userId, { groupId: form.groupId, question: form.question, options: [form.option1, form.option2, form.option3] });
      if (mode === "activity") await createActivity(userId, { groupId: form.groupId, type: form.activityType, title: form.title, items: form.items.split("\n").map((x) => x.trim()).filter(Boolean) });
      if (mode === "space") await createSpace(userId, { name: form.name, description: form.description, emoji: form.emoji, invitees: form.spaceInvitees });
      await onCreated();
      onClose();
    } catch (err) {
      console.error("[wavo] create", err);
      setCreateError(mode === "space" ? (err?.code === "42501" ? "Could not create this Space or invite one of the selected friends. Check your selection and try again." : "Could not create your Space. Please try again.") : GENERIC_ERROR);
    } finally { setBusy(false); }
  }

  const needSpace = ["plan", "poll", "activity"].includes(mode) || (mode === "wave" && form.audience === "space");

  return (
    <Surface panel=".create-modal" onDismiss={onClose} className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="create-modal">
        <div className="modal-grabber" />
        <div className="modal-head"><div><span className="eyebrow">START SOMETHING</span><h2>{mode ? CREATE_TYPES.find((t) => t.id === mode)?.label : "Create"}</h2></div><button className="icon-button" onClick={onClose}><X /></button></div>
        {!mode ? <div className="create-grid">{CREATE_TYPES.map(({ id, label, hint, icon: Icon }) => <button key={id} onClick={() => setMode(id)}><Icon /><div><strong>{label}</strong><span>{hint}</span></div></button>)}</div> : (
          <form className="stack-form create-form" onSubmit={submit}>
            {mode === "post" && <>
              <label>Post<textarea required value={form.body} onChange={(e) => setForm({ ...form, body: e.target.value })} placeholder="What do you want to share?" maxLength={2000} /></label>
              <label>Who can see this?
                <select value={form.postVisibility} onChange={(e) => setForm({ ...form, postVisibility: e.target.value, postRecipients: e.target.value === "friends" ? [] : form.postRecipients })}>
                  <option value="friends">All friends</option>
                  <option value="selected">Choose people</option>
                </select>
              </label>
              {form.postVisibility === "selected" && <div className="post-audience-picker">
                <div className="audience-picker-head"><span>Choose people</span><strong>{form.postRecipients.length} selected</strong></div>
                {friends.length ? <div className="audience-list">{friends.map((friend) => {
                  const selected = form.postRecipients.includes(friend.id);
                  return <button type="button" key={friend.id} className={selected ? "audience-person selected" : "audience-person"} aria-pressed={selected} onClick={() => setForm({ ...form, postRecipients: selected ? form.postRecipients.filter((id) => id !== friend.id) : [...form.postRecipients, friend.id] })}>
                    <Avatar profile={friend} size="sm" />
                    <span>{friend.username}</span>
                    <i className="audience-check">{selected && <Check size={16} />}</i>
                  </button>;
                })}</div> : <div className="form-note">Add a friend first, then you can choose them here.</div>}
              </div>}
              <div className="form-note">Posts stay until you delete them. Only the audience you choose can open them.</div>
            </>}
            {mode === "wave" && <><label>Wave<textarea required value={form.body} onChange={(e) => setForm({ ...form, body: e.target.value })} placeholder="What's happening?" maxLength={500} /></label><label>Send to<select value={form.audience} onChange={(e) => setForm({ ...form, audience: e.target.value })}><option value="friends">Friends</option><option value="space">A Space</option></select></label></>}
            {mode === "plan" && <><label>Plan name<input required value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="Beach, dinner, gaming…" /></label><label>When<input required type="datetime-local" value={form.startsAt} onChange={(e) => setForm({ ...form, startsAt: e.target.value })} /></label><label>Where<input value={form.location} onChange={(e) => setForm({ ...form, location: e.target.value })} placeholder="Optional place" /></label><label>Notes<textarea value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></label></>}
            {mode === "poll" && <><label>Question<input required value={form.question} onChange={(e) => setForm({ ...form, question: e.target.value })} placeholder="Where are we eating?" /></label>{[1, 2, 3].map((n) => <label key={n}>Option {n}<input required={n < 3} value={form[`option${n}`]} onChange={(e) => setForm({ ...form, [`option${n}`]: e.target.value })} /></label>)}</>}
            {mode === "activity" && <><label>Activity<select value={form.activityType} onChange={(e) => setForm({ ...form, activityType: e.target.value })}><option value="would_you_rather">Would You Rather</option><option value="most_likely">Who's Most Likely</option><option value="this_or_that">This or That</option><option value="random_picker">Random Picker</option><option value="bracket">Bracket</option></select></label><label>Title<input required value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="Tonight's chaos" /></label><label>Items<textarea value={form.items} onChange={(e) => setForm({ ...form, items: e.target.value })} placeholder={'One item per line\nPizza\nBurgers\nTacos'} /></label></>}
            {mode === "space" && <><label>Emoji<input className="emoji-input" value={form.emoji} onChange={(e) => setForm({ ...form, emoji: e.target.value })} maxLength={4} /></label><label>Name<input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} maxLength={100} placeholder="Summer Crew" /></label><label>Description<textarea value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="What this Space is for" /></label>
              <div className="post-audience-picker">
                <div className="audience-picker-head"><span>Who do you want to invite?</span><strong>{form.spaceInvitees.length} selected</strong></div>
                {friends.length > 0 ? <><label>Search friends<input value={inviteSearch} onChange={(e) => setInviteSearch(e.target.value)} placeholder="Search username" /></label><div className="audience-list">{friends.filter((f) => (f.username || "").toLowerCase().includes(inviteSearch.trim().toLowerCase())).map((friend) => {
                  const selected = form.spaceInvitees.includes(friend.id);
                  return <button type="button" key={friend.id} className={selected ? "audience-person selected" : "audience-person"} aria-pressed={selected} disabled={!selected && form.spaceInvitees.length >= 100} onClick={() => setForm((prev) => ({ ...prev, spaceInvitees: selected ? prev.spaceInvitees.filter((id) => id !== friend.id) : [...prev.spaceInvitees, friend.id] }))}><Avatar profile={friend} size="sm" /><span>{friend.username}</span><i className="audience-check">{selected && <Check size={16} />}</i></button>;
                })}</div></> : <div className="form-note">No friends yet. You can still create a Space.</div>}
                <div className="form-note">Optional. Friends receive an invitation and choose whether to join.</div>
              </div></>}
            {needSpace && <label>Space<select required value={form.groupId} onChange={(e) => setForm({ ...form, groupId: e.target.value })}><option value="" disabled>Choose a Space</option>{spaces.map((s) => <option key={s.id} value={s.id}>{s.emoji || "🌊"} {s.name}</option>)}</select></label>}
            {needSpace && spaces.length === 0 && <div className="form-note">Create a Space first. Plans, polls and activities belong somewhere instead of floating around loose.</div>}
            {createError && <div className="form-note" role="alert">{createError}</div>}
            <div className="modal-actions"><button type="button" className="text-btn" disabled={busy} onClick={() => { setCreateError(""); setMode(null); }}>Back</button><button className="primary-btn" disabled={busy || (mode === "space" && !form.name.trim()) || (needSpace && !form.groupId) || (mode === "post" && form.postVisibility === "selected" && form.postRecipients.length === 0)}>{busy ? "Creating…" : `Create ${CREATE_TYPES.find((t) => t.id === mode)?.label}`}</button></div>
          </form>
        )}
      </div>
    </Surface>
  );
}

export default function App() {
  const [session, setSession] = useState(null);
  const [booting, setBooting] = useState(true);
  const [tab, setTab] = useState("home");
  const [createMode, setCreateMode] = useState(false);
  const [presetSpace, setPresetSpace] = useState(null);
  const [selectedFriend, setSelectedFriend] = useState(null);
  const [selectedSpace, setSelectedSpace] = useState(null);
  const [messages, setMessages] = useState([]);
  const [messageText, setMessageText] = useState("");
  const [toast, setToast] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [online, setOnline] = useState(() => typeof navigator === "undefined" ? true : navigator.onLine);
  const [chatToolTarget, setChatToolTarget] = useState(null);
  const [undoSend, setUndoSend] = useState(null);

  const userId = session?.user?.id;
  const { view: data, setSaved: setData, commit, current, age, queue } = useOptimisticData(NO_DATA, userId);
  const isMobile = useIsMobileUi();
  const content = useRef(null);

  useEffect(() => {
    const setConnection = () => setOnline(navigator.onLine);
    window.addEventListener("online", setConnection);
    window.addEventListener("offline", setConnection);
    const command = (e) => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setSearchOpen(true); } };
    window.addEventListener("keydown", command);
    registerServiceWorker().catch(() => {});
    supabase.auth.getSession().then(({ data: authData }) => { setSession(authData.session || null); setBooting(false); });
    const { data: authListener } = supabase.auth.onAuthStateChange((event, next) => {
      if (event === "SIGNED_OUT") sessionStorage.removeItem("wavo_support_session");
      setSession(next);
      setBooting(false);
    });
    return () => { authListener.subscription.unsubscribe(); window.removeEventListener("online", setConnection); window.removeEventListener("offline", setConnection); window.removeEventListener("keydown", command); };
  }, []);

  async function refresh() {
    if (!userId) return;
    const startedAt = age.current;
    try {
      const [profile, friends, requests, spaces, privacy, pins, nicknames, invitations] = await Promise.all([
        getProfile(userId), getFriends(userId), getIncomingFriendRequests(userId), getSpaces(userId), getPrivacySettings(userId), getChatPins(userId), getNicknames(userId), getSpaceInvitations(userId),
      ]);
      const [posts, waves, plans, polls, activities, locations] = await Promise.all([
        getPosts(userId, friends), getWaves(), getPlans(userId, spaces), getPolls(), getActivities(), getActiveLocationShares(),
      ]);
      const next = { profile, friends, requests, invitations, spaces, posts, waves, plans, polls, activities, privacy, locations, pins, nicknames };
      // Something was saved while this was being read: it may be missing here.
      if (age.current !== startedAt) return refresh();
      setData(next);
      cacheAppData(userId, next);
    } catch (err) {
      console.error("[wavo] refresh", err);
      const cached = loadCachedAppData(userId);
      if (cached) { setData((prev) => ({ ...prev, ...cached })); setToast("Offline copy loaded"); }
      else setToast(GENERIC_ERROR);
    }
  }

  const latestRefresh = useRef(refresh);
  useEffect(() => { latestRefresh.current = refresh; });

  useEffect(() => {
    if (!userId) return;
    const cached = loadCachedAppData(userId);
    if (cached) setData((prev) => ({ ...prev, ...cached }));
    refresh();
  }, [userId]);

  useEffect(() => {
    if (userId && (tab === "spaces" || tab === "inbox")) refresh();
  }, [userId, tab]);

  useEffect(() => {
    if (!userId || !selectedFriend) { setMessages([]); return; }
    const chatId = [userId, selectedFriend.id].sort().join("_");
    const cacheKey = `dm:${chatId}`;
    const cached = loadCachedMessages(userId, cacheKey);
    setMessages(cached);
    let here = true;
    setMessageText(getDraft(userId, cacheKey));
    markDmRead(userId, selectedFriend.id).catch(() => {});
    // A late answer must not land in another chat that was opened meanwhile.
    const show = (rows) => { if (here) setMessages(rows); };
    const load = () => getDmMessages(userId, selectedFriend.id).then((r) => { show(r.messages); cacheMessages(userId, cacheKey, r.messages); }).catch(() => {});
    load();
    const channel = supabase.channel(`wavo-dm:${chatId}`).on("postgres_changes", { event: "*", schema: "public", table: "messages", filter: `chat_id=eq.${chatId}` }, load).subscribe();
    return () => { here = false; supabase.removeChannel(channel); };
  }, [userId, selectedFriend]);

  useEffect(() => {
    if (!selectedSpace) { if (!selectedFriend) setMessages([]); return; }
    const cacheKey = `space:${selectedSpace.id}`;
    const cached = loadCachedMessages(userId, cacheKey);
    setMessages(cached);
    let here = true;
    setMessageText(getDraft(userId, cacheKey));
    const show = (rows) => { if (here) setMessages(rows); };
    const load = () => getSpaceMessages(selectedSpace.id).then((rows) => { show(rows); cacheMessages(userId, cacheKey, rows); }).catch(() => {});
    load();
    const channel = supabase.channel(`wavo-space:${selectedSpace.id}`).on("postgres_changes", { event: "*", schema: "public", table: "group_messages", filter: `group_id=eq.${selectedSpace.id}` }, load).subscribe();
    return () => { here = false; supabase.removeChannel(channel); };
  }, [selectedSpace, userId]);

  // Premium chat widgets now refresh on navigation instead of polling
  // Supabase every 1.2 seconds. Fire after React has updated the chat view.
  useEffect(() => {
    if (!userId) return;
    window.dispatchEvent(new Event("wavo:conversation-change"));
  }, [userId, selectedFriend?.id, selectedSpace?.id]);

  useEffect(() => {
    if (!userId) return;
    const key = selectedFriend ? `dm:${[userId, selectedFriend.id].sort().join("_")}` : selectedSpace ? `space:${selectedSpace.id}` : null;
    if (key) setDraft(userId, key, messageText);
  }, [messageText, selectedFriend?.id, selectedSpace?.id, userId]);

  useEffect(() => {
    if (!userId || !online) return;
    let cancelled = false;
    (async () => {
      for (const item of getOutbox(userId)) {
        if (cancelled) break;
        try {
          const options = { id: item.id, replyTo: item.replyTo || null };
          const sent = item.kind === "dm" ? await sendDmMessage(userId, item.targetId, item.content, "text", options) : await sendSpaceMessage(item.targetId, userId, item.content, options);
          removeOutboxItem(userId, item.id);
          setMessages((prev) => prev.map((m) => m.id === item.id ? { ...m, ...sent, queued: false } : m));
        } catch { break; }
      }
    })();
    return () => { cancelled = true; };
  }, [userId, online]);

  // Show a tap now, save it, and only then read everything again. If saving
  // fails it goes back to how it was, and you are told.
  const save = useCallback(async (change, job, message = GENERIC_ERROR) => {
    try {
      await commit(change, job);
      return true;
    } catch (err) {
      console.error(`[wavo] ${change.type}`, err);
      setToast(message);
      return false;
    } finally {
      if (!queue.busy) latestRefresh.current();
    }
  }, [commit, queue]);

  const actions = useMemo(() => ({
    openCreate: (mode = null, spaceId = null) => { setPresetSpace(spaceId); setCreateMode(mode || true); },
    openFriend: (friend) => { rememberRecent(userId, "friend", friend.id); setTab("inbox"); setSelectedSpace(null); setSelectedFriend(friend); },
    openSpace: (space) => { rememberRecent(userId, "space", space.id); setTab("spaces"); setSelectedFriend(null); setSelectedSpace(space); },
    openChatTools: (kind, target) => setChatToolTarget({ kind, target }),
    respondInvitation: async (id, accept) => { try { await respondSpaceInvitation(id, accept); await refresh(); setToast(accept ? "Space joined" : "Invitation declined"); } catch (err) { console.error("[wavo] invitation", err); setToast("Could not respond to this invitation. Please refresh and try again."); } },
    respondRequest: async (id, status) => { if (await save({ type: "requestAnswered", id }, () => respondFriendRequest(id, status))) setToast(status === "accepted" ? "Friend added" : "Request updated"); },
    addFriend: async (receiverId) => { await sendFriendRequest(userId, receiverId); setToast("Friend request sent"); },
    rsvp: (planId, response) => save({ type: "rsvp", id: planId, response }, () => setRsvp(userId, planId, response)),
    vote: (poll, optionId) => save({ type: "vote", id: poll.id, option: optionId }, () => votePoll(userId, poll, optionId)),
    react: (waveId, emoji) => save({ type: "waveReaction", id: waveId, emoji }, () => reactToWave(userId, waveId, emoji)),
    reactPost: (postId, emoji) => save({ type: "postReaction", id: postId, emoji: nextReaction(current.current.posts.find((post) => post.id === postId), userId, emoji) }, () => reactToPost(userId, postId, emoji)),
    deletePost: async (postId) => { if (await save({ type: "postDeleted", id: postId }, () => deletePost(userId, postId))) setToast("Post deleted"); },
    shareLocation: async (plan) => {
      if (!navigator.geolocation) return setToast("Location isn't available on this device.");
      navigator.geolocation.getCurrentPosition(async (pos) => {
        try {
          const approximate = data.privacy?.location_default !== "precise";
          await sharePlanLocation(userId, plan.id, { latitude: pos.coords.latitude, longitude: pos.coords.longitude, precisionM: approximate ? Math.max(250, Math.round(pos.coords.accuracy || 250)) : Math.max(10, Math.round(pos.coords.accuracy || 20)), minutes: 60 });
          await refresh();
          setToast("Arrival sharing is on for 1 hour");
        } catch (err) { console.error(err); setToast(GENERIC_ERROR); }
      }, () => setToast("Location permission wasn't granted."), { enableHighAccuracy: data.privacy?.location_default === "precise", timeout: 10000 });
    },
  }), [userId, data.privacy, save]);

  async function sendCurrentMessage(e, replyTo = null) {
    e.preventDefault();
    const content = messageText.trim();
    if (!content) return false;
    const kind = selectedFriend ? "dm" : "space";
    const targetId = selectedFriend?.id || selectedSpace?.id;
    if (!targetId) return false;
    const id = crypto.randomUUID();
    const optimistic = {
      id, sender_id: userId, user_id: userId, content, type: "text",
      created_at: new Date().toISOString(), queued: !online,
      reply_to: replyTo, receiver_id: kind === "dm" ? targetId : undefined,
    };
    setMessageText("");
    setMessages((prev) => [...prev, optimistic]);
    const options = { id, replyTo };
    if (!online) {
      try {
        const queued = queueOutbox(userId, { id, kind, targetId, content, replyTo });
        setUndoSend({ ...queued, tempId: id, offline: true });
        setToast("Message queued for when you're online.");
        return true;
      } catch (error) {
        setMessages((prev) => prev.filter((m) => m.id !== id));
        setMessageText(content);
        setToast(error.message);
        return false;
      }
    }
    try {
      const sent = kind === "dm" ? await sendDmMessage(userId, targetId, content, "text", options) : await sendSpaceMessage(targetId, userId, content, options);
      setMessages((prev) => prev.map((m) => m.id === id ? (sent || optimistic) : m));
      if (sent?.id) {
        setUndoSend({ kind, id: sent.id });
        setTimeout(() => setUndoSend((current) => current?.id === sent.id ? null : current), 5000);
      }
      return true;
    } catch (err) {
      console.error("[wavo] message send", err);
      // Network failures are queued with the same UUID. If the server already
      // saved the message before the timeout, its primary key makes retry safe.
      if (!navigator.onLine || /fetch|network|timeout|connection/i.test(err?.message || "")) {
        try {
          queueOutbox(userId, { id, kind, targetId, content, replyTo });
          setMessages((prev) => prev.map((m) => m.id === id ? { ...m, queued: true } : m));
          setUndoSend({ kind, id, tempId: id, offline: true });
          setToast("Connection interrupted. Message queued.");
          return true;
        } catch (storageError) { setToast(storageError.message); }
      }
      setMessages((prev) => prev.filter((m) => m.id !== id));
      setMessageText(content);
      setToast("Message not sent. Please retry.");
      return false;
    }
  }

  async function undoLastSend() {
    const item = undoSend;
    if (!item) return;
    try {
      if (item.offline) { if (!removeOutboxItem(userId, item.id)) throw new Error("Could not remove queued message"); setMessages((prev) => prev.filter((m) => m.id !== item.tempId)); }
      else { if (item.kind === "dm") await deleteDmMessage(userId, item.id); else await deleteSpaceMessage(userId, item.id); setMessages((prev) => prev.filter((m) => m.id !== item.id)); }
      setUndoSend(null); setToast("Message undone");
    } catch { setToast(GENERIC_ERROR); }
  }

  async function toggleCurrentPin() {
    const current = chatToolTarget; if (!current) return;
    const kind = current.kind === "dm" ? "dm" : "space"; const id = String(current.target.id);
    const pinned = data.pins.some((p) => p.kind === kind && p.target_id === id);
    await setChatPinned(userId, kind, id, !pinned); await refresh(); setToast(pinned ? "Unpinned" : "Pinned");
  }

  async function saveCurrentNickname(value) {
    if (chatToolTarget?.kind !== "dm") return;
    await setNickname(userId, chatToolTarget.target.id, value); await refresh(); setToast("Nickname saved");
  }

  async function scheduleCurrentMessage(content, when) {
    if (chatToolTarget?.kind !== "dm") return;
    await scheduleDmMessage(userId, chatToolTarget.target.id, content, new Date(when).toISOString()); setToast("Message scheduled");
  }

  async function updatePrivacy(patch) {
    await save({ type: "privacy", patch }, () => updatePrivacySettings(userId, patch));
  }

  async function enableNotifications() {
    try {
      const allowed = await ensureNotificationPermission();
      if (!allowed) return setToast("Notifications are still off.");
      await subscribeToPush(userId);
      setToast("Notifications enabled");
    } catch (err) { console.error(err); setToast(GENERIC_ERROR); }
  }

  async function stopLocations() {
    await stopAllLocationSharing(userId);
    await refresh();
    setToast("Location sharing stopped");
  }

  const isDeepView = Boolean((tab === "inbox" && selectedFriend) || (tab === "spaces" && selectedSpace));
  useTabMotion(content, tabIndex(tab), isDeepView);

  if (booting) return <main className="splash"><div className="wavo-mark">W</div><span>Loading Wavo</span></main>;
  if (!session) return <AuthScreen onReady={setSession} />;

  const isSupportSession = typeof window !== "undefined" && sessionStorage.getItem("wavo_support_session") === "1";

  async function endSupportSession() {
    sessionStorage.removeItem("wavo_support_session");
    await supabase.auth.signOut();
  }

  const uxPrefs = getUxPrefs(userId);
  const currentToolPinned = chatToolTarget ? data.pins.some((p) => p.kind === (chatToolTarget.kind === "dm" ? "dm" : "space") && p.target_id === String(chatToolTarget.target.id)) : false;
  const currentToolMuted = chatToolTarget?.kind === "space" ? Boolean(uxPrefs.mutedSpaces?.[chatToolTarget.target.id]) : false;

  const closeRoom = () => { setSelectedFriend(null); setSelectedSpace(null); };
  const chat = { messages, messageText, setMessageText, sendMessage: sendCurrentMessage, userId, actions };
  let room = null;
  if (isDeepView && tab === "inbox") {
    room = <ConversationExperience kind="dm" friend={selectedFriend} {...chat} onBack={closeRoom} onTools={() => actions.openChatTools("dm", selectedFriend)} name={data.nicknames[selectedFriend.id] || selectedFriend.username} Avatar={Avatar} />;
  } else if (isDeepView) {
    room = <SpaceRoom selectedSpace={selectedSpace} {...chat} onBack={closeRoom} plans={data.plans} polls={data.polls} activities={data.activities} />;
  }
  // On a phone the list stays where it is and the chat slides over it, so you
  // can pull it back and see where you are going. A desktop window swaps them.
  const inlineRoom = isMobile ? null : room;
  const banner = <OfflineBanner online={online} queued={getOutbox(userId).length} />;

  return (
    <>
      <main className="app-shell" data-fluid-base={isMobile ? "" : undefined}>
        {banner}
        <WavoWrapped key={"invite-"+userId} userId={userId} announce invitationOnly />
        {!inlineRoom && <Header pendingCount={data.requests.length + (data.invitations || []).length} onBell={() => setTab("inbox")} onSearch={() => setSearchOpen(true)} onCreate={() => actions.openCreate()} />}
        <PullToRefresh onRefresh={refresh}><div className="app-content" ref={content}>
          {tab === "home" && <HomeScreen {...data} userId={userId} actions={actions} />}
          {tab === "spaces" && <SpacesScreen spaces={data.spaces} invitations={data.invitations} friends={data.friends} setSelectedSpace={setSelectedSpace} room={inlineRoom} actions={actions} />}
          {tab === "inbox" && <InboxScreen friends={data.friends} requests={data.requests} invitations={data.invitations} setSelectedFriend={setSelectedFriend} room={inlineRoom} userId={userId} actions={actions} />}
          {tab === "you" && <ProfileScreen profile={data.profile} posts={data.posts.filter((p) => p.author_id === userId)} userId={userId} onPostReact={actions.reactPost} onPostDelete={actions.deletePost} onNewPost={() => actions.openCreate("post")} privacy={data.privacy} locations={data.locations.filter((l) => l.owner_id === userId)} onPrivacy={updatePrivacy} onProfileSaved={refresh} onEnableNotifications={enableNotifications} onStopLocations={stopLocations} onLogout={() => supabase.auth.signOut()} />}
        </div></PullToRefresh>
        {!inlineRoom && <BottomNav tab={tab} setTab={(next) => { setTab(next); closeRoom(); }} />}
      </main>
      <Presence>{isMobile && room && <DeepPage onBack={closeRoom}>
        <div className="app-shell">
          {banner}
          <div className="pull-shell"><div className="app-content">{room}</div></div>
        </div>
      </DeepPage>}</Presence>
      {isSupportSession && (
        <button
          type="button"
          onClick={endSupportSession}
          title="Log out of this support session"
          style={{
            position: "fixed",
            top: "calc(12px + env(safe-area-inset-top))",
            right: "12px",
            zIndex: 2147483000,
            display: "inline-flex",
            alignItems: "center",
            gap: 7,
            minHeight: 38,
            padding: "0 12px",
            border: "1px solid rgba(255,255,255,.16)",
            borderRadius: 999,
            background: "rgba(11,20,35,.94)",
            color: "#fff",
            font: "inherit",
            fontSize: 12,
            fontWeight: 800,
            cursor: "pointer",
            boxShadow: "0 8px 24px rgba(0,0,0,.28)",
            backdropFilter: "blur(12px)",
          }}
        >
          <LogOut size={15} /> Log out
        </button>
      )}
      <Presence>{createMode && <CreateModal mode={createMode === true ? null : createMode} setMode={setCreateMode} spaces={data.spaces} friends={data.friends} presetSpace={presetSpace} onClose={() => { setCreateMode(false); setPresetSpace(null); }} onCreated={refresh} userId={userId} />}</Presence>
      <Onboarding userId={userId} onCreateSpace={() => actions.openCreate("space")} onAddFriend={() => setTab("inbox")} />
      <UniversalSearch open={searchOpen} onClose={() => setSearchOpen(false)} data={data} messages={messages} onOpenFriend={actions.openFriend} onOpenSpace={actions.openSpace} onOpenTab={setTab} />
      <ChatTools open={Boolean(chatToolTarget)} onClose={() => setChatToolTarget(null)} target={chatToolTarget?.target} kind={chatToolTarget?.kind} messages={messages} pinned={currentToolPinned} nickname={chatToolTarget?.kind === "dm" ? data.nicknames[chatToolTarget.target.id] : ""} onTogglePin={toggleCurrentPin} onNickname={saveCurrentNickname} onSchedule={scheduleCurrentMessage} muted={currentToolMuted} onMute={() => { const id = chatToolTarget.target.id; const mutedSpaces = { ...(getUxPrefs(userId).mutedSpaces || {}), [id]: !currentToolMuted }; updateUxPrefs(userId, { mutedSpaces }); setToast(!currentToolMuted ? "Space muted" : "Space unmuted"); }} />
      <Presence>{undoSend && <Surface kind="toast" className="undo-toast" onDismiss={() => setUndoSend(null)}><span>{undoSend.offline ? "Message queued" : "Message sent"}</span><button onClick={undoLastSend}>Undo</button></Surface>}</Presence>
      <CommandPalette friends={data.friends} spaces={data.spaces} onFriend={actions.openFriend} onSpace={actions.openSpace} onTab={(page) => { setTab(page); setSelectedFriend(null); setSelectedSpace(null); }} />
      <Toast message={toast} onClose={() => setToast("")} />
    </>
  );
}

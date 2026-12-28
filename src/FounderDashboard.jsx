import { useEffect, useState } from "react";
import { supabase } from "./supabaseClient";
import { Flame, TrendingUp, TrendingDown, Minus, RefreshCw } from "lucide-react";
import FictionalAccountCreator from "./FictionalAccountCreator";

const PREMIUM_PRICE_AUD = 4.99;
function formatDuration(seconds) {
  if (seconds == null) return "—";
  const whole = Math.round(seconds);
  return `${Math.floor(whole / 60)}m ${whole % 60}s`;
}

function Section({ title, children }) {
  return <div style={{ marginBottom: "1.4rem" }}><h3 style={{ fontSize: "0.8rem", textTransform: "uppercase", letterSpacing: "0.08em", color: "var(--text-faint)", margin: "0 0 0.6rem 0" }}>{title}</h3><div className="stat-grid">{children}</div></div>;
}
function Stat({ num, label, alert }) { return <div className={alert ? "stat-card alert" : "stat-card"}><span className="stat-num">{num ?? 0}</span><span className="stat-label">{label}</span></div>; }

export default function FounderDashboard() {
  const [legacyStats, setLegacyStats] = useState(null);
  const [usage, setUsage] = useState(null);
  const [usageError, setUsageError] = useState("");
  const [err, setErr] = useState("");
  const [loading, setLoading] = useState(true);

  async function load() {
    setLoading(true); setErr(""); setUsageError("");
    const [legacy, enhanced] = await Promise.allSettled([
      supabase.rpc("get_founder_stats"), supabase.rpc("get_founder_usage_metrics"),
    ]);
    if (legacy.status === "rejected" || legacy.value.error) {
      setErr("Founder statistics are unavailable. Please retry.");
      setLegacyStats(null);
    } else setLegacyStats(legacy.value.data);
    if (enhanced.status === "rejected" || enhanced.value.error || !enhanced.value.data) {
      setUsage(null);
      setUsageError("Extended analytics aren't available yet. Existing statistics are shown.");
    } else setUsage(enhanced.value.data);
    setLoading(false);
  }
  useEffect(() => { load(); }, []);
  if (loading) return <div style={{ padding: "2rem", color: "var(--text-faint)" }}>Loading founder stats…</div>;
  if (err) return <div style={{ padding: "2rem", color: "var(--text-faint)" }}>{err} <button onClick={load}>Retry</button></div>;
  if (!legacyStats) return null;
  const stats = { ...legacyStats, ...usage };
  const dau=stats.dau??0,dauYest=stats.dau_yesterday??0,delta=dau-dauYest;
  const conversion=stats.total_users?((stats.premium_users/stats.total_users)*100).toFixed(1):"0.0";
  const revenue=((stats.premium_users??0)*PREMIUM_PRICE_AUD).toFixed(2);
  const history=Array.isArray(stats.dau_history)?stats.dau_history:[]; const maxDau=Math.max(1,...history.map(h=>h.count));
  const DeltaIcon=delta>0?TrendingUp:delta<0?TrendingDown:Minus; const deltaColor=delta>0?"#4ade80":delta<0?"#f87171":"var(--text-faint)";
  const verdict=delta>0?"Wavo is healthier than yesterday 🟢":delta<0?"Wavo is less active than yesterday 🔴":"Wavo is holding steady 🟡";
  return <div>
    <div style={{border:"1px solid var(--coral)",borderRadius:"14px",padding:"1.2rem 1.4rem",marginBottom:"1.4rem",display:"flex",flexWrap:"wrap",alignItems:"center",gap:"1.4rem"}}>
      <div><div style={{display:"flex",alignItems:"baseline",gap:"0.6rem"}}><Flame size={26} color="var(--coral)"/><span style={{fontSize:"2.6rem",fontWeight:800,lineHeight:1}}>{dau}</span><span style={{display:"inline-flex",alignItems:"center",gap:"0.25rem",color:deltaColor,fontWeight:700,fontSize:"0.95rem"}}><DeltaIcon size={16}/>{delta>0?`+${delta}`:delta} vs yesterday</span></div><div style={{color:"var(--text-faint)",marginTop:"0.2rem"}}>Real Daily Active Users</div><div style={{marginTop:"0.5rem",fontWeight:600}}>{verdict}</div></div>
      <div style={{marginLeft:"auto",textAlign:"right"}}><div style={{display:"flex",alignItems:"flex-end",gap:"3px",height:"48px"}} title="Real daily active users, last 14 days">{history.map(h=><div key={h.day} title={`${h.day}: ${h.count}`} style={{width:"10px",height:`${Math.max(3,(h.count/maxDau)*48)}px`,borderRadius:"3px 3px 0 0",background:h.count>0?"var(--coral)":"rgba(255,255,255,0.12)"}}/>)}</div><div style={{color:"var(--text-faint)",fontSize:"0.72rem",marginTop:"0.3rem"}}>last 14 days</div></div>
      <button onClick={load} title="Refresh stats" style={{background:"none",border:"1px solid rgba(255,255,255,0.15)",borderRadius:"8px",color:"var(--text-faint)",padding:"0.4rem 0.55rem",cursor:"pointer"}}><RefreshCw size={15}/></button>
    </div>
    {usageError && <p role="status" style={{ color: "var(--text-faint)" }}>{usageError}</p>}
    <Section title="📈 Activity">
      <Stat num={dau} label="Daily active"/><Stat num={stats.wau} label="Weekly active"/>
      <Stat num={stats.mau} label="Monthly active"/><Stat num={stats.new_users_today} label="New users today"/>
      <Stat num={stats.new_users_week} label="New users (7d)"/><Stat num={usage?.new_users_month ?? "—"} label="New users (30d)"/>
      <Stat num={stats.total_users} label="Real users"/><Stat num={stats.internal_users} label="Internal/test excluded"/>
    </Section>
    <Section title="💬 Messaging">
      <Stat num={stats.messages_today} label="Messages today"/><Stat num={stats.messages_yesterday} label="Messages yesterday"/>
      <Stat num={usage?.messages_week ?? stats.messages_week} label="Messages (7d)"/>
      <Stat num={usage?.messages_month ?? "—"} label="Messages (30d)"/>
      <Stat num={stats.senders_today} label="People who sent today"/><Stat num={stats.total_messages} label="All retained messages"/>
      <Stat num={usage?.activated_users ?? "—"} label="Users who messaged someone"/>
      <Stat num={usage?.first_message_percent == null ? "—" : `${usage.first_message_percent}%`} label="First-message rate"/>
    </Section>
    <p style={{ color: "var(--text-faint)", fontSize: "0.78rem", marginTop: "-0.8rem" }}>
      First-message rate uses retained outgoing direct and group messages, excluding Notes to Self and deleted messages.
    </p>
    <Section title="👥 Groups"><Stat num={stats.groups_total} label="Groups created"/><Stat num={stats.active_groups_7d} label="Active groups (7d)"/><Stat num={stats.plans_week} label="Plans created (7d)"/><Stat num={stats.games_week} label="Games played (7d)"/></Section>
    <Section title="🚪 Retention">
      <Stat num={usage?.returning_today ?? "—"} label="Returning today"/>
      <Stat num={usage?.returning_week ?? "—"} label="Returning users (7d)"/>
      <Stat num={usage?.returning_month ?? "—"} label="Returning users (30d)"/>
      <Stat num={formatDuration(usage?.avg_session_seconds)} label="Average opted-in session (30d)"/>
    </Section>
    <p style={{ color: "var(--text-faint)", fontSize: "0.78rem", marginTop: "-0.8rem" }}>
      Returning users have recorded activity on a day after signup. Session duration estimates completed, visible visits on supported clients only.
      {usage && usage.avg_session_seconds == null ? " Waiting for at least five distinct contributors in a day to protect privacy." : ""}
    </p>
    <Section title="⭐ Premium"><Stat num={stats.premium_users} label="Real Premium users"/><Stat num={`${conversion}%`} label="Conversion rate"/><Stat num={`$${revenue}`} label={`Est. real revenue (@ $${PREMIUM_PRICE_AUD} AUD)`}/></Section>
    <FictionalAccountCreator/>
    <p style={{color:"var(--text-faint)",fontSize:"0.78rem"}}>Internal/test and fictional accounts are excluded. Activity uses existing daily and message metadata; all periods use Perth time. Session duration is opt-in and aggregate-only.</p>
  </div>;
}

import { useState } from "react";
import { ExternalLink, Monitor, RefreshCw, Smartphone, Tablet } from "lucide-react";

const devices = {
  phone: { label: "Phone", width: 390, height: 844, Icon: Smartphone },
  tablet: { label: "Tablet", width: 768, height: 1024, Icon: Tablet },
  desktop: { label: "Desktop", width: 1440, height: 900, Icon: Monitor },
};
const routes = [
  ["/", "Home / sign in"],
  ["/chats", "Chats"],
  ["/profile", "Profile"],
  ["/waves", "Waves"],
  ["/support", "Support"],
];
function qaOrigin() {
  try {
    const url = new URL(import.meta.env.VITE_QA_PREVIEW_ORIGIN || "");
    const host = url.hostname.toLowerCase();
    if (url.protocol !== "https:" || url.username || url.password ||
        url.pathname !== "/" || url.search || url.hash ||
        url.origin === window.location.origin ||
        ["wavo.lol", "wavowaves.lol"].some(domain => host === domain || host.endsWith("." + domain))) return "";
    return url.origin;
  } catch { return ""; }
}

export default function AdminQaPreview() {
  const [device, setDevice] = useState("phone");
  const [route, setRoute] = useState("/");
  const [launch, setLaunch] = useState(null);
  const [revision, setRevision] = useState(0);
  const origin = qaOrigin();
  const { width, height } = devices[device];
  const url = origin ? new URL(route, origin).href : "";
  const button = { padding: "8px 12px", borderRadius: 8, cursor: "pointer", display: "inline-flex", alignItems: "center", gap: 6 };
  return (
    <section className="admin-card" aria-label="Interactive QA user preview" style={{padding: 18, minWidth: 0}}>
      <h2>Interactive user preview</h2>
      <p>Open the real Wavo web app in an isolated QA deployment. Use synthetic test accounts to reproduce plan, onboarding and layout bugs. This never signs you into a customer's account.</p>
      {!origin ? (
        <div role="status" style={{padding: 14, border: "1px solid currentColor", borderRadius: 8}}>
          <strong>QA environment not configured</strong>
          <p>Set VITE_QA_PREVIEW_ORIGIN to a dedicated HTTPS QA site backed by a separate test database. Production Wavo URLs cannot be embedded here. See docs/admin-qa-preview.md.</p>
        </div>
      ) : (
        <>
          <p style={{fontSize: 13}}>QA environment: <code>{origin}</code> · Test accounts only. Never enter production credentials.</p>
          <div style={{display:"flex", flexWrap:"wrap", alignItems:"center", gap:8, marginBottom:12}}>
            {Object.entries(devices).map(([key, d]) => {
              const Icon = d.Icon;
              return <button key={key} type="button" style={{...button, fontWeight: device === key ? 700 : 400}} aria-pressed={device === key} onClick={() => setDevice(key)}><Icon size={16}/>{d.label}</button>;
            })}
            <label>Start page <select value={route} onChange={e => setRoute(e.target.value)}>{routes.map(([path,label]) => <option key={path} value={path}>{label}</option>)}</select></label>
            <button type="button" style={button} onClick={() => {setLaunch(url);setRevision(n => n+1);}}>Open page</button>
            <button type="button" style={button} disabled={!launch} onClick={() => setRevision(n => n+1)}><RefreshCw size={16}/>Restart page</button>
            <a href={url} target="_blank" rel="noopener noreferrer" style={button}><ExternalLink size={16}/>Open QA in new tab</a>
            {launch && <button type="button" style={button} onClick={() => setLaunch(null)}>Close preview</button>}
          </div>
          <div style={{fontSize:12, marginBottom:8}}>{width} × {height} CSS pixels · Actual viewport, scroll horizontally for larger screens.</div>
          {launch ? (
            <div style={{overflow:"auto", maxHeight:"80vh", border:"1px solid #777", borderRadius:8, background:"#18181b"}}>
              <iframe key={revision} title="Wavo isolated QA browser" src={launch}
                sandbox="allow-scripts allow-same-origin allow-forms"
                allow="camera 'none'; microphone 'none'; geolocation 'none'; payment 'none'; clipboard-read 'none'; clipboard-write 'none'"
                referrerPolicy="no-referrer"
                style={{display:"block", width, height, maxWidth:"none", border:0, background:"#fff"}} />
            </div>
          ) : <p>Select a starting page and press Open page to begin.</p>}
          <p style={{fontSize:12}}>Click and navigate normally inside QA. Device presets emulate viewport size only; use real devices for native APIs, user-agent and keyboard behavior. Restart returns to the selected starting page, not a fresh test account. Use the QA app's sign-out to switch test users.</p>
        </>
      )}
    </section>
  );
}

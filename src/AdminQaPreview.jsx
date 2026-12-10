import { useState } from "react";
import { Monitor, RefreshCw, Smartphone, Tablet, Lock } from "lucide-react";

const devices = {
 phone: {label:"Phone",width:390,height:844,Icon:Smartphone},
 tablet: {label:"Tablet",width:768,height:1024,Icon:Tablet},
 desktop: {label:"Desktop",width:1440,height:900,Icon:Monitor}
};
export default function AdminQaPreview() {
 const [device,setDevice]=useState("phone");
 const [persona,setPersona]=useState("free");
 const [revision,setRevision]=useState(0);
 const {width,height}=devices[device];
 const button={padding:"8px 12px",borderRadius:8,display:"inline-flex",alignItems:"center",gap:6,cursor:"pointer"};
 return <section className="admin-card" aria-label="Read-only interactive QA" style={{padding:18,minWidth:0}}>
   <h2>Interactive user preview</h2>
   <p><Lock size={14}/> Read-only simulated session · real core WavoX screens · fictional data only.</p>
   <div style={{display:"flex",flexWrap:"wrap",gap:8,alignItems:"center",marginBottom:12}}>
     {Object.entries(devices).map(([id,d])=>{const Icon=d.Icon;return <button key={id} type="button" aria-pressed={device===id} style={{...button,fontWeight:device===id?700:400}} onClick={()=>setDevice(id)}><Icon size={16}/>{d.label}</button>;})}
     <label>Test profile <select value={persona} onChange={e=>setPersona(e.target.value)}>{["free","plus","pro","black"].map(p=><option key={p} value={p}>{p.toUpperCase()}</option>)}</select></label>
     <button type="button" style={button} onClick={()=>setRevision(n=>n+1)}><RefreshCw size={16}/>Reset session</button>
   </div>
   <p style={{fontSize:12}}>{width} × {height} CSS pixels · Scroll horizontally for larger viewports.</p>
   <div style={{overflow:"auto",maxHeight:"80vh",border:"1px solid #777",borderRadius:8,background:"#18181b"}}>
     <iframe key={persona+":"+revision} title="WavoX read-only QA session" src={"/qa-preview/index.html?persona="+persona}
       sandbox="allow-scripts allow-forms"
       allow="camera 'none'; microphone 'none'; geolocation 'none'; payment 'none'; clipboard-read 'none'; clipboard-write 'none'"
       referrerPolicy="no-referrer" style={{display:"block",width,height,maxWidth:"none",border:0,background:"#fff"}}/>
   </div>
   <p style={{fontSize:12}}>Open conversations, browse groups and inspect settings. Typing in the chat composer is local only. Sending, saving and backend changes are blocked. Native features, live network services and separate enhancement overlays are not reproduced.</p>
 </section>;
}

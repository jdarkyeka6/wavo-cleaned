import { useEffect, useMemo, useRef, useState } from "react";
import {
  File as FileIcon,
  FileText,
  Image as ImageIcon,
  Images,
  Mic,
  Plus,
  Search,
  Send,
  Square,
  X,
} from "lucide-react";
import { supabase } from "./supabaseClient";
import VoiceNote from "./VoiceNote";
import {
  DRIVE_HARD_MAX_BYTES,
  deleteDriveAttachment,
  uploadDriveAttachment,
} from "./driveUploads";
import {
  MAX_MS,
  formatDuration,
  useVoiceRecorder,
  voiceSupported,
} from "./useVoiceRecorder";
import "./restored-chat.css";

const GIPHY_API_KEY = import.meta.env.VITE_GIPHY_API_KEY;
const TIDETRACTS_URL = import.meta.env.VITE_TIDETRACTS_URL || "https://tidetracts.lol";
const MAX_SUPABASE_FILE_BYTES = 25 * 1024 * 1024;

function safeFileName(name) {
  return String(name || "attachment").replace(/[^\w.-]/g, "_");
}

function uniquePart() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  return `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function parseContract(message) {
  if (message?.type !== "contract") return null;
  try {
    const parsed = JSON.parse(message.content || "{}");
    if (parsed?.v !== 1 || typeof parsed?.url !== "string") return null;
    const url = new URL(parsed.url);
    if (url.protocol !== "https:") return null;
    return {
      title: String(parsed.title || "TideTracts contract").slice(0, 160),
      url: url.toString(),
    };
  } catch {
    return null;
  }
}

async function safetyCheckImage(imageUrl) {
  const { data, error } = await supabase.functions.invoke("moderate-content", {
    body: { imageUrl },
  });
  if (error) throw new Error("Wavo couldn't safety-check this image. Try again.");
  if (data?.allowed === false) throw new Error("This image can't be shared on Wavo.");
}

// Google Drive attachments are private by default. A link alone is never enough:
// this request is authenticated and the server checks chat participation.
function PrivateDriveFile({ message }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function download() {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const { data } = await supabase.auth.getSession();
      const token = data?.session?.access_token;
      if (!token) throw new Error("Sign in to download this attachment.");
      const response = await fetch(message.content, {
        headers: { Authorization: `Bearer ${token}` },
        cache: "no-store",
      });
      if (!response.ok) throw new Error("Attachment unavailable or you no longer have access.");
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = message.file_name || "attachment";
      link.rel = "noreferrer";
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 60000);
    } catch (downloadError) {
      setError(downloadError?.message || "Could not download attachment.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <button
        type="button"
        className="chat-file-link"
        onClick={download}
        disabled={busy}
        style={{ cursor: busy ? "wait" : "pointer", textAlign: "left", fontFamily: "inherit" }}
      >
        <span className="chat-file-icon"><FileIcon size={18} /></span>
        <span className="chat-file-copy">
          <strong>{message.file_name || "Attachment"}</strong>
          <small>{busy ? "Downloading securely…" : "Tap to download securely"}</small>
        </span>
      </button>
      {error && <small role="alert">{error}</small>}
    </>
  );
}

export function MessageContent({ message, mine = false }) {
  if (message?.deleted_at) return <p>Message deleted</p>;

  const contract = parseContract(message);
  if (contract) {
    return (
      <a className="tidetracts-message" href={contract.url} target="_blank" rel="noreferrer">
        <span className="tidetracts-message-icon"><FileText size={21} /></span>
        <span className="tidetracts-message-copy">
          <small>TideTracts · Contract</small>
          <strong>{contract.title}</strong>
          <span>Review & sign →</span>
        </span>
      </a>
    );
  }

  if (message?.type === "audio") {
    return (
      <VoiceNote
        src={message.content}
        durationMs={message.duration_ms}
        messageId={message.id}
        mine={mine}
      />
    );
  }

  if (message?.type === "image") {
    return <img className="chat-shared-image" src={message.content} alt="Shared" loading="lazy" />;
  }

  if (message?.type === "file" && String(message.content || "").startsWith("/api/private-drive-file?id=")) {
    return <PrivateDriveFile message={message} />;
  }

  if (message?.type === "file") {
    return (
      <a
        className="chat-file-link"
        href={message.content}
        target="_blank"
        rel="noreferrer"
        download={message.file_name || undefined}
      >
        <span className="chat-file-icon"><FileIcon size={18} /></span>
        <span className="chat-file-copy">
          <strong>{message.file_name || "Attachment"}</strong>
          <small>Tap to open</small>
        </span>
      </a>
    );
  }

  const content = String(message?.content || "");
  const parts = content.split(/(https?:\/\/[^\s<>"']+)/gi);
  const links = [];
  const rendered = parts.map((part, index) => {
    if (index % 2 === 0) return part;
    const href = part.replace(/[.,!?;:)\]]+$/, "");
    try {
      const url = new URL(href);
      if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) return part;
      if (!links.some((link) => link.href === url.href)) links.push(url);
      return <span key={index}><a href={url.href} target="_blank" rel="noopener noreferrer" style={{color:"inherit",textDecoration:"underline",overflowWrap:"anywhere"}}>{href}</a>{part.slice(href.length)}</span>;
    } catch { return part; }
  });
  if (!links.length) return <p>{content}</p>;
  return <div style={{minWidth:0,overflowWrap:"anywhere"}}>
    <p>{rendered}</p>
    {links.slice(0, 3).map((url) => <a key={url.href} href={url.href} target="_blank" rel="noopener noreferrer"
      style={{display:"flex",alignItems:"center",gap:10,padding:10,marginTop:8,border:"1px solid currentColor",borderRadius:12,color:"inherit",textDecoration:"none",maxWidth:320}}>
      <span aria-hidden="true" style={{fontSize:24}}>🔗</span>
      <span style={{minWidth:0,flex:1,display:"grid",gap:3}}>
        <strong style={{overflowWrap:"anywhere"}}>{url.hostname}</strong>
        <small style={{overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>{url.pathname === "/" ? "Website" : url.pathname}</small>
        <small>Open website ↗</small>
      </span>
    </a>)}
  </div>;
}

export function ChatComposer({ userId, friend = null, space = null, value, onChange, onSubmit, replyTo = null, onCancelReply }) {
  const mediaInputRef = useRef(null);
  const fileInputRef = useRef(null);
  const voice = useVoiceRecorder();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [toolsOpen, setToolsOpen] = useState(false);
  const [gifOpen, setGifOpen] = useState(false);
  const [gifQuery, setGifQuery] = useState("");
  const [gifs, setGifs] = useState([]);
  const [gifBusy, setGifBusy] = useState(false);
  const [droppedFiles, setDroppedFiles] = useState([]);

  const previews = useMemo(() => droppedFiles.map((file) => ({
    file,
    url: file.type.startsWith("image/") ? URL.createObjectURL(file) : null,
  })), [droppedFiles]);
  useEffect(() => () => previews.forEach((entry) => { if (entry.url) URL.revokeObjectURL(entry.url); }), [previews]);

  useEffect(() => {
    const onDrop = ({ detail }) => {
      if (!detail || detail.kind !== (friend ? "dm" : "space") || detail.targetId !== (friend?.id || space?.id)) return;
      setDroppedFiles((current) => [...current, ...detail.files].slice(0, 20));
      setError("");
    };
    window.addEventListener("wavo:chat-drop", onDrop);
    return () => window.removeEventListener("wavo:chat-drop", onDrop);
  }, [friend?.id, space?.id]);

  function pasteImages(event) {
    const clipboard = event.clipboardData;
    const files = Array.from(clipboard?.files || []).filter((file) => file.type.startsWith("image/"));
    const images = files.length ? files : Array.from(clipboard?.items || [])
      .filter((item) => item.kind === "file" && item.type.startsWith("image/"))
      .map((item) => item.getAsFile()).filter(Boolean);
    if (!images.length) return;
    event.preventDefault();
    if (busy) { setError("Please finish the current upload first."); return; }
    const valid = images.filter((file) => file.size > 0 && file.size <= MAX_SUPABASE_FILE_BYTES);
    const remaining = Math.max(0, 20 - droppedFiles.length);
    const accepted = valid.slice(0, remaining).map((file) => {
      if (file.name) return file;
      const extension = file.type.split("/")[1]?.split("+")[0] || "png";
      return new File([file], "clipboard-" + Date.now() + "." + extension, { type: file.type });
    });
    if (accepted.length) {
      setDroppedFiles((current) => [...current, ...accepted].slice(0, 20));
      setToolsOpen(false);
    }
    setError(valid.length !== images.length ? "Images must be non-empty and no larger than 25 MB." :
      valid.length > remaining ? "You can attach up to 20 files at once." : "");
  }

  async function sendDroppedFiles() {
    if (busy || !droppedFiles.length) return;
    setBusy(true);
    setError("");
    try {
      for (const file of droppedFiles) {
        const type = file.type.startsWith("image/") ? "image" : "file";
        if (type === "image" && file.size > MAX_SUPABASE_FILE_BYTES) throw new Error("Images are limited to 25 MB.");
        if (type === "file" && file.size > DRIVE_HARD_MAX_BYTES) throw new Error("Files are limited to 500 MB.");
        await uploadBlob(file, file.name, type);
        setDroppedFiles((current) => current.filter((item) => item !== file));
      }
    } catch (err) {
      setError(err?.message || "Couldn't send attachment.");
    } finally {
      setBusy(false);
    }
  }

  const chatId = useMemo(
    () => (friend && userId ? [userId, friend.id].sort().join("_") : null),
    [friend, userId]
  );

  const targetName = friend?.username || space?.name || "chat";

  async function insertMedia(content, type, fileName = null, durationMs = null) {
    if (!userId) throw new Error("You're not signed in.");

    if (friend) {
      const { error: insertError } = await supabase.from("messages").insert({
        chat_id: chatId,
        sender_id: userId,
        receiver_id: friend.id,
        content,
        type,
        is_read: false,
        file_name: fileName,
        duration_ms: durationMs,
      });
      if (insertError) throw insertError;
      return;
    }

    if (space) {
      const { error: insertError } = await supabase.from("group_messages").insert({
        group_id: space.id,
        user_id: userId,
        sender_id: userId,
        content,
        type,
        file_name: fileName,
        duration_ms: durationMs,
      });
      if (insertError) throw insertError;
      return;
    }

    throw new Error("No conversation selected.");
  }

  async function uploadBlob(blob, fileName, type, durationMs = null) {
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      throw new Error("Attachments need an internet connection.");
    }

    if (type === "file") {
      try {
        const stored = await uploadDriveAttachment(blob);
        try {
          await insertMedia(stored.url, "file", fileName, durationMs);
        } catch (insertError) {
          await deleteDriveAttachment(stored.fileId).catch(() => {});
          throw insertError;
        }
        return;
      } catch (driveError) {
        // Fail closed: private file uploads must not fall back to the public
        // 'chat-files' bucket when Google Drive is unavailable.
        throw driveError;
      }
    }

    const folder = friend ? chatId : `group_${space.id}`;
    const path = `${folder}/${uniquePart()}-${safeFileName(fileName)}`;
    const { error: uploadError } = await supabase.storage
      .from("chat-files")
      .upload(path, blob, {
        contentType: blob.type || undefined,
        upsert: false,
      });
    if (uploadError) throw uploadError;

    const { data: publicData } = supabase.storage.from("chat-files").getPublicUrl(path);
    if (!publicData?.publicUrl) {
      await supabase.storage.from("chat-files").remove([path]).catch(() => {});
      throw new Error("Couldn't create an attachment URL.");
    }

    if (type === "image") {
      try {
        await safetyCheckImage(publicData.publicUrl);
      } catch (moderationError) {
        await supabase.storage.from("chat-files").remove([path]).catch(() => {});
        throw moderationError;
      }
    }

    await insertMedia(
      publicData.publicUrl,
      type,
      type === "file" ? fileName : null,
      durationMs
    );
  }

  async function chooseFile(event) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    const type = file.type.startsWith("image/") ? "image" : "file";
    if (type === "image" && file.size > MAX_SUPABASE_FILE_BYTES) {
      setError("Images are currently limited to 25 MB.");
      return;
    }
    if (type === "file" && file.size > DRIVE_HARD_MAX_BYTES) {
      setError("Wavo files top out at 500 MB.");
      return;
    }

    setToolsOpen(false);
    setBusy(true);
    setError("");
    try {
      await uploadBlob(file, file.name, type);
    } catch (err) {
      console.error("[wavo] attachment", err);
      setError(err?.message || "Couldn't send that attachment.");
    } finally {
      setBusy(false);
    }
  }

  async function loadGifs(term = gifQuery) {
    setError("");
    if (!GIPHY_API_KEY) {
      setError("GIF search isn't configured on this build.");
      return;
    }

    setGifBusy(true);
    try {
      const q = term.trim();
      const endpoint = q ? "search" : "trending";
      const params = new URLSearchParams({
        api_key: GIPHY_API_KEY,
        limit: "24",
        rating: "pg-13",
      });
      if (q) params.set("q", q);
      const response = await fetch(`https://api.giphy.com/v1/gifs/${endpoint}?${params}`);
      if (!response.ok) throw new Error("GIF search failed.");
      const body = await response.json();
      setGifs(body.data || []);
    } catch (err) {
      console.error("[wavo] gif search", err);
      setError("Couldn't load GIFs.");
    } finally {
      setGifBusy(false);
    }
  }

  async function openGifPicker() {
    setToolsOpen(false);
    setGifOpen(true);
    if (!gifs.length) await loadGifs("");
  }

  function openTideTracts() {
    if (!friend && !space) {
      setError("Open a chat before creating a contract.");
      return;
    }
    const url = new URL("/new", TIDETRACTS_URL);
    url.searchParams.set("wavo_kind", friend ? "dm" : "space");
    url.searchParams.set("wavo_id", friend?.id || space?.id);
    url.searchParams.set("wavo_name", friend?.username || space?.name || "Wavo");
    setToolsOpen(false);
    window.open(url.toString(), "_blank", "noopener,noreferrer");
  }

  async function sendGif(gif) {
    const url = gif?.images?.fixed_height?.url || gif?.images?.original?.url;
    if (!url) return;
    setBusy(true);
    setError("");
    try {
      await safetyCheckImage(url);
      await insertMedia(url, "image");
      setGifOpen(false);
      setGifQuery("");
    } catch (err) {
      console.error("[wavo] gif send", err);
      setError(err?.message || "Couldn't send that GIF.");
    } finally {
      setBusy(false);
    }
  }

  async function startVoice() {
    setToolsOpen(false);
    setError("");
    if (!voiceSupported()) {
      setError("Voice recording isn't available on this device.");
      return;
    }
    await voice.start();
  }

  async function sendVoice() {
    if (!voice.clip) return;
    setBusy(true);
    setError("");
    try {
      await uploadBlob(
        voice.clip.blob,
        `voice.${voice.clip.ext}`,
        "audio",
        voice.clip.ms
      );
      voice.reset();
    } catch (err) {
      console.error("[wavo] voice note", err);
      setError(err?.message || "Couldn't send that voice note.");
    } finally {
      setBusy(false);
    }
  }

  if (voice.recording) {
    return (
      <div className="restored-composer-wrap">
        <div className="voice-record-bar" role="group" aria-label="Recording voice note">
          <button type="button" className="composer-tool danger" onClick={voice.cancel} aria-label="Cancel recording"><X size={19} /></button>
          <span className="voice-record-dot" />
          <strong>{formatDuration(Math.min(voice.elapsed, MAX_MS))}</strong>
          <span className="voice-record-label">Recording</span>
          <button type="button" className="composer-send" onClick={voice.stop} aria-label="Stop recording"><Square size={15} /></button>
        </div>
        {(voice.error || error) && <div className="composer-error">{voice.error || error}</div>}
      </div>
    );
  }

  if (voice.clip) {
    return (
      <div className="restored-composer-wrap">
        <div className="voice-preview-bar">
          <button type="button" className="composer-tool danger" onClick={voice.cancel} aria-label="Discard voice note"><X size={19} /></button>
          <VoiceNote src={voice.clip.url} durationMs={voice.clip.ms} messageId="draft-voice" mine />
          <button type="button" className="composer-send" onClick={sendVoice} disabled={busy} aria-label="Send voice note"><Send size={18} /></button>
        </div>
        {(voice.error || error) && <div className="composer-error">{voice.error || error}</div>}
      </div>
    );
  }

  return (
    <div className="restored-composer-wrap">
      {replyTo && <div className="wavo-reply-preview"><span>Replying to: {String(replyTo.content || "Attachment").slice(0, 100)}</span><button type="button" onClick={onCancelReply} aria-label="Cancel reply"><X size={16}/></button></div>}
      {droppedFiles.length > 0 && <div className="wavo-file-preview" role="region" aria-label="Files ready to send">
        <div className="wavo-file-preview-head"><strong>{droppedFiles.length} file(s) ready</strong><button type="button" onClick={() => setDroppedFiles([])} disabled={busy}>Clear</button></div>
        <div className="wavo-file-preview-items">{previews.map(({ file, url }, index) => <div key={index}>
          {url ? <img src={url} alt={file.name}/> : <FileIcon size={22}/>}
          <span title={file.name}>{file.name}</span>
        </div>)}</div>
        <button type="button" className="wavo-file-send" onClick={sendDroppedFiles} disabled={busy}>{busy ? "Uploading…" : "Send files"}</button>
      </div>}
      {toolsOpen && (
        <section className="composer-plus-menu" aria-label="Add to chat">
          <div className="composer-plus-head"><strong>Add to chat</strong><button type="button" onClick={() => setToolsOpen(false)} aria-label="Close add menu"><X size={17} /></button></div>
          <div className="composer-plus-grid">
            <button type="button" onClick={() => mediaInputRef.current?.click()} disabled={busy}><span className="plus-tile-icon"><Images size={20} /></span><span><strong>Photo or video</strong><small>Share from this device</small></span></button>
            <button type="button" onClick={() => fileInputRef.current?.click()} disabled={busy}><span className="plus-tile-icon"><FileIcon size={20} /></span><span><strong>File</strong><small>Up to 500 MB on Pro</small></span></button>
            <button type="button" onClick={openGifPicker} disabled={busy}><span className="plus-tile-icon"><ImageIcon size={20} /></span><span><strong>GIF</strong><small>Search GIPHY</small></span></button>
            <button type="button" className="tidetracts-plus-tile" onClick={openTideTracts} disabled={busy}><span className="plus-tile-icon"><FileText size={20} /></span><span><strong>TideTracts</strong><small>Create a contract to sign</small></span></button>
          </div>
        </section>
      )}

      {gifOpen && (
        <section className="gif-picker" aria-label="GIF picker">
          <div className="gif-picker-head">
            <form onSubmit={(e) => { e.preventDefault(); loadGifs(); }}>
              <Search size={17} />
              <input value={gifQuery} onChange={(e) => setGifQuery(e.target.value)} placeholder="Search GIFs" autoFocus />
            </form>
            <button type="button" onClick={() => setGifOpen(false)} aria-label="Close GIFs"><X size={19} /></button>
          </div>
          <div className="gif-grid">
            {gifBusy && <div className="gif-status">Loading GIFs…</div>}
            {!gifBusy && gifs.map((gif) => {
              const preview = gif?.images?.fixed_width_small?.url || gif?.images?.fixed_height_small?.url || gif?.images?.original?.url;
              return <button type="button" key={gif.id} onClick={() => sendGif(gif)} disabled={busy}><img src={preview} alt={gif.title || "GIF"} loading="lazy" /></button>;
            })}
            {!gifBusy && !gifs.length && <div className="gif-status">No GIFs found.</div>}
          </div>
          <small className="gif-credit">Powered by GIPHY</small>
        </section>
      )}

      <form className="composer dm-composer restored-composer" onPaste={pasteImages} onSubmit={(event) => { setToolsOpen(false); onSubmit(event); }}>
        <input ref={mediaInputRef} className="attachment-input" type="file" onChange={chooseFile} accept="image/*,video/*" />
        <input ref={fileInputRef} className="attachment-input" type="file" onChange={chooseFile} accept=".pdf,.txt,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.zip" />
        <button type="button" className={`composer-tool plus-trigger ${toolsOpen ? "open" : ""}`} onClick={() => { setGifOpen(false); setToolsOpen((open) => !open); }} disabled={busy} aria-label="Add to chat"><Plus size={21} /></button>
        <input value={value} onChange={(e) => onChange(e.target.value)} placeholder={`Message ${targetName}`} />
        {value?.trim() ? (
          <button className="composer-send" type="submit" disabled={busy} aria-label="Send message"><Send size={18} /></button>
        ) : (
          <button type="button" className="composer-send mic-send" onClick={startVoice} disabled={busy} aria-label="Record voice note"><Mic size={19} /></button>
        )}
      </form>
      {(voice.error || error) && <div className="composer-error">{voice.error || error}</div>}
    </div>
  );
}

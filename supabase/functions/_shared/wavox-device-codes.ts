const alphabet = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
const hex = (b: Uint8Array) => Array.from(b,x=>x.toString(16).padStart(2,"0")).join("");
export function randomCodes() {
  const device = hex(crypto.getRandomValues(new Uint8Array(32)));
  let user = "";
  // 32-symbol alphabet: each masked byte maps uniformly to a symbol.
  for (const b of crypto.getRandomValues(new Uint8Array(8))) user += alphabet[b & 31];
  return {device, user, formatted: user.slice(0,4)+"-"+user.slice(4)};
}
export function normalizeUserCode(value: unknown) {
  if (typeof value !== "string") return null;
  const s = value.trim().toUpperCase();
  if (!/^[2-9A-HJ-NP-Z]{4}-?[2-9A-HJ-NP-Z]{4}$/.test(s)) return null;
  return s.replace("-","");
}
// Returns the address to rate-limit on, or null if it is not a valid IP.
// One IPv6 customer normally controls a whole /64, so limit the /64, not each address.
export function rateLimitIp(value: unknown) {
  if (typeof value !== "string") return null;
  const ip = value.trim().toLowerCase();
  const v4 = (s: string) => /^\d{1,3}(\.\d{1,3}){3}$/.test(s) && s.split(".").every(n => Number(n) <= 255);
  if (v4(ip)) return ip.split(".").map(Number).join(".");
  if (ip.length > 45 || !ip.includes(":") || !/^[0-9a-f:.]+$/.test(ip)) return null;
  let host: string;
  try { host = new URL("http://[" + ip + "]/").hostname.slice(1,-1); } catch { return null; }
  const [head, tail] = host.split("::");
  const left = head ? head.split(":") : [], right = tail ? tail.split(":") : [];
  const groups = [...left, ...Array(8 - left.length - right.length).fill("0"), ...right];
  // IPv4-mapped (::ffff:a.b.c.d) is the same client as its IPv4 form.
  if (groups.slice(0,5).every(g => g === "0") && groups[5] === "ffff") {
    const n = [parseInt(groups[6],16), parseInt(groups[7],16)];
    return [n[0]>>8, n[0]&255, n[1]>>8, n[1]&255].join(".");
  }
  return groups.slice(0,4).join(":") + "::/64";
}
// Call only with a token Supabase Auth has already verified: this reads the claims,
// it does not check the signature. Missing or unreadable claims count as "no".
export function signedInWithPassword(token: string) {
  try {
    const part = token.split(".")[1].replace(/-/g,"+").replace(/_/g,"/");
    const amr = JSON.parse(atob(part.padEnd(Math.ceil(part.length/4)*4,"="))).amr;
    return Array.isArray(amr) && amr.some(a => a?.method === "password");
  } catch { return false; }
}

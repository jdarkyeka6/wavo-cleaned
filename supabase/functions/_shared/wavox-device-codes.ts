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

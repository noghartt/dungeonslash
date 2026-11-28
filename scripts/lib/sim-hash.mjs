// Small deterministic string/number hash for deriving seeds (FNV-1a over the parts).
export function hashSeed(...parts) {
  let h = 0x811c9dc5;
  for (const part of parts) {
    for (const ch of String(part) + '|') { h ^= ch.charCodeAt(0); h = Math.imul(h, 0x01000193) >>> 0; }
  }
  return h >>> 0;
}

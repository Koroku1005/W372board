/* 人名名單：在瀏覽器用密碼加密後才放上 GitHub（PBKDF2-SHA256 + AES-256-GCM） */
(function (root) {
  'use strict';
  const ITER = 600000, enc = new TextEncoder(), dec = new TextDecoder();
  const b64 = u => { let s = ''; for (const x of new Uint8Array(u)) s += String.fromCharCode(x); return btoa(s); };
  const raw = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
  const norm = pw => String(pw).normalize('NFKC').trim().toLowerCase();   // 不分大小寫、全形半形
  async function key(pw, salt, iter) {
    const k = await crypto.subtle.importKey('raw', enc.encode(norm(pw)), 'PBKDF2', false, ['deriveKey']);
    return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: iter }, k, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  }
  const clean = m => {
    const out = {};
    for (const c of Core.CODES) if (m && typeof m[c] === 'string' && m[c].trim()) out[c] = m[c].trim().slice(0, 20);
    return out;
  };
  root.Names = {
    clean,
    norm,
    exists: f => !!(f && f.salt && f.iv && f.data),
    async lock(map, pw) {
      const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
      const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await key(pw, salt, ITER), enc.encode(JSON.stringify(clean(map))));
      return { v: 1, iter: ITER, salt: b64(salt), iv: b64(iv), data: b64(data) };
    },
    // 密碼錯誤時會丟出例外
    async open(f, pw) {
      const iter = Math.min(Math.max(+f.iter || ITER, 100000), 2000000);
      const k = await key(pw, raw(f.salt), iter);
      return clean(JSON.parse(dec.decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: raw(f.iv) }, k, raw(f.data)))));
    },
    // 隨機密碼：16 碼、去掉容易看錯的字
    password() {
      const A = 'abcdefghjkmnpqrstuvwxyz23456789', out = [];
      while (out.length < 16) for (const x of crypto.getRandomValues(new Uint8Array(32))) if (x < 248 && out.length < 16) out.push(A[x % 31]);
      return out.join('').replace(/(.{4})(?=.)/g, '$1-');
    }
  };
})(self);

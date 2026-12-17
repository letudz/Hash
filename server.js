'use strict';
/*
  Máy chủ cho "Thiệp trong 24 giờ qua" (Node >= 18, không cần cài thêm gói nào).
  Chạy:  node server.js     rồi mở http://localhost:3000

  Biến môi trường (không bắt buộc):
    PORT=3000              cổng
    HOST=0.0.0.0           địa chỉ lắng nghe
    DATA_DIR=./data        thư mục lưu cards.json (khi không dùng Redis)
    UPSTASH_REDIS_REST_URL / UPSTASH_REDIS_REST_TOKEN   lưu bền bằng Upstash Redis
    CARD_TTL_HOURS=24      thiệp tồn tại bao lâu
    DAILY_LIMIT=4          số thiệp tối đa mỗi người (theo IP) được đăng trong 24 giờ; 0 = không giới hạn
    PW_TRIES=0             số lần nhập sai mật khẩu trước khi tạm khoá 10 phút; 0 = không giới hạn (mặc định)
    UNLOCK_PW=123456       mật mã mở khoá ô nhập tên/ngày sinh (nên đổi)
    TRUST_PROXY=1          đặt khi chạy sau nginx/Cloudflare/Render để lấy IP người dùng từ X-Forwarded-For
    PROXY_HOPS=2           (tuỳ chọn) số proxy nối thêm IP vào X-Forwarded-For; đặt để chống giả mạo IP
*/
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');

const PORT = +process.env.PORT || 3000;
const HOST = process.env.HOST || '0.0.0.0';
const TRUST_PROXY = process.env.TRUST_PROXY === '1';
const PROXY_HOPS = Math.max(0, parseInt(process.env.PROXY_HOPS, 10) || 0);
const DIR = __dirname;
const DATA_DIR = process.env.DATA_DIR || path.join(DIR, 'data');
const DB = path.join(DATA_DIR, 'cards.json');
const TTL = (+process.env.CARD_TTL_HOURS || 24) * 36e5;
const MAX_CARDS = 500, MAX_LIST = 50;
// Mỗi người (theo IP) chỉ được đăng DAILY_LIMIT thiệp trong 24 giờ gần nhất (mặc định 4; 0 = không giới hạn).
// Nhiều người dùng chung một mạng wifi (lớp học, cơ quan) sẽ dùng chung hạn mức này, cần thì tăng lên, ví dụ DAILY_LIMIT=40.
const _dl = parseInt(process.env.DAILY_LIMIT, 10);
const DAILY = Number.isFinite(_dl) && _dl >= 0 ? _dl : 4;
const WINDOW = 24 * 36e5;
const qkey = ip => crypto.createHash('sha256').update('thiep:' + ip).digest('hex').slice(0, 24); // không lưu IP thô
const UNLOCK_PW = process.env.UNLOCK_PW || '123456';
// Số lần nhập sai mật khẩu (xem thiệp, mở khoá) trước khi tạm khoá 10 phút. 0 = không giới hạn, không khoá (mặc định).
const PW_TRIES = Math.max(0, parseInt(process.env.PW_TRIES, 10) || 0);
const sha = x => crypto.createHash('sha256').update(String(x)).digest();
const OCC = ['xmas', 'bday', 'tet', 'w83', 'p2010', 'g2011', 'val', 'tt'];
const GEN = ['nu', 'nam', 'kx'], REL = ['bb', 'ng', 'bm', 'tc', 'dn', 'nc', 'bt', 'ch', 'me', 'anh', 'chi', 'em', 'gd', 'hx'];


/* ---- Lưu trữ: Upstash Redis (bền, miễn phí) nếu có biến môi trường, không thì dùng tệp JSON ---- */
const REDIS_URL = (process.env.UPSTASH_REDIS_REST_URL || '').replace(/\/+$/, '');
const REDIS_TOKEN = process.env.UPSTASH_REDIS_REST_TOKEN || '';
const useRedis = !!(REDIS_URL && REDIS_TOKEN);

let store;
if (useRedis) {
  const ttlSec = Math.ceil(TTL / 1000);
  const pipe = async cmds => {
    const r = await fetch(REDIS_URL + '/pipeline', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + REDIS_TOKEN, 'Content-Type': 'application/json' },
      body: JSON.stringify(cmds.map(c => c.map(String)))
    });
    if (!r.ok) throw new Error('redis ' + r.status);
    const out = await r.json();
    for (const x of out) if (x && x.error) throw new Error('redis ' + x.error);
    return out.map(x => x.result);
  };
  store = {
    name: 'Upstash Redis',
    async add(c) {
      const n = Date.now();
      await pipe([
        ['SET', 'card:' + c.id, JSON.stringify(c), 'EX', ttlSec],
        ['ZADD', 'cards', c.t, c.id],
        ['ZREMRANGEBYSCORE', 'cards', '-inf', n - TTL],
        ['ZREMRANGEBYRANK', 'cards', 0, -(MAX_CARDS + 1)]
      ]);
    },
    async list() {
      const [ids] = await pipe([['ZREVRANGEBYSCORE', 'cards', '+inf', Date.now() - TTL, 'LIMIT', 0, MAX_LIST]]);
      if (!ids || !ids.length) return [];
      const [vals] = await pipe([['MGET', ...ids.map(i => 'card:' + i)]]);
      return vals.filter(Boolean).map(v => JSON.parse(v));
    },
    async get(id) {
      const [v] = await pipe([['GET', 'card:' + id]]);
      return v ? JSON.parse(v) : null;
    },
    // Giữ chỗ 1 lượt đăng trong 24 giờ. Thêm trước rồi đếm, nếu vượt hạn mức thì trả lại (lỗi thì chặn, không bao giờ lỡ cho qua).
    async take(k) {
      const key = 'lim:' + k, n = Date.now(), tok = n + ':' + crypto.randomBytes(4).toString('hex');
      const r = await pipe([
        ['ZREMRANGEBYSCORE', key, '-inf', n - WINDOW],
        ['ZADD', key, n, tok],
        ['EXPIRE', key, Math.ceil(WINDOW / 1000) + 60],
        ['ZCARD', key],
        ['ZRANGE', key, 0, 0, 'WITHSCORES']
      ]);
      const cnt = +r[3], old = +((r[4] || [])[1] || n);
      if (cnt > DAILY) { await pipe([['ZREM', key, tok]]); return { ok: false, retry: Math.max(60000, old + WINDOW - n) }; }
      return { ok: true, left: DAILY - cnt, tok };
    },
    async refund(k, tok) { await pipe([['ZREM', 'lim:' + k, tok]]); }
  };
} else {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  let cards = [];
  try { cards = JSON.parse(fs.readFileSync(DB, 'utf8')); if (!Array.isArray(cards)) cards = []; } catch (e) { cards = []; }
  const save = () => { const tmp = DB + '.tmp'; fs.writeFileSync(tmp, JSON.stringify(cards)); fs.renameSync(tmp, DB); };
  const purge = () => { const n = Date.now(), b = cards.length; cards = cards.filter(c => n - c.t < TTL); if (cards.length !== b) save(); };
  setInterval(purge, 6e5).unref();
  const LIM = path.join(DATA_DIR, 'limits.json');
  let lims = {};
  try { lims = JSON.parse(fs.readFileSync(LIM, 'utf8')) || {}; } catch (e) { lims = {}; }
  const saveLims = () => { try { const tmp = LIM + '.tmp'; fs.writeFileSync(tmp, JSON.stringify(lims)); fs.renameSync(tmp, LIM); } catch (e) {} };
  const pruneLims = () => { const n = Date.now(); for (const k of Object.keys(lims)) { lims[k] = lims[k].filter(t => n - t < WINDOW); if (!lims[k].length) delete lims[k]; } };
  setInterval(() => { pruneLims(); saveLims(); }, 6e5).unref();
  store = {
    name: 'tệp ' + DB,
    async add(c) {
      purge();
      if (cards.length >= MAX_CARDS) { cards.sort((a, z) => a.t - z.t); cards.splice(0, cards.length - MAX_CARDS + 1); }
      cards.push(c); save();
    },
    async list() { purge(); return cards.slice().sort((a, b) => b.t - a.t).slice(0, MAX_LIST); },
    async get(id) { const c = cards.find(x => x.id === id); return c && Date.now() - c.t < TTL ? c : null; },
    async take(k) {
      const n = Date.now(), a = (lims[k] || []).filter(t => n - t < WINDOW);
      if (a.length >= DAILY) { lims[k] = a; return { ok: false, retry: Math.max(60000, a[0] + WINDOW - n) }; }
      a.push(n); lims[k] = a; saveLims();
      return { ok: true, left: DAILY - a.length, tok: n };
    },
    async refund(k, tok) { const a = lims[k] || []; const i = a.indexOf(tok); if (i >= 0) { a.splice(i, 1); if (!a.length) delete lims[k]; saveLims(); } }
  };
}

/* ---- giới hạn tốc độ (trong bộ nhớ) ---- */
const hits = new Map();
const recent = (k, win) => { const n = Date.now(), a = (hits.get(k) || []).filter(t => n - t < win); hits.set(k, a); return a; };
const hit = (k, win) => { recent(k, win).push(Date.now()); };
setInterval(() => { const n = Date.now(); for (const [k, a] of hits) if (!a.some(t => n - t < 36e5)) hits.delete(k); }, 6e5).unref();

const clientIp = req => {
  if (!TRUST_PROXY) return req.socket.remoteAddress;
  const xs = String(req.headers['x-forwarded-for'] || '').split(',').map(x => x.trim()).filter(Boolean);
  if (!xs.length) return req.socket.remoteAddress;
  // Proxy của nền tảng nối thêm IP vào cuối, còn phần đầu do người dùng tự gửi nên giả mạo được.
  // PROXY_HOPS=N: tin N phần tử ngoài cùng bên phải, lấy IP ở vị trí thứ N tính từ phải sang.
  if (PROXY_HOPS && xs.length >= PROXY_HOPS) return xs[xs.length - PROXY_HOPS];
  return xs[0];
};

const scrypt = (pw, salt) => new Promise((res, rej) => crypto.scrypt(pw, salt, 32, (e, k) => e ? rej(e) : res(k)));
const str = (v, max) => typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, max) : '';

function send(res, code, obj) {
  if (res.headersSent) return res.end();
  const s = JSON.stringify(obj);
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  res.end(s);
}
function readBody(req) {
  return new Promise((res, rej) => {
    let n = 0; const b = [];
    req.on('data', c => { n += c.length; if (n > 4096) { rej(Object.assign(new Error('big'), { code: 413 })); req.destroy(); return; } b.push(c); });
    req.on('end', () => { try { res(JSON.parse(Buffer.concat(b).toString() || '{}')); } catch (e) { rej(Object.assign(new Error('json'), { code: 400 })); } });
    req.on('error', rej);
  });
}

/* ---- API ---- */
async function api(req, res, url) {
  const m = req.method, p = url.pathname;

  if (p === '/api/health') return send(res, 200, { ok: true });

  // Kiểm tra mật mã mở khoá. Mặc định không giới hạn số lần thử; đặt PW_TRIES=N để tạm khoá khi sai N lần.
  if (p === '/api/unlock' && m === 'POST') {
    const key = 'u:' + clientIp(req);
    if (PW_TRIES && (recent(key, 6e5).length >= PW_TRIES || recent('u:*', 6e5).length >= PW_TRIES * 6)) return send(res, 429, { error: 'tries' });
    const b = await readBody(req);
    const pw = typeof b.pw === 'string' ? b.pw.slice(0, 64) : '';
    if (!crypto.timingSafeEqual(sha(pw), sha(UNLOCK_PW))) { if (PW_TRIES) { hit(key, 6e5); hit('u:*', 6e5); } return send(res, 403, { error: 'bad_pw' }); }
    return send(res, 200, { ok: true });
  }

  // Danh sách thiệp 24 giờ qua. Thiệp có mật khẩu KHÔNG lộ tên người nhận.
  if (p === '/api/cards' && m === 'GET') {
    const list = (await store.list())
      .map(c => c.h ? { id: c.id, o: c.o, t: c.t, l: 1 } : { id: c.id, o: c.o, t: c.t, l: 0, n: c.n });
    return send(res, 200, { now: Date.now(), cards: list });
  }

  // Đăng thiệp (mật khẩu không bắt buộc). Thiệp trùng nội dung hoặc trùng tên vẫn được đăng.
  if (p === '/api/cards' && m === 'POST') {
    const b = await readBody(req);
    if (!OCC.includes(b.o)) return send(res, 400, { error: 'occ' });
    const c = {
      id: crypto.randomBytes(6).toString('base64url'),
      o: b.o,
      n: str(b.n, 24),
      d: b.o === 'bday' && /^\d{4}-\d{2}-\d{2}$/.test(String(b.d)) ? String(b.d) : '',
      g: GEN.includes(b.g) ? b.g : 'kx',
      r: REL.includes(b.r) ? b.r : 'bb',
      p: str(b.p, 100),
      q: /^\d{4}-\d{2}-\d{2}$/.test(String(b.q)) ? String(b.q) : '', // ngày quen nhau (không bắt buộc)
      k: str(b.k, 80), // một kỷ niệm khó quên (không bắt buộc)
      m: b.m === 'ht' || b.m === 'tn' ? b.m : '', // ht = hồi tưởng, tn = tri ân
      v: /^\d{4}-\d{2}-\d{2}$/.test(String(b.v)) ? String(b.v) : '', // lần cuối gặp nhau (hồi tưởng)
      t: Date.now()
    };
    if (b.pw !== undefined && b.pw !== '') {
      if (typeof b.pw !== 'string' || b.pw.length < 4 || b.pw.length > 32) return send(res, 400, { error: 'pw' });
      c.s = crypto.randomBytes(16).toString('hex');
      c.h = (await scrypt(b.pw, c.s)).toString('hex');
    }
    // Cho phép nhiều người đăng thiệp giống nhau (kể cả thiệp mẫu hoặc trùng tên): mỗi lần đăng là một thiệp riêng với id riêng.
    // Hạn mức đăng: DAILY thiệp / 24 giờ cho mỗi IP (kiểm tra sau khi thiệp hợp lệ nên thiệp lỗi không tốn lượt)
    let q = null;
    if (DAILY) {
      q = await store.take(qkey(clientIp(req)));
      if (!q.ok) return send(res, 429, { error: 'daily', limit: DAILY, retry: q.retry });
    }
    try { await store.add(c); } catch (e) { if (q) await store.refund(qkey(clientIp(req)), q.tok).catch(() => {}); throw e; }
    return send(res, 201, { id: c.id, limit: DAILY || null, left: q ? q.left : null });
  }

  // Mở một thiệp (kiểm tra mật khẩu nếu có)
  const mo = p.match(/^\/api\/cards\/([\w-]{6,16})\/open$/);
  if (mo && m === 'POST') {
    const b = await readBody(req);
    const c = await store.get(mo[1]);
    if (!c) return send(res, 404, { error: 'gone' });
    if (c.h) {
      const key = 'o:' + clientIp(req) + ':' + c.id;
      if (PW_TRIES && recent(key, 6e5).length >= PW_TRIES) return send(res, 429, { error: 'tries' });
      const pw = typeof b.pw === 'string' ? b.pw.slice(0, 64) : '';
      const ok = crypto.timingSafeEqual(await scrypt(pw, c.s), Buffer.from(c.h, 'hex'));
      if (!ok) { if (PW_TRIES) hit(key, 6e5); return send(res, 403, { error: 'bad_pw' }); }
    }
    return send(res, 200, { card: { o: c.o, n: c.n, d: c.d, g: c.g, r: c.r, p: c.p, q: c.q || '', k: c.k || '', m: c.m || '', v: c.v || '' } });
  }

  send(res, 404, { error: 'not_found' });
}

/* ---- file tĩnh: chỉ index.html và mp3 nằm cạnh server.js (có hỗ trợ Range cho nhạc) ---- */
const MIME = { '.html': 'text/html; charset=utf-8', '.mp3': 'audio/mpeg' };
function serve(req, res, url) {
  let p = decodeURIComponent(url.pathname);
  if (p === '/') p = '/index.html';
  const ext = path.extname(p).toLowerCase();
  const f = path.join(DIR, path.normalize(p));
  const nf = () => { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end('Không tìm thấy'); };
  if (!MIME[ext] || path.dirname(f) !== DIR) return nf();
  fs.stat(f, (err, st) => {
    if (err || !st.isFile()) return nf();
    const etag = '"' + st.size.toString(36) + '-' + Math.floor(st.mtimeMs).toString(36) + '"';
    const h = { 'Content-Type': MIME[ext], 'Accept-Ranges': 'bytes', 'ETag': etag, 'Cache-Control': ext === '.mp3' ? 'public, max-age=86400' : 'no-cache', 'X-Content-Type-Options': 'nosniff' };
    if (req.headers['if-none-match'] === etag && !req.headers.range) { res.writeHead(304, { ETag: etag, 'Cache-Control': h['Cache-Control'] }); return res.end(); }
    const r = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
    if (r && (r[1] || r[2])) {
      const s = r[1] ? +r[1] : st.size - +r[2];
      const e = Math.min(r[1] && r[2] ? +r[2] : st.size - 1, st.size - 1);
      if (s < 0 || s >= st.size || s > e) { res.writeHead(416, { 'Content-Range': 'bytes */' + st.size }); return res.end(); }
      res.writeHead(206, { ...h, 'Content-Range': `bytes ${s}-${e}/${st.size}`, 'Content-Length': e - s + 1 });
      if (req.method === 'HEAD') return res.end();
      return fs.createReadStream(f, { start: s, end: e }).pipe(res);
    }
    res.writeHead(200, { ...h, 'Content-Length': st.size });
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(f).pipe(res);
  });
}

http.createServer((req, res) => {
  let url;
  try { url = new URL(req.url, 'http://x'); } catch (e) { res.writeHead(400); return res.end(); }
  if (url.pathname.startsWith('/api/')) {
    return api(req, res, url).catch(e => send(res, e.code === 413 ? 413 : e.code === 400 ? 400 : 500, { error: 'server' }));
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405); return res.end(); }
  try { serve(req, res, url); } catch (e) { res.writeHead(400); res.end(); }
}).listen(PORT, HOST, () => {
  if (!process.env.UNLOCK_PW) console.log('Lưu ý: đang dùng mật mã mở khoá mặc định, hãy đặt biến UNLOCK_PW.');
  console.log(`Thiệp online chạy tại http://localhost:${PORT}  (thiệp lưu ${TTL / 36e5} giờ, nơi lưu: ${store.name})`);
});


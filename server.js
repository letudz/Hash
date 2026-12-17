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
    TRUST_PROXY=1          đặt khi chạy sau nginx/Cloudflare để lấy đúng IP người dùng
*/
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');

const PORT = +process.env.PORT || 3000;
const HOST = process.env.HOST || '0.0.0.0';
const TRUST_PROXY = process.env.TRUST_PROXY === '1';
const DIR = __dirname;
const DATA_DIR = process.env.DATA_DIR || path.join(DIR, 'data');
const DB = path.join(DATA_DIR, 'cards.json');
const TTL = (+process.env.CARD_TTL_HOURS || 24) * 36e5;
const MAX_CARDS = 500, MAX_LIST = 50;
const OCC = ['xmas', 'bday', 'tet', 'w83', 'p2010', 'g2011', 'val', 'tt'];
const GEN = ['nu', 'nam', 'kx'], REL = ['bb', 'ng', 'bm', 'tc', 'dn'];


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
      body: JSON.stringify(cmds)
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
    }
  };
} else {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  let cards = [];
  try { cards = JSON.parse(fs.readFileSync(DB, 'utf8')); if (!Array.isArray(cards)) cards = []; } catch (e) { cards = []; }
  const save = () => { const tmp = DB + '.tmp'; fs.writeFileSync(tmp, JSON.stringify(cards)); fs.renameSync(tmp, DB); };
  const purge = () => { const n = Date.now(), b = cards.length; cards = cards.filter(c => n - c.t < TTL); if (cards.length !== b) save(); };
  setInterval(purge, 6e5).unref();
  store = {
    name: 'tệp ' + DB,
    async add(c) {
      purge();
      if (cards.length >= MAX_CARDS) { cards.sort((a, z) => a.t - z.t); cards.splice(0, cards.length - MAX_CARDS + 1); }
      cards.push(c); save();
    },
    async list() { purge(); return cards.slice().sort((a, b) => b.t - a.t).slice(0, MAX_LIST); },
    async get(id) { const c = cards.find(x => x.id === id); return c && Date.now() - c.t < TTL ? c : null; }
  };
}

/* ---- giới hạn tốc độ (trong bộ nhớ) ---- */
const hits = new Map();
const recent = (k, win) => { const n = Date.now(), a = (hits.get(k) || []).filter(t => n - t < win); hits.set(k, a); return a; };
const hit = (k, win) => { recent(k, win).push(Date.now()); };
setInterval(() => { const n = Date.now(); for (const [k, a] of hits) if (!a.some(t => n - t < 36e5)) hits.delete(k); }, 6e5).unref();

const clientIp = req => TRUST_PROXY
  ? (String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.socket.remoteAddress)
  : req.socket.remoteAddress;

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

  // Danh sách thiệp 24 giờ qua. Thiệp có mật khẩu KHÔNG lộ tên người nhận.
  if (p === '/api/cards' && m === 'GET') {
    const list = (await store.list())
      .map(c => c.h ? { id: c.id, o: c.o, t: c.t, l: 1 } : { id: c.id, o: c.o, t: c.t, l: 0, n: c.n });
    return send(res, 200, { now: Date.now(), cards: list });
  }

  // Đăng thiệp (mật khẩu không bắt buộc)
  if (p === '/api/cards' && m === 'POST') {
    const ip = clientIp(req);
    if (recent('c:' + ip, 36e5).length >= 10) return send(res, 429, { error: 'rate' });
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
      t: Date.now()
    };
    if (b.pw !== undefined && b.pw !== '') {
      if (typeof b.pw !== 'string' || b.pw.length < 4 || b.pw.length > 32) return send(res, 400, { error: 'pw' });
      c.s = crypto.randomBytes(16).toString('hex');
      c.h = (await scrypt(b.pw, c.s)).toString('hex');
    }
    hit('c:' + ip, 36e5);
    await store.add(c);
    return send(res, 201, { id: c.id });
  }

  // Mở một thiệp (kiểm tra mật khẩu nếu có)
  const mo = p.match(/^\/api\/cards\/([\w-]{6,16})\/open$/);
  if (mo && m === 'POST') {
    const b = await readBody(req);
    const c = await store.get(mo[1]);
    if (!c) return send(res, 404, { error: 'gone' });
    if (c.h) {
      const key = 'o:' + clientIp(req) + ':' + c.id;
      if (recent(key, 6e5).length >= 5) return send(res, 429, { error: 'tries' });
      const pw = typeof b.pw === 'string' ? b.pw.slice(0, 64) : '';
      const ok = crypto.timingSafeEqual(await scrypt(pw, c.s), Buffer.from(c.h, 'hex'));
      if (!ok) { hit(key, 6e5); return send(res, 403, { error: 'bad_pw' }); }
    }
    return send(res, 200, { card: { o: c.o, n: c.n, d: c.d, g: c.g, r: c.r, p: c.p } });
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
    const h = { 'Content-Type': MIME[ext], 'Accept-Ranges': 'bytes', 'Cache-Control': ext === '.mp3' ? 'public, max-age=86400' : 'no-cache', 'X-Content-Type-Options': 'nosniff' };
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
}).listen(PORT, HOST, () => console.log(`Thiệp online chạy tại http://localhost:${PORT}  (thiệp lưu ${TTL / 36e5} giờ, nơi lưu: ${store.name})`));


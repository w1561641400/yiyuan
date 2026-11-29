// server.mjs — Lucky Draw demo backend (Node 18+ / Bun)
// Run: node server.mjs   (or: bun server.mjs)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 8787);
const HOST = process.env.HOST || '0.0.0.0';
const DATA_FILE = process.env.DATA_FILE || path.join(__dirname, 'data.json');
fs.mkdirSync(path.dirname(DATA_FILE), { recursive: true });
const START = Date.now();

const BASE_PRODUCTS = [
  { id: 1, name: 'iPhone 16 Pro 256GB Natural Titanium', emoji: '📱', grad: 'linear-gradient(135deg,#fde9cf,#f2b877)', total: 999, sold: 812, endsIn: 8040, tag: 'Hot' },
  { id: 2, name: 'AirPods Pro 2 Wireless Earbuds', emoji: '🎧', grad: 'linear-gradient(135deg,#e8eefc,#c3d4fa)', total: 249, sold: 203, endsIn: 17160, tag: 'Trending' },
  { id: 3, name: 'Nintendo Switch 2 Console', emoji: '🎮', grad: 'linear-gradient(135deg,#ffe0e0,#ff9c9c)', total: 449, sold: 361, endsIn: 4080, tag: 'New' },
  { id: 4, name: 'Dyson Supersonic Hair Dryer HD15', emoji: '💨', grad: 'linear-gradient(135deg,#e7e3fb,#c9bdf5)', total: 429, sold: 350, endsIn: 26520 },
  { id: 5, name: 'Fujifilm instax mini 12 Camera', emoji: '📸', grad: 'linear-gradient(135deg,#fff0d6,#ffd08a)', total: 79, sold: 77, endsIn: 1560, tag: 'Ending Soon' },
  { id: 6, name: 'Apple Watch Series 10 46mm', emoji: '⌚', grad: 'linear-gradient(135deg,#e3f3f0,#b9e2da)', total: 399, sold: 301, endsIn: 20400 },
  { id: 7, name: 'Keychron K8 Pro Mechanical Keyboard', emoji: '⌨️', grad: 'linear-gradient(135deg,#e7e9ef,#c9cedb)', total: 99, sold: 88, endsIn: 2520 },
  { id: 8, name: 'Logitech G Pro X Superlight 2 Mouse', emoji: '🖱️', grad: 'linear-gradient(135deg,#e9ecf5,#bfc8de)', total: 159, sold: 142, endsIn: 11100 }
];

const TOPUP_AMOUNTS = [5, 10, 25, 50, 100, 250];
const NAMES = ['Alex***', 'Jordan***', 'Taylor***', 'Morgan***', 'Casey***', 'Riley***', 'Jamie***', 'Avery***'];

let db = { users: {}, products: {} };

function loadDB() {
  try {
    const raw = fs.readFileSync(DATA_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    if (parsed && parsed.users && parsed.products) db = parsed;
  } catch (e) {}
}

function saveDB() {
  try {
    const tmp = DATA_FILE + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(db, null, 2));
    fs.renameSync(tmp, DATA_FILE);
  } catch (e) {
    console.error('[save]', e.message);
  }
}

let saveTimer = null;
function scheduleSave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveDB, 150);
}

loadDB();

const products = BASE_PRODUCTS.map((p) => {
  const saved = db.products[p.id] || {};
  return {
    id: p.id,
    name: p.name,
    emoji: p.emoji,
    grad: p.grad,
    total: p.total,
    sold: typeof saved.sold === 'number' ? saved.sold : p.sold,
    endsAt: typeof saved.endsAt === 'number' ? saved.endsAt : START + p.endsIn * 1000,
    tag: p.tag,
    winner: saved.winner || null,
    participants: Array.isArray(saved.participants) ? saved.participants : []
  };
});

function persistProducts() {
  for (const p of products) {
    db.products[p.id] = { sold: p.sold, endsAt: p.endsAt, winner: p.winner, participants: p.participants };
  }
  scheduleSave();
}
persistProducts();

const clients = new Set(); // { res, userId }

function publicProduct(p) {
  return { id: p.id, name: p.name, emoji: p.emoji, grad: p.grad, total: p.total, sold: p.sold, endsAt: p.endsAt, tag: p.tag, winner: p.winner };
}

function sanitizeId(v) {
  return String(v || '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 64);
}

function getUser(id) {
  if (!db.users[id]) {
    db.users[id] = { balance: 100, history: [], createdAt: new Date().toISOString() };
    scheduleSave();
  }
  return db.users[id];
}

function pushHistory(user, item) {
  user.history.unshift(item);
  user.history = user.history.slice(0, 80);
}

function pickName(userId) {
  let h = 0;
  for (let i = 0; i < userId.length; i++) h = (h * 31 + userId.charCodeAt(i)) >>> 0;
  return NAMES[h % NAMES.length];
}

function draw(p) {
  if (p.winner) return p.winner;
  let lucky = 1 + Math.floor(Math.random() * p.total);
  let winnerUser = null;
  if (p.participants.length) {
    const first = p.participants[0].start;
    const last = p.participants[p.participants.length - 1].end;
    lucky = first + Math.floor(Math.random() * (last - first + 1));
    for (const part of p.participants) {
      if (lucky >= part.start && lucky <= part.end) { winnerUser = part.userId; break; }
    }
    if (!winnerUser) winnerUser = p.participants[p.participants.length - 1].userId;
  }
  p.winner = { name: pickName(winnerUser || 'guest'), number: String(100000 + lucky), userId: winnerUser || null };
  return p.winner;
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', (chunk) => {
      body += chunk;
      if (body.length > 1e6) { req.destroy(); reject(new Error('body too large')); }
    });
    req.on('end', () => {
      try { resolve(body ? JSON.parse(body) : {}); } catch (e) { reject(e); }
    });
    req.on('error', reject);
  });
}

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Access-Control-Allow-Origin': '*',
    'Content-Length': Buffer.byteLength(body)
  });
  res.end(body);
}

function broadcast(event, data) {
  const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const client of clients) {
    try { client.res.write(payload); } catch (e) { clients.delete(client); }
  }
}

function sendToUser(userId, event, data) {
  if (!userId) return;
  const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const client of clients) {
    if (client.userId !== userId) continue;
    try { client.res.write(payload); } catch (e) { clients.delete(client); }
  }
}

async function handleTopup(req, res) {
  const body = await readJson(req);
  const userId = sanitizeId(body.userId);
  const amount = Number(body.amount);
  if (!userId) return sendJson(res, 400, { ok: false, error: 'Missing user id' });
  if (!TOPUP_AMOUNTS.includes(amount)) return sendJson(res, 400, { ok: false, error: 'Invalid amount' });

  const user = getUser(userId);
  user.balance += amount;
  pushHistory(user, { type: 'topup', amount, method: String(body.method || 'card').slice(0, 20), at: new Date().toISOString() });
  scheduleSave();
  sendToUser(userId, 'me', { userId, balance: user.balance, history: user.history });
  sendJson(res, 200, { ok: true, balance: user.balance, history: user.history });
}

async function handleParticipate(req, res) {
  const body = await readJson(req);
  const userId = sanitizeId(body.userId);
  const productId = Number(body.productId);
  const qtyWant = Math.max(1, Math.min(20, Number(body.qty) || 1));

  if (!userId) return sendJson(res, 400, { ok: false, error: 'Missing user id' });
  const p = products.find((x) => x.id === productId);
  if (!p) return sendJson(res, 404, { ok: false, error: 'Product not found' });
  if (p.winner || p.sold >= p.total) return sendJson(res, 409, { ok: false, error: 'This round is sold out' });

  const user = getUser(userId);
  const remaining = p.total - p.sold;
  const qty = Math.min(qtyWant, remaining);
  if (user.balance < qty) return sendJson(res, 400, { ok: false, error: 'Insufficient balance' });

  const start = p.sold + 1;
  const numbers = [];
  for (let i = 0; i < qty; i++) numbers.push(String(100000 + start + i));

  user.balance -= qty;
  p.sold += qty;
  p.participants.push({ userId, start, end: p.sold, numbers });
  pushHistory(user, { type: 'entry', id: p.id, name: p.name, emoji: p.emoji, qty, nums: numbers, at: new Date().toISOString() });

  let winner = null;
  if (p.sold >= p.total) {
    winner = draw(p);
    broadcast('draw', { id: p.id, sold: p.sold, winner });
  } else {
    broadcast('update', { id: p.id, sold: p.sold });
  }

  persistProducts();
  sendToUser(userId, 'me', { userId, balance: user.balance, history: user.history });
  sendJson(res, 200, { ok: true, balance: user.balance, history: user.history, sold: p.sold, numbers, winner });
}

function handleStream(req, res, userId) {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    'Connection': 'keep-alive',
    'Access-Control-Allow-Origin': '*',
    'X-Accel-Buffering': 'no'
  });
  res.write('retry: 3000\n\n');
  for (const p of products) {
    res.write(`event: update\ndata: ${JSON.stringify({ id: p.id, sold: p.sold, winner: p.winner })}\n\n`);
  }
  const client = { res, userId };
  clients.add(client);
  const heartbeat = setInterval(() => { try { res.write(': ping\n\n'); } catch (e) {} }, 25000);
  req.on('close', () => { clearInterval(heartbeat); clients.delete(client); });
}

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.webp': 'image/webp', '.svg': 'image/svg+xml', '.ico': 'image/x-icon'
};

function serveStatic(res, pathname) {
  let rel = pathname === '/' ? '/index.html' : pathname;
  try { rel = decodeURIComponent(rel); } catch (e) { return sendJson(res, 400, { ok: false, error: 'bad request' }); }
  const filePath = path.resolve(__dirname, '.' + rel);
  if (filePath !== __dirname && !filePath.startsWith(__dirname + path.sep)) {
    return sendJson(res, 403, { ok: false, error: 'forbidden' });
  }
  fs.stat(filePath, (err, stat) => {
    if (err || !stat.isFile()) return sendJson(res, 404, { ok: false, error: 'not found' });
    res.writeHead(200, { 'Content-Type': MIME[path.extname(filePath).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    fs.createReadStream(filePath).pipe(res);
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://' + (req.headers.host || 'localhost'));
  const pathname = url.pathname;

  if (req.method === 'OPTIONS') {
    res.writeHead(204, { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET,POST,OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type' });
    res.end();
    return;
  }

  try {
    if (pathname === '/api/products' && req.method === 'GET') {
      return sendJson(res, 200, { ok: true, products: products.map(publicProduct) });
    }
    if (pathname === '/api/me' && req.method === 'GET') {
      const userId = sanitizeId(url.searchParams.get('userId'));
      if (!userId) return sendJson(res, 400, { ok: false, error: 'Missing user id' });
      const user = getUser(userId);
      return sendJson(res, 200, { ok: true, userId, balance: user.balance, history: user.history });
    }
    if (pathname === '/api/topup' && req.method === 'POST') return await handleTopup(req, res);
    if (pathname === '/api/participate' && req.method === 'POST') return await handleParticipate(req, res);
    if (pathname === '/api/stream' && req.method === 'GET') return handleStream(req, res, sanitizeId(url.searchParams.get('userId')));
    if (pathname === '/api/track' && req.method === 'POST') {
      const body = await readJson(req).catch(() => ({}));
      console.log('[track]', JSON.stringify(body));
      res.writeHead(204, { 'Access-Control-Allow-Origin': '*' });
      res.end();
      return;
    }
    return serveStatic(res, pathname);
  } catch (e) {
    console.error(e);
    sendJson(res, 500, { ok: false, error: 'server error' });
  }
});

server.listen(PORT, HOST, () => {
  console.log(`Lucky Draw demo server: http://localhost:${PORT}/`);
  console.log(`Phone on same Wi-Fi: http://<your-lan-ip>:${PORT}/`);
});

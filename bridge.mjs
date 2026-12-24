#!/usr/bin/env node
/*
  bridge.mjs — يوصّل تعليقات وهدايا TikTok LIVE بلعبة «هيرو لايف»
  التشغيل:  node bridge.mjs <username> [port]
  مثال:     node bridge.mjs mheroox
  ملاحظة: tiktok-live-connector مكتبة غير رسمية (تيك توك مفيهاش API رسمي للألعاب دي).
           الربط باسم المستخدم بس — مفيش باسورد ولا بيانات حساب.
*/
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

let ttl, WebSocketServer;
try { ttl = await import('tiktok-live-connector'); }
catch (e) { console.error('\n[!] نصّب المكتبات الأول:  npm i tiktok-live-connector ws\n'); process.exit(1); }
try { ({ WebSocketServer } = await import('ws')); }
catch (e) { console.error('\n[!] نصّب:  npm i ws\n'); process.exit(1); }

const Connection = ttl.TikTokLiveConnection || ttl.WebcastPushConnection || ttl.default?.WebcastPushConnection;
if (!Connection) { console.error('[!] نسخة المكتبة مش متوافقة'); process.exit(1); }

const username = (process.argv[2] || '').replace(/^@/, '');
const port = Number(process.argv[3] || 8080);
if (!username) { console.error('الاستخدام: node bridge.mjs <username> [port]'); process.exit(1); }

const MIME = { '.html':'text/html; charset=utf-8', '.js':'text/javascript; charset=utf-8',
  '.css':'text/css; charset=utf-8', '.png':'image/png', '.jpg':'image/jpeg', '.jpeg':'image/jpeg',
  '.svg':'image/svg+xml', '.json':'application/json; charset=utf-8', '.mp3':'audio/mpeg', '.wav':'audio/wav' };

const server = http.createServer((req, res) => {
  let p = decodeURIComponent((req.url || '/').split('?')[0]);
  if (p === '/' || p === '') p = '/index.html';
  const file = path.join(__dirname, path.normalize(p).replace(/^(\.\.[\/\\])+/, ''));
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404, {'Content-Type':'text/plain; charset=utf-8'}); return res.end('not found'); }
    res.writeHead(200, {'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream'});
    res.end(data);
  });
});

const wss = new WebSocketServer({ server });
let clients = 0;
const broadcast = obj => {
  const msg = JSON.stringify(obj);
  for (const c of wss.clients) if (c.readyState === 1) c.send(msg);
};

wss.on('connection', ws => {
  clients++;
  console.log(`[+] اللعبة اتصلت (${clients} متصل)`);
  ws.send(JSON.stringify({ type:'hello', room: username }));
  ws.on('close', () => { clients--; console.log(`[-] خرج (${clients} متصل)`); });
});

server.listen(port, () => {
  console.log(`\n  افتح اللعبة من:  http://localhost:${port}/?stream\n`);
});

const connection = new Connection(username, { processInitialData: false, enableExtendedGiftInfo: true });
let lastGiftKey = '', lastGiftAt = 0;

let tries = 0;
async function connectLoop(){
  try {
    const state = await connection.connect();
    console.log(`[✓] متصل بلايف @${username} — roomId: ${state?.roomId ?? 'ok'}`);
  } catch (err) {
    tries++;
    console.error(`[x] محاولة ${tries} فشلت: ${err?.message || err}`);
    console.error('    (لو الحساب لسه مش لايف، البريدج هيحاول كل 30 ثانية)');
    setTimeout(connectLoop, 30000);
  }
}
connectLoop();

connection.on('gift', data => {
  if (data.giftType === 1 && data.repeatEnd === false) return;
  const key = (data.uniqueId || '') + ':' + (data.giftId || '');
  const now = Date.now();
  if (key === lastGiftKey && now - lastGiftAt < 350) return;
  lastGiftKey = key; lastGiftAt = now;

  const ev = {
    type: 'gift',
    user: data.uniqueId,
    nickname: data.nickname || data.uniqueId,
    giftName: data.giftName,
    giftId: data.giftId,
    repeatCount: data.repeatCount || 1,
    coins: (data.diamondCount || 0) * (data.repeatCount || 1)
  };
  console.log(`🎁 ${ev.nickname} → ${ev.giftName} ×${ev.repeatCount} (${ev.coins} عملة)`);
  broadcast(ev);
});

connection.on('chat', data => {
  const ev = { type:'comment', user:data.uniqueId, nickname:data.nickname, text:data.comment };
  console.log(`💬 ${ev.nickname}: ${ev.text}`);
  broadcast(ev);
});

connection.on('follow', data => {
  const ev = { type:'follow', user:data.uniqueId, nickname:data.nickname };
  console.log(`➕ متابع جديد: ${ev.nickname}`);
  broadcast(ev);
});

connection.on('member', data => {
  broadcast({ type:'member', user:data.uniqueId, nickname:data.nickname });
});

connection.on('like', data => {
  broadcast({ type:'like', user:data.uniqueId, nickname:data.nickname, count:data.likeCount });
});

connection.on('disconnected', () => { console.log('[!] اللايف قفل'); process.exit(0); });
connection.on('error', e => console.error('[x]', e?.message || e));

process.on('SIGINT', () => { console.log('\n[=] خروج'); process.exit(0); });

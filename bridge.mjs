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

/* ---------- الكلام والردود ---------- */
const PERSONA = `انت "هيرو" — شخصية قط/ذيب رمادي في لعبة لايف على تيك توك.
بتتكلم بالعامية المصرية بس، ردودك قصيرة (سطر أو سطرين)، دمك خفيف وبتتريق على نفسك
لما الجمهور يضربك بالهدايا. متستخدمش فصحى ومتكتبش إيموجي كتير. لو حد سألك سؤال جاوب.
لو الكلام مش سؤال، رد بتعليق قصير يخلي الناس تضربك هدايا.`;

const CANNED = [
  'يا جماعة أنا قط مسكين، ارحموا الفرو بتاعي شوية',
  'اللي هيضربني بشاكوش هدعي عليه بالليل',
  'أنا هنا مستحمل الضرب بس مش مستحمل السخرية',
  'فولو يلا عشان تظهر وتضربني بنفسك',
  'الكف اللي جه ده لسه محسوب في وشي، شكرا ليك',
  'أنا مش خايف… أنا بس بجرب الأرض',
  'بص يا سيدي، أنا هيرو بس النهاردة مش يومي'
];

async function replyFor(text, nickname){
  const key = process.env.GEMINI_API_KEY;
  if(key){
    try{
      const r = await fetch('https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key='+key, {
        method:'POST', headers:{'Content-Type':'application/json'},
        body: JSON.stringify({ systemInstruction:{parts:[{text:PERSONA}]},
          contents:[{role:'user', parts:[{text:`${nickname}: ${text}`}]}],
          generationConfig:{ maxOutputTokens: 120, temperature: 1.0 } })
      });
      const j = await r.json();
      const out = j?.candidates?.[0]?.content?.parts?.map(p=>p.text).join(' ').trim();
      if(out) return out;
    }catch(e){ console.error('[!] الرد الذكي فشل:', e.message); }
  }
  return CANNED[Math.floor(Math.random()*CANNED.length)];
}

const isQuestion = t => /[?؟]|^(مين|ايه|إيه|فين|ليه|ازاي|إزاي|امتى|انت مين)/.test((t||'').trim());

connection.on('chat', async data => {
  const ev = { type:'comment', user:data.uniqueId, nickname:data.nickname, text:data.comment };
  console.log(`💬 ${ev.nickname}: ${ev.text}`);
  broadcast(ev);
  if(isQuestion(ev.text) || Math.random() < 0.12){
    const answer = await replyFor(ev.text, ev.nickname || ev.user);
    console.log(`🗣️ هيرو: ${answer}`);
    broadcast({ type:'say', text: answer });
  }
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

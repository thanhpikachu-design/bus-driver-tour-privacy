// Offline cache and single-reload updates for the web build.
// Server provides: ban.txt (build id), tep.json ({ban, trang, t: {path: [size, hash12, 1]}}).
'use strict';
const TEN = 'bdt', BAN = '0.2.0-f8c0061a53', CHO_HOI = 2500, CHO_LAY = 5000;
const G = new URL('./', location).href, SO = TEN + '.so', KHO = TEN + '.kho';
const KIEU = {
  js: 'text/javascript', mjs: 'text/javascript', css: 'text/css', json: 'application/json',
  webp: 'image/webp', png: 'image/png', jpg: 'image/jpeg', svg: 'image/svg+xml',
  mp3: 'audio/mpeg', ogg: 'audio/ogg', mp4: 'video/mp4', woff2: 'font/woff2',
  webmanifest: 'application/manifest+json', txt: 'text/plain; charset=utf-8', html: 'text/html; charset=utf-8',
};
const kieu = f => KIEU[f.split('.').pop()?.toLowerCase()] || 'application/octet-stream';

// Metadata store: current version, file manifests per version, and version pinned to each client.
const nho = {ds: new Map()};
const mo = async t => nho[t] ||= await caches.open(t);
const khoa = (loai, b = '') => `${G}_so/${loai}/${encodeURIComponent(b)}`;
const doc = async k => (await mo(SO)).match(k);
const ghi = async (k, x, type = 'text/plain') => (await mo(SO)).put(k, new Response(x, {headers: {'Content-Type': type}}));
const nay = async () => nho.nay ??= await (await doc(khoa('nay')))?.text() ?? '';
const khach = async () => nho.khach ??= await (await doc(khoa('khach')))?.json() ?? {};
const ds = async b => {
  if (b && !nho.ds.has(b)) {
    const r = await doc(khoa('ds', b));
    if (r) nho.ds.set(b, (await r.json()).t);
  }
  return nho.ds.get(b);
};
const dangMo = async () => (await clients.matchAll({includeUncontrolled: true})).map(c => c.id);
const ngu = t => new Promise(r => setTimeout(r, t));
const bam = async b => [...new Uint8Array(await crypto.subtle.digest('SHA-256', b))].slice(0, 6).map(x => x.toString(16).padStart(2, '0')).join('');

// Check for a newer complete build. Rejects offline or when server deploy is incomplete.
let dangHoi = null, dangNhan = false;
const hoi = () => dangHoi ||= (async () => {
  const r = await fetch(`${G}ban.txt?${Date.now()}`, {cache: 'no-store'});
  const b = r.ok ? (await r.text()).trim() : '';
  if (!b || b.length > 90 || b.includes('<')) throw Error('ban.txt');
  if (b !== await nay()) await nhan(b);
  return b;
})().finally(() => { dangHoi = null; dangNhan = false; });

async function nhan(b) {
  dangNhan = true;
  const [x, y] = await Promise.all([
    fetch(`${G}tep.json?b=${encodeURIComponent(b)}`, {cache: 'no-store'}),
    fetch(`${G}?b=${encodeURIComponent(b)}`, {cache: 'no-store'}),
  ]);
  const chu = await x.text(), html = await y.arrayBuffer(), d = JSON.parse(chu);
  if (!x.ok || !y.ok || d.ban !== b || d.trang !== await bam(html)) throw Error('incomplete build');
  await Promise.all([
    ghi(khoa('ds', b), chu, 'application/json'),
    ghi(khoa('trang', b), html, 'text/html; charset=utf-8'),
  ]);
  const cu = await nay();
  if (cu) {
    const m = await khach();
    for (const id of await dangMo()) m[id] ||= cu;
    await ghi(khoa('khach'), JSON.stringify(m));
  }
  await ghi(khoa('nay'), b);
  nho.nay = b;
}

// Content-addressed file fetching with hash verification.
const o = (f, ma) => `${G}${f}?h=${ma}`, dangTai = new Map();
function tai(f, [, ma]) {
  const k = o(f, ma);
  if (!dangTai.has(k)) dangTai.set(k, (async () => {
    let b = null, dung = false;
    for (const cache of ['default', 'reload']) {
      if (dung) break;
      const r = await fetch(G + f, {cache});
      if (!r.ok) throw Error(`${r.status} ${f}`);
      b = await r.blob();
      dung = await bam(await b.arrayBuffer()) === ma;
    }
    if (dung) {
      const h = {'Content-Type': kieu(f)};
      if (/\.(mp3|ogg|mp4)$/i.test(f)) h['Accept-Ranges'] = 'bytes';
      await (await mo(KHO)).put(k, new Response(b, {headers: h})).catch(() => {});
    }
    return {b, dung};
  })().finally(() => dangTai.delete(k)));
  return dangTai.get(k);
}

// Serve byte ranges (206) so Safari can play cached .mp3 files.
function tra(r, b, f) {
  const h = {'Content-Type': kieu(f)}, rng = r.headers.get('range');
  if (!rng) return new Response(b, {headers: h});
  const m = /bytes=(\d*)-(\d*)/.exec(rng);
  if (!m || (!m[1] && !m[2])) return new Response(b, {headers: h});
  const a = m[1] ? +m[1] : Math.max(0, b.size - +m[2]);
  const z = m[1] && m[2] ? Math.min(+m[2], b.size - 1) : b.size - 1;
  if (a >= b.size || a > z) return new Response(null, {status: 416, headers: {'Content-Range': `bytes */${b.size}`}});
  return new Response(b.slice(a, z + 1), {
    status: 206,
    headers: {...h, 'Content-Range': `bytes ${a}-${z}/${b.size}`, 'Content-Length': String(z - a + 1), 'Accept-Ranges': 'bytes'},
  });
}

async function moTrang(e) {
  const cu = await nay(), h = hoi();
  let b = cu;
  e.waitUntil(h.catch(() => {}));
  try {
    b = await (cu ? Promise.race([h, ngu(CHO_HOI).then(() => dangNhan ? ngu(CHO_LAY) : 0).then(() => cu)]) : h);
  } catch { /* offline: open cached build */ }
  const r = b && await doc(khoa('trang', b));
  if (!r) return fetch(e.request);
  if (e.resultingClientId) {
    const m = await khach();
    m[e.resultingClientId] = b;
    e.waitUntil(ghi(khoa('khach'), JSON.stringify(m)));
  }
  return r;
}

async function traTep(e, f) {
  const r = e.request, pin = (await khach())[e.clientId];
  const t = (await ds(pin || await nay()))?.[f];
  if (!t) return fetch(r).catch(() => Response.error());
  const c = await (await mo(KHO)).match(o(f, t[1]));
  if (c) return r.headers.has('range') ? tra(r, await c.blob(), f) : c;
  try {
    return tra(r, (await tai(f, t)).b, f);
  } catch {
    return Response.error();
  }
}

self.addEventListener('fetch', e => {
  const r = e.request, u = new URL(r.url);
  if (r.method !== 'GET' || !u.href.startsWith(G)) return;
  const f = decodeURIComponent(u.href.slice(G.length).split(/[?#]/)[0]);
  e.respondWith(r.mode === 'navigate' ? moTrang(e) : traTep(e, f));
});

// Precache entries from tep.json (ms=0 means no time budget) and clean up old files once complete.
async function giu({ban, them = [], ms = 3000}) {
  const t = await ds(ban);
  if (!t) return {con: -1};
  const co = new Set((await (await mo(KHO)).keys()).map(r => r.url));
  const can = new Set(them);
  const con = Object.entries(t).filter(([f, x]) => (x[2] || can.has(f)) && !co.has(new URL(o(f, x[1])).href));
  const hang = [...con], het = ms > 0 ? Date.now() + ms : Infinity;
  let hong = 0, xong = 0;
  await Promise.all([1, 2, 3, 4, 5].map(async () => {
    while (hang.length && Date.now() < het && hong < 4) {
      const [f, x] = hang.shift();
      await tai(f, x).then(y => y.dung ? xong++ : hong++, () => hong++);
    }
  }));
  if (xong === con.length) await don(ban);
  return {con: con.length - xong, hong};
}

async function don(b) {
  if (b !== await nay()) return;
  const m = await khach(), song = new Set(await dangMo());
  for (const id of Object.keys(m)) if (!song.has(id)) delete m[id];
  await ghi(khoa('khach'), JSON.stringify(m));
  if (Object.values(m).some(x => x !== b)) return;
  const t = await ds(b);
  if (!t) return;
  const dung = new Set(Object.entries(t).map(([f, x]) => new URL(o(f, x[1])).href));
  const k = await mo(KHO), s = await mo(SO);
  const giuLai = new Set([khoa('nay'), khoa('khach'), khoa('ds', b), khoa('trang', b)]);
  await Promise.all([
    ...(await k.keys()).filter(r => !dung.has(r.url)).map(r => k.delete(r)),
    ...(await s.keys()).filter(r => !giuLai.has(r.url)).map(r => s.delete(r)),
  ]);
}

self.addEventListener('install', e => e.waitUntil((async () => {
  try {
    const b = await hoi();
    await giu({ban: b, ms: 0});
  } catch { /* retry later via page messages or on demand */ }
  await self.skipWaiting();
})()));
self.addEventListener('activate', e => e.waitUntil((async () => {
  const ks = await caches.keys();
  await Promise.all(ks.filter(k => k !== SO && k !== KHO).map(k => caches.delete(k)));
  await self.clients.claim();
})()));

self.addEventListener('message', e => {
  const m = e.data, dap = p => e.waitUntil(p.then(x => e.ports[0]?.postMessage(x), () => e.ports[0]?.postMessage({})));
  if (m === 'doi') return self.skipWaiting();
  if (m?.v === 'hoi') dap(hoi().then(ban => ({ban})));
  if (m?.v === 'giu') dap(giu(m));
  if (m?.v === 'toi' && e.source?.id) e.waitUntil((async () => {
    const k = await khach();
    if ((k[e.source.id] || await nay()) !== m.ban) {
      k[e.source.id] = m.ban;
      await ghi(khoa('khach'), JSON.stringify(k));
    }
  })());
});

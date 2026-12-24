// node scripts/sync-equipment-catalog.mjs [--gloves-only]
// Collects public Nike.com Korea equipment/accessory catalog (장갑·비니·모자·양말·가방)
// using standard storefront GET requests (same __NEXT_DATA__ + available_gtins/v3 method).
import {existsSync, readFileSync, renameSync, writeFileSync} from 'node:fs';
import {resolve} from 'node:path';

const OUT = resolve(new URL('../nike_kr_equipment_catalog.json', import.meta.url).pathname);
const WALL_HEADERS = {'nike-api-caller-id': 'nike:dotcom:browse:wall.client:2.0'};
const CONCURRENCY = 6;
const TIMEOUT_MS = 15000;

const CATEGORIES = [
  {key: 'gloves', q: '장갑', kw: '장갑 글러브 glove', match: /장갑|글러브|미튼|glove|mitten/i},
  {key: 'beanie', q: '비니', kw: '비니 beanie', match: /비니(?!시)|beanie/i},
  {key: 'cap', q: '모자', kw: '모자 cap hat', match: /모자|캡|비니(?!시)|버킷|바이저|햇|헤드웨어|cap|hat|visor|bucket|beanie/i},
  {key: 'socks', q: '양말', kw: '양말 삭스 socks', match: /양말|삭스|크루.*세트|노쇼|앵클|sock/i},
  {key: 'bag', q: '가방', kw: '가방 bag', match: /가방|백팩|더플|토트|크로스|힙색|파우치|짐색|슬링|웨이스트|팩|트래블|케이스|bag|pack|tote|duffel|pouch|sling/i},
];

const SIZE_RANK = new Map([
  '3XS','2XS','XS','XS/S','S','S/M','M','M/L','L','L/XL','XL','XL/2XL','2XL','3XL','4XL','ONE SIZE','MISC'
].map((s, i) => [s, i]));
const sizeRank = label => {
  const key = String(label || '').toUpperCase().replace(/\s+/g, ' ').trim();
  if (SIZE_RANK.has(key)) return SIZE_RANK.get(key);
  const num = parseFloat(key);
  return Number.isFinite(num) ? 100 + num : 900;
};
const upcOk = s => /^\d{12}$/.test(s) && [...s].reduce((t, n, i) => t + Number(n) * (i % 2 ? 1 : 3), 0) % 10 === 0;
const normalizeSize = label => String(label || '')
  .replace(/원\s*사이즈/i, 'ONE SIZE')
  .replace(/^KR\s+(.+?)\s*\/\s*US\s+.+$/i, '$1')
  .trim();

function checkBlocked(res, text = '') {
  if (res.status === 403 || res.status === 429) {
    throw new Error(`Blocked by storefront (HTTP ${res.status})`);
  }
  if (text && /captcha|access denied|reference\s*#\d+/i.test(text.slice(0, 4000))) {
    throw new Error('Blocked by anti-bot/CAPTCHA challenge');
  }
}

async function fetchWall(cat) {
  const url = 'https://www.nike.com/kr/w?q=' + encodeURIComponent(cat.q);
  const res = await fetch(url, {signal: AbortSignal.timeout(TIMEOUT_MS)});
  const html = await res.text();
  checkBlocked(res, html);
  if (!res.ok) throw new Error(`Wall ${cat.q} HTTP ${res.status}`);
  const raw = html.match(/<script[^>]*id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/)?.[1];
  if (!raw) throw new Error(`Missing __NEXT_DATA__ for ${cat.q}`);
  const wall = JSON.parse(raw).props?.pageProps?.initialState?.Wall;
  const rows = [];
  const collect = groupings => {
    for (const g of groupings || []) {
      for (const p of g.products || []) rows.push(p);
    }
  };
  collect(wall?.productGroupings);
  let next = wall?.pageData?.next || '';
  let pages = 1;
  while (next && pages < 25) {
    const r2 = await fetch('https://api.nike.com' + next, {headers: WALL_HEADERS, signal: AbortSignal.timeout(TIMEOUT_MS)});
    const t2 = await r2.text();
    checkBlocked(r2, t2);
    if (!r2.ok) throw new Error(`Wall ${cat.q} page ${pages + 1} HTTP ${r2.status}`);
    const j2 = JSON.parse(t2);
    collect(j2.productGroupings);
    next = j2.pages?.next || '';
    pages++;
  }
  return rows;
}

async function fetchDetail(entry) {
  const {sku, pdpUrl, wallImg, cats, kwSet} = entry;
  const [pdpRes, availRes] = await Promise.all([
    fetch(pdpUrl, {signal: AbortSignal.timeout(TIMEOUT_MS)}),
    fetch(`https://api.nike.com/deliver/available_gtins/v3?filter=styleColor(${encodeURIComponent(sku)})&filter=merchGroup(KR)`, {signal: AbortSignal.timeout(TIMEOUT_MS)}),
  ]);
  const pdpHtml = await pdpRes.text();
  checkBlocked(pdpRes, pdpHtml);
  if (!pdpRes.ok) return null;
  const raw = pdpHtml.match(/<script[^>]*id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/)?.[1];
  if (!raw) return null;
  const sp = JSON.parse(raw).props?.pageProps?.selectedProduct;
  if (!sp || sp.styleColor !== sku || sp.statusModifier !== 'BUYABLE_BUY') return null;

  checkBlocked(availRes);
  if (!availRes.ok) throw new Error(`Stock API ${sku} HTTP ${availRes.status}`);
  const aj = await availRes.json();
  if (!Array.isArray(aj?.objects)) throw new Error(`Stock API ${sku} malformed payload`);
  const availGtins = new Set(
    aj.objects
      .filter(o => o.available === true && (!o.method || o.method === 'SHIP'))
      .map(o => String(o.gtin || '').slice(-12))
  );

  const sizes = [...(sp.sizes || [])]
    .map(s => {
      const label = normalizeSize(s.localizedLabel || s.label);
      const upc = (s.gtins || []).map(g => String(g.gtin || '').slice(-12)).find(upcOk);
      if (!label || !upc) return null;
      const avail = availGtins.has(upc);
      return {row: [label, upc, avail], rank: sizeRank(label), seq: s.sortSequence ?? 999};
    })
    .filter(Boolean)
    .sort((a, b) => a.rank - b.rank || a.seq - b.seq)
    .map(x => x.row);

  if (!sizes.some(s => s[2] === true)) return null;

  const price = Number(sp.prices?.currentPrice || 0);
  const initialPrice = Number(sp.prices?.initialPrice || 0);
  if (!price) return null;

  const imgRaw = wallImg || '';
  const img = imgRaw.includes('/t_default/')
    ? imgRaw.replace('/t_default/', '/e_trim/w_600,c_limit,f_webp,q_85/t_default/')
    : imgRaw;

  const canonical = pdpRes.url.split(/[?#]/)[0];
  const color = sp.colorDescription || '';
  const kw = [...kwSet, color].filter(Boolean).join(' ');
  return {
    sku,
    cat: cats[0],
    name: sp.productInfo?.title || entry.title || '',
    sub: sp.productInfo?.subtitle || entry.subTitle || '',
    color,
    price,
    orig: initialPrice > price ? initialPrice : 0,
    pdp: canonical.endsWith('/' + sku) ? canonical : pdpUrl.split(/[?#]/)[0],
    img,
    kw,
    sizes,
  };
}

async function mapPool(list, limit, fn) {
  const out = new Array(list.length);
  let i = 0;
  async function worker() {
    while (i < list.length) {
      const idx = i++;
      out[idx] = await fn(list[idx], idx);
    }
  }
  await Promise.all(Array.from({length: Math.min(limit, list.length)}, worker));
  return out;
}

const glovesOnly = process.argv.includes('--gloves-only');
const targets = glovesOnly ? CATEGORIES.slice(0, 1) : CATEGORIES;
const candidates = new Map();

for (const cat of targets) {
  const rows = await fetchWall(cat);
  let kept = 0;
  for (const p of rows) {
    const sku = p.productCode;
    const title = p.copy?.title || '';
    const subTitle = p.copy?.subTitle || '';
    const text = `${title} ${subTitle}`;
    if (!sku || !p.pdpUrl?.url) continue;
    if (p.productType === 'FOOTWEAR') continue;
    if (!cat.match.test(text)) continue;
    kept++;
    if (!candidates.has(sku)) {
      candidates.set(sku, {
        sku,
        title,
        subTitle,
        pdpUrl: p.pdpUrl.url,
        wallImg: p.colorwayImages?.squarishURL || '',
        cats: [cat.key],
        kwSet: new Set(cat.kw.split(/\s+/)),
      });
    } else {
      const ex = candidates.get(sku);
      if (!ex.cats.includes(cat.key)) ex.cats.push(cat.key);
      for (const tok of cat.kw.split(/\s+/)) ex.kwSet.add(tok);
    }
  }
  console.log(`WALL ${cat.key} (${cat.q}): raw=${rows.length}, matched=${kept}`);
}

const list = [...candidates.values()];
console.log(`Fetching PDP + KR stock for ${list.length} unique candidates (concurrency=${CONCURRENCY})...`);
let failures = 0;
const detailed = await mapPool(list, CONCURRENCY, async entry => {
  try { return await fetchDetail(entry); }
  catch (err) {
    if (/Blocked by/.test(err.message)) throw err;
    failures++;
    return null;
  }
});

if (list.length > 0 && failures / list.length > 0.2) {
  throw new Error(`Aborted sync: too many item failures (${failures}/${list.length})`);
}

let items = detailed.filter(Boolean);
if (!items.length) throw new Error('Aborted sync: 0 buyable items collected');
if (glovesOnly && existsSync(OUT)) {
  const prev = JSON.parse(readFileSync(OUT, 'utf8'));
  const kept = (prev.items || []).filter(it => it.cat !== 'gloves');
  items = [...items, ...kept];
}
const counts = {};
for (const item of items) counts[item.cat] = (counts[item.cat] || 0) + 1;

const now = new Date();
const kst = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Asia/Seoul',
  year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', hour12: false,
}).format(now).replace(',', '');

const payload = {
  fetchedAt: now.toISOString(),
  stamp: kst,
  scanned: list.length,
  count: items.length,
  categories: counts,
  items,
};

const json = JSON.stringify(payload);
const tmp = OUT + '.tmp';
writeFileSync(tmp, json);
renameSync(tmp, OUT);
console.log(`WROTE ${OUT} (${(Buffer.byteLength(json) / 1024).toFixed(1)} KB), count=${items.length}, failures=${failures}, categories=${JSON.stringify(counts)}`);

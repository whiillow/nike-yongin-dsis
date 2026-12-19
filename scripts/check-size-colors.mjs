// node scripts/check-size-colors.mjs · Only Node built-ins and local Chrome, no network.
import {execFileSync} from 'node:child_process';
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';

// Run inside the real checkout page so the production grouping, selection and barcode paths are exercised.
async function checkSizeColors(sources) {
  const check = (ok, message) => { if (!ok) throw Error(message); };
  const key = item => item.name && item.sub ? JSON.stringify([item.name, item.sub]) : item.sku;
  const saved = item => item.orig > item.price;
  const valid = code => /^\d{12}$/.test(code) &&
    [...code].reduce((sum, n, i) => sum + Number(n) * (i % 2 ? 1 : 3), 0) % 10 === 0;
  const filters = {small:['235-', '220', '225', '230', '235'], big:['295+', '295', '300', '305+']};
  let count = 0;
  for (const [kind, modes] of Object.entries(filters)) {
    const items = sources[kind];
    check(items.length, kind + ' catalog is empty');
    catalogs[kind].items = items;
    for (const mode of modes) {
      setCollection(kind, mode === modes[0] ? 'all' : mode);
      const expected = new Map();
      for (const item of items) {
        const sizes = item.sizes.filter(([label, code, available]) =>
          available !== false && valid(code) && item[kind].includes(label) &&
          (kind === 'small' ? +label >= 220 && +label <= 235 : +label >= 295));
        const first = sizes.find(([label]) => mode === modes[0] || (mode === '305+' ? +label >= 305 : label === mode));
        if (!first) continue;
        if (!expected.has(key(item))) expected.set(key(item), []);
        expected.get(key(item)).push({...item, first, sizes});
      }
      const groups = visibleList();
      for (const group of groups) {
        const id = key({...group, sub:group.subtitle});
        const rows = expected.get(id);
        check(rows && rows.length === group.variants.length, mode + ' group mismatch ' + id);
        rows.sort((a,b) => a.price - b.price || saved(b) - saved(a));
        check(group.sku === rows[0].sku && group.price === rows[0].price, mode + ' wrong lead ' + id);
        group.variants.forEach((p, i) => {
          const item = rows[i];
          check(p.sku === item.sku && p.price === item.price && p.imageUrl === item.img &&
            p._prefSz === item.first[0] && p.sizes.length === item.sizes.length &&
            p.sizes.every((s,j) => s.label === item.sizes[j][0] && s.upc === item.sizes[j][1] && s.avail),
            mode + ' wrong SKU, price, photo or size ' + item.sku);
          count++;
        });
        expected.delete(id);
      }
      check(!expected.size, mode + ' missing ' + [...expected.keys()][0]);
    }
  }

  // Stable tie-breaks, subtypes and stale selection must be covered even as real stock changes.
  const row = (sku, price, orig = 0, label = '220', upc = '012345678905') =>
    ({sku, price, orig, name:'Sample', sub:'신발', small:[label], sizes:[[label, upc]], img:sku + '.png'});
  const items = [row('BASE',100), row('SALE',100,120), row('TIE',100,120),
    row('OTHER',130,160,'235','036000291452'), {...row('WIDE',100),sub:'신발(와이드)'},
    {...row('SUEDE',100),name:'Sample 스웨이드'}, row('INVALID',90,0,'220','012345678901')];
  catalogs.small.items = items;
  catalogs.small.viewMode = null;
  setCollection('small');
  select(0);
  const groups = visibleList();
  check(groups.length === 3 && groups[0].variants.map(p => p.sku).join() === 'SALE,TIE,BASE,OTHER', 'subtype or tie order');
  const verify = (sku, price, size, code, total) => {
    const card = $('#cards [aria-pressed="true"]');
    const amount = el => Number(el.textContent.replace(/\D/g, ''));
    const lead = baseCur();
    const swatches = $$('#spotTxt [data-sw]');
    const badge = card.querySelector('.color-count');
    const chips = [...card.querySelectorAll('.color-chip')];
    const more = card.querySelectorAll('.color-more');
    check(lead.variants.length === total && swatches.length === (total > 1 ? total : 0) &&
      swatches.every((el,i) => el.dataset.sw === lead.variants[i].sku &&
        el.getAttribute('aria-pressed') === String(el.dataset.sw === sku)), 'wrong detail colors ' + sku);
    if (total === 1) {
      check(!badge && !chips.length && !more.length, 'single color badge ' + sku);
    } else {
      const label = total + {ko:'색', en:' colors', zh:'色', ja:'色'}[lang];
      check(badge?.getAttribute('role') === 'img' && badge.getAttribute('aria-label') === label &&
        !badge.closest('[aria-hidden="true"]'), 'wrong accessible color count ' + label);
      check(chips.length === Math.min(total,4) && chips.every((el,i) =>
        badge.contains(el) && el.dataset.sku === lead.variants[i].sku &&
        el.dataset.src === lead.variants[i].imageUrl), 'wrong card colors ' + label);
      const overflow = total > 4 ? '+' + (total - 4) : '';
      check(badge.textContent.trim() === overflow && more.length === (overflow ? 1 : 0) &&
        (!overflow || more[0].textContent === overflow), 'wrong color overflow ' + label);
    }
    check(amount(card.querySelector('.pr strong')) === lead.price &&
      card.querySelector('.box img').getAttribute('src') === lead.imageUrl, 'wrong lead card ' + sku);
    check(cur().sku === sku && $('#spotImg img').dataset.photoSku === sku &&
      $('#spotTxt .sku').firstChild.textContent === sku && amount($('#spotPr strong')) === price &&
      $('#spotImg img').getAttribute('src') === sku + '.png',
      'wrong selected product ' + sku);
    check($('#sizes [aria-pressed="true"]').dataset.sz === size, 'wrong active size ' + sku);
    openBarcode();
    check($('#bcsku').textContent.includes(sku) && amount($('#bcpr strong')) === price &&
      $('#bccode').textContent === code, 'wrong barcode detail ' + sku);
    $('#bc').close();
  };
  verify('SALE',100,'220','012345678905',4);
  $('#spotTxt [data-sw="OTHER"]').click();
  verify('OTHER',130,'235','036000291452',4);
  $('#rangeFilter [data-range="220"]').click();
  verify('SALE',100,'220','012345678905',3);
  check(!$('#spotTxt [data-sw="OTHER"]'), 'unavailable color remained selectable');
  $('#rangeFilter [data-range="all"]').click();
  verify('SALE',100,'220','012345678905',4);
  // A color beyond the fourth dot still selects its own price, stock and UPC.
  for (const total of [5,6,16]) {
    const extra = Array.from({length:total-4}, (_,i) => row('EXTRA'+i,140+i,0,'225','036000291452'));
    catalogs.small.items = [...items, ...extra];
    catalogs.small.viewMode = null;
    select(0);
    const last = extra.at(-1);
    $('#spotTxt [data-sw="' + last.sku + '"]').click();
    verify(last.sku,last.price,'225','036000291452',total);
  }
  $('#rangeFilter [data-range="225"]').click();
  verify('EXTRA0',140,'225','036000291452',12);
  $('#rangeFilter [data-range="220"]').click();
  verify('SALE',100,'220','012345678905',3);
  catalogs.big.items = [
    {...row('MID',80), small:null, big:['300'], sizes:[['300','012345678905']]},
    {...row('LONG',90), small:null, big:['295','310'], sizes:[['295','012345678905'],['310','036000291452']]}
  ];
  catalogs.big.viewMode = null;
  setCollection('big');
  select(0);
  for (const locale of ['en','zh','ja','ko']) {
    $('#langDlg [data-setlang="' + locale + '"]').click();
    check(document.documentElement.lang === locale, 'wrong language ' + locale);
    verify('MID',80,'300','012345678905',2);
  }
  $('#rangeFilter [data-range="305+"]').click();
  verify('LONG',90,'310','036000291452',1);
  $('#rangeFilter [data-range="300"]').click();
  verify('MID',80,'300','012345678905',1);

  // Exercise image decoding, sampling and the actual dot backgrounds without a CDN.
  const colors = ['rgb(205, 40, 57)', 'rgb(29, 75, 191)'];
  catalogs.small.items = colors.map((color,i) => {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="32">' +
      '<rect width="64" height="32" fill="' + color + '"/></svg>';
    return {...row('COLOR'+i,100), img:'data:image/svg+xml,' + encodeURIComponent(svg)};
  });
  catalogs.small.viewMode = null;
  setCollection('small');
  select(0);
  const chips = $$('#cards .color-chip');
  await Promise.all(chips.map(paintChip));
  check(chips.length === colors.length && chips.every((el,i) =>
    getComputedStyle(el).backgroundColor === colors[i]), 'wrong sampled dot colors');
  return 'PASS ' + count + ' eligible SKU/filter pairs, selection and barcode';
}

const read = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8');
const sources = Object.fromEntries(['small','big'].map(kind =>
  [kind, JSON.parse(read('nike_kr_' + kind + 'size_catalog.json')).items]));
const fixture = mkdtempSync(join(tmpdir(), 'dsis-size-colors-'));
try {
  const page = join(fixture, 'check.html');
  const script = `<script>
    (${checkSizeColors})(${JSON.stringify(sources).replaceAll('<', '\\u003c')}).then(
      result => { document.body.dataset.result = result; },
      error => { document.body.dataset.result = encodeURIComponent(error.stack); });
  </script>`;
  writeFileSync(page, read('index.html').replace('</body>', () => script + '</body>'));
  const dom = execFileSync(process.env.CHROME_BIN || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    ['--headless','--no-first-run','--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND',
      '--user-data-dir=' + join(fixture,'chrome'), '--dump-dom', pathToFileURL(page).href],
    {encoding:'utf8', timeout:20000, maxBuffer:8*1024*1024, stdio:['ignore','pipe','pipe']});
  const result = dom.match(/<body[^>]*data-result="([^"]+)"/)?.[1];
  if (!result?.startsWith('PASS ')) throw Error(decodeURIComponent(result || 'Size/color check did not run'));
  console.log(result);
} finally {
  rmSync(fixture, {recursive:true, force:true, maxRetries:5});
}

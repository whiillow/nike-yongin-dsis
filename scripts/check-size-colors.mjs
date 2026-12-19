// node scripts/check-size-colors.mjs · Only Node built-ins and local Chrome, no network.
import {execFileSync} from 'node:child_process';
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';

// Run inside the real checkout page so the production grouping, selection and barcode paths are exercised.
function checkSizeColors(sources) {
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
  const verify = (sku, price, size, code) => {
    const card = $('#cards [aria-pressed="true"]');
    const amount = el => Number(el.textContent.replace(/\D/g, ''));
    const lead = baseCur();
    const swatches = $$('#spotTxt [data-sw]');
    const count = lead.variants.length;
    check(swatches.length === (count > 1 ? count : 0) && (count === 1 ||
      (parseInt(card.querySelector('.color-count').textContent, 10) === count &&
       $('#spotTxt [data-sw][aria-pressed="true"]').dataset.sw === sku)), 'wrong color indicator ' + sku);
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
  verify('SALE',100,'220','012345678905');
  $('#spotTxt [data-sw="OTHER"]').click();
  verify('OTHER',130,'235','036000291452');
  $('#rangeFilter [data-range="220"]').click();
  verify('SALE',100,'220','012345678905');
  check(!$('#spotTxt [data-sw="OTHER"]'), 'unavailable color remained selectable');
  $('#rangeFilter [data-range="all"]').click();
  verify('SALE',100,'220','012345678905');
  catalogs.big.items = [
    {...row('MID',80), small:null, big:['300'], sizes:[['300','012345678905']]},
    {...row('LONG',90), small:null, big:['295','310'], sizes:[['295','012345678905'],['310','036000291452']]}
  ];
  catalogs.big.viewMode = null;
  setCollection('big');
  select(0);
  $('#rangeFilter [data-range="305+"]').click();
  verify('LONG',90,'310','036000291452');
  $('#rangeFilter [data-range="300"]').click();
  verify('MID',80,'300','012345678905');
  return 'PASS ' + count + ' eligible SKU/filter pairs, selection and barcode';
}

const read = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8');
const sources = Object.fromEntries(['small','big'].map(kind =>
  [kind, JSON.parse(read('nike_kr_' + kind + 'size_catalog.json')).items]));
const fixture = mkdtempSync(join(tmpdir(), 'dsis-size-colors-'));
try {
  const page = join(fixture, 'check.html');
  const script = `<script>
    try { document.body.dataset.result = (${checkSizeColors})(${JSON.stringify(sources).replaceAll('<', '\\u003c')}); }
    catch (error) { document.body.dataset.result = encodeURIComponent(error.stack); }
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

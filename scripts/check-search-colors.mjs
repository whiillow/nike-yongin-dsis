// node scripts/check-search-colors.mjs · Local Chrome and Node built-ins only.
import {execFileSync} from 'node:child_process';
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';

function checkSearchColors() {
  const check = (ok, message) => { if (!ok) throw Error(message); };
  // Pin this shopper's stock in memory. Daily stock changes must not invalidate the 225/230 case.
  const purple = 'IO4244-500', tan = 'IO4244-200', white = 'IO4244-201';
  const live = {};
  for (const base of [purple, 'IB4376-627', 'DR8882-100']) {
    for (const [sku,,,price,,codes] of PROD_META[base].c) {
      const allowed = sku === white ? ['230'] : base === purple ? ['225','230'] : null;
      const sizes = Z(codes).map(s => ({...s, avail:allowed ? allowed.includes(s.label) : true}));
      live[sku] = {price, sizes};
    }
  }
  live['IB4376-320'].price = 24500;
  catalogs.small.items = [purple,tan,white].map(sku => ({
    sku, name:'나이키 덩크 로우 스웨이드', sub:'여성 신발', small:['225','230'],
    pdp:'https://www.nike.com/kr/t/dunk-suede/' + sku, price:live[sku].price,
    sizes:live[sku].sizes.map(s => [s.label,s.upc,s.avail])
  }));
  catalogs.af1.items = ['DD8959-100','DD8959-001'].map((sku,i) => {
    const codes = i ? ['194954083193','194954083209'] : ['194954083346','194954083353'];
    const sizes = [['220',codes[0]],['225',codes[1]]];
    live[sku] = {price:149000, sizes:sizes.map(([label,upc]) => ({label,upc,avail:!i || label !== '220'}))};
    return {sku,name:'에어 포스 1',sub:'여성 신발',g:'women',price:149000,sizes,
      pdp:'https://www.nike.com/kr/t/af1/' + sku};
  });
  adopt({...data, extra:live});
  render();
  $('[data-act="search"]').click();
  catalogs.big.failed = true; // No unrelated file fetches from the temporary page.
  catalogs.equip.failed = true;
  function query(text, mode = 'all') {
    $('#sq').value = text;
    $('#sq').dispatchEvent(new Event('input', {bubbles:true}));
    $('#sfilters [data-sf="' + mode + '"]').click();
    return results.map(r => r.p.sku);
  }
  function open(sku, dot) {
    const i = results.findIndex(r => r.p.sku === sku);
    const selector = '#sres [data-hit="' + i + '"]' + (dot ? ' [data-color-sku="' + dot + '"]' : '');
    check($(selector), 'missing result ' + selector + ' for ' + sku);
    $(selector).click();
    check($('#bc').open && $('#bcsku').textContent.startsWith(dot || sku), 'wrong SKU on opening ' + (dot || sku));
  }
  const buttons = () => $$('#bccolors button[data-bc-sku]');
  function colors(expected) {
    const actual = buttons().map(b => b.dataset.bcSku);
    check(actual.sort().join() === [...expected].sort().join(), 'colors ' + actual + ' expected ' + expected);
    check(buttons().every(b => b.getAttribute('aria-label') && !b.disabled), 'unlabeled or disabled color');
    check($('#bccolors').hidden === !expected.length, 'wrong color strip visibility');
  }
  function verify(sku, size) {
    const selected = buttons().filter(b => b.getAttribute('aria-pressed') === 'true');
    check($('#bcsku').textContent.startsWith(sku) && (!buttons().length ||
      (selected.length === 1 && selected[0].dataset.bcSku === sku)), 'wrong selection ' + sku);
    const item = live[sku], upc = item.sizes.find(s => s.label === size && s.avail)?.upc;
    check(Number($('#bcpr strong').textContent.replace(/\D/g,'')) === item.price, 'wrong price ' + sku);
    check($('#bcsizes [aria-pressed="true"]')?.dataset.sz === size, 'wrong size ' + sku + ' ' + size);
    check(upc && $('#bccode').textContent === upc && $('#bars rect'), 'wrong barcode ' + sku + ' ' + size);
    check(!$('#bcstat')?.getClientRects().length && !$('#bc').innerText.includes('UPC-A'), 'green UPC message still visible');
  }
  const switchTo = sku => $('#bccolors [data-bc-sku="' + sku + '"]').click();
  const close = () => $('#bc [data-act="close"]').click();
  check(query(purple).join() === purple, 'exact SKU search');
  open(purple,tan);
  colors([purple,tan,white]);
  verify(tan,'225');
  const photo = $('#bcimg').src;
  switchTo(white);
  check($('#bcimg').src !== photo && $('#bcsku').textContent.startsWith(white), 'stale photo or SKU');
  check(!$('#bcsizes [aria-pressed="true"]') && !$('#bars').childElementCount &&
    !$('#bccode').textContent.trim() && $('#bc').innerText.includes('사이즈를 선택'),
    '225 unavailable, a new size must be chosen before scanning');
  $('#bcsizes [data-sz="230"]').click();
  verify(white,'230');
  switchTo(purple);
  verify(purple,'230');
  close();
  check($('#sq').value === purple && $('#searchDlg').open && results.length === 1, 'lost search');
  check(query('IO4244').join() === [purple,tan,white].join(), 'missing or reordered Dunk colors');
  open(white);
  verify(white,'230');
  close();

  check(query('IO4244','225').length === 2, 'wrong 225 count');
  open(purple);
  colors([purple,tan]);
  switchTo(tan);
  verify(tan,'225');
  close();
  check($('#sfilters [aria-pressed="true"]').dataset.sf === '225' && $('#sq').value === 'IO4244' &&
    $('#smeta').textContent.includes('2종'), 'size filter or count changed');
  check(query(purple,'230').join() === purple, 'exact SKU and size filter');
  open(purple);
  colors([purple,tan,white]);
  verify(purple,'230');
  close();
  query('IB4376-627');
  open('IB4376-627');
  switchTo('IB4376-320');
  verify('IB4376-320','ONE SIZE');
  close();
  query('DR8882-100');
  open('DR8882-100');
  colors([]);
  verify('DR8882-100',live['DR8882-100'].sizes.find(s => s.avail).label);
  close();
  check(query('','af1').length === 2, 'AF1 count');
  open('DD8959-100');
  colors(['DD8959-100','DD8959-001']);
  switchTo('DD8959-001');
  check($('#bcsizes [data-sz="220"]')?.disabled && !$('#bars').childElementCount,
    'AF1 must use live stock, not the static size list');
  close();
  // A color with only invalid UPCs must not lead to a different product's barcode.
  live[white].sizes = [{label:'230', upc:'198966168689', avail:true}];
  adopt({...data, extra:live});
  query(purple);
  check(!$('#sres [data-color-sku="' + white + '"]'), 'invalid UPC still appears as a color');
  open(purple);
  colors([purple,tan]);
  close();
  $('#searchDlg [data-act="close"]').click();
  return 'PASS search colors, size filter, stock, prices and barcode';
}

const fixture = mkdtempSync(join(tmpdir(), 'dsis-search-colors-'));
try {
  const page = join(fixture, 'check.html');
  const script = `<script>
    try { document.body.dataset.result = (${checkSearchColors})(); }
    catch (error) { document.body.dataset.result = encodeURIComponent(error.stack); }
  </script>`;
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  writeFileSync(page, html.replace('</body>', () => script + '</body>'));
  const dom = execFileSync(process.env.CHROME_BIN || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    ['--headless','--no-first-run','--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND',
      '--user-data-dir=' + join(fixture,'chrome'), '--dump-dom', pathToFileURL(page).href],
    {encoding:'utf8', timeout:20000, maxBuffer:8*1024*1024, stdio:['ignore','pipe','pipe']});
  const result = dom.match(/<body[^>]*data-result="([^"]+)"/)?.[1];
  if (!result?.startsWith('PASS ')) throw Error(decodeURIComponent(result || 'Search/color check did not run'));
  console.log(result);
} finally {
  rmSync(fixture, {recursive:true, force:true, maxRetries:5});
}

// node scripts/check-guide-products.mjs [--live] · Local Chrome, no packages.
// Only --live contacts Nike. An HTTP 200 alone cannot establish the selected style.
import {execFileSync} from 'node:child_process';
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';

function checkGuides(stock, big, small) {
  const check = (ok, message) => { if (!ok) throw Error(message); };
  const valid = u => /^\d{12}$/.test(u) && [...u].reduce((n,d,i) => n+d*(i%2?1:3),0)%10 === 0;
  const exact = (link,sku) => link?.startsWith('https://www.nike.com/kr/t/') &&
    link.endsWith('/'+sku) && !/[?#]/.test(link);
  const pegasus = 'IB1873-008', products = new Map();
  let cards = 0, codes = 0, followed;
  document.addEventListener('click', e => {
    const link = e.target.closest('#reco a');
    if (link) { e.preventDefault(); followed = link.href; }
  }, true);
  function show(category, gender, sport, i) {
    $('#tabs [data-cat="'+category+'"]').click();
    $('#gender [data-gender="'+gender+'"]').click();
    if (sport) $('#sport [data-sport="'+sport+'"]').click();
    $('#chips [data-mood="'+i+'"]').click();
  }
  // Check shopper-facing labels and tags, including those inherited from daily stock.
  const sportLabels = {
    running:['탄력 있는 쿠션','푹신한 쿠션','안정적인 지지','도로 레이스'],
    football:['짧은 인조잔디 TF','가속 MG','볼 컨트롤 MG','긴 인조잔디 AG'],
    tennis:['내구성','빠른 복귀','좌우 지지','반발력'],
    basketball:['정지와 출발','중족부 고정','발 전체 쿠션','도약'],
    training:['고중량 운동','유연한 앞꿈치','러닝과 근력']
  };
  const running = [pegasus,'HM6803-005','HJ1102-001','IM5546-800'];
  const football = ['IM5811-102','IO1485-102','HJ4564-100','IB4469-102'];
  const liters = {'FD7544-010':26,'IB4376-627':1,'FN4173-010':37,'IB4394-010':40,
    'DD0559-010':21,'IV4315-010':11,'HJ4186-010':20};
  const unsupported = /\d+\s*점|입문|초보|중급|고수|페이스\s*업|아시아\s*핏|스윙맨|가드|슈터|포지션|최상급|방풍|컴프레션/;
  function inspect(category, gender, sport) {
    show(category,gender,sport,0);
    const rows = activeFinder().moods;
    const labels = $$('#chips [data-mood]').map(b => b.textContent.trim());
    check(labels.length === rows.length, 'Missing chips '+category);
    if (sport) check(labels.join() === sportLabels[sport].join(), 'Wrong guide labels '+sport+' '+labels);
    if (category === 'equipment') {
      const skus = rows.map(row => row[1]);
      check(skus.length === {all:6,men:4,women:4,kids:2}[gender], 'Wrong equipment count '+gender);
      if (gender === 'kids') check(skus.join() === 'IV4315-010,HJ4186-010', 'Wrong kids backpacks');
      if (gender === 'all') check(skus.at(-1) === 'DD0559-010' && /공용.*21L/.test(labels.at(-1)), 'Missing unisex 21L');
    }
    rows.forEach((row,i) => {
      $('#chips [data-mood="'+i+'"]').click();
      const sku = row[1], title = $('#reco .reco-body b').textContent.replace('↗','').trim();
      const link = row[5] || LIVE_EXTRA[sku]?.pdpUrl;
      const copy = $('#reco .reco-body p').textContent;
      const poolItem = productPool(category).find(p => p.sku === sku);
      const tag = $('#reco .tag')?.textContent;
      check(tag && (!poolItem || poolItem.tag === tag), 'Missing or inconsistent guide tag '+sku);
      const text = [labels[i],$('#reco .reco-body').textContent].join(' ');
      check(!unsupported.test(text), 'Unsupported guide claim '+sku+' '+text);
      if (sport === 'running') check(sku === running[i], 'Wrong running purpose '+sku);
      if (sku === 'HJ1102-001') check(/아치/.test(copy) && /뒤꿈치/.test(copy), 'Missing Structure support');
      if (sport === 'football') {
        check(sku === football[i], 'Wrong playing surface '+sku);
        if (i === 1 || i === 2) check(/천연/.test(copy) && /인조/.test(copy), 'Incomplete MG surfaces '+sku);
      }
      if (category === 'equipment') {
        const volumes = text.match(/\d+L/g) || [];
        check(volumes.every(v => v === liters[sku]+'L') && (!liters[sku] || volumes.length), 'Wrong capacity '+sku);
      }
      if (sku === 'DD0559-010') check((!poolItem || genderOf(poolItem) === 'unisex') && !/필통|초등|키즈/.test(text), 'Wrong 21L features');
      if (sku === 'IB4376-627') check(!/어린이|키즈|초등/.test(text), 'Unisex waist pack shown as kids');
      if (sku === 'IB4394-010') check(!/남성용|여성용|신발 전용/.test(text), 'Wrong duffel claim');
      if (sport === 'running' && i === 0)
        check(sku === pegasus && title.includes('페가수스 42'), 'Wrong entry shoe '+sku+' '+title);
      check(title && $('#reco .sku span').textContent === sku, 'Wrong guide '+sku);
      if (link) check(exact(link,sku), 'Wrong product URL '+sku+' '+link);
      if (sport) check(exact(row[5],sku), 'Missing sport URL '+sku);
      if (sku === 'IH7421-100') check(!link.includes('0EqhIqaQ'), 'Retired Caitlin URL opens IH7421-700');
      for (const a of $$('#reco a')) check(exact(a.href,sku), 'Wrong destination '+a.href);
      const button = $('#reco [data-recobc]');
      if (sku === pegasus && button) {
        const a = $('#reco .reco-pdp');
        check(a && a.target === '_blank' && a.relList.contains('noopener'), 'Missing Pegasus detail link');
        followed = null;
        a.click();
        check(followed === a.href && !$('#bc').open, 'Title opened a barcode');
      }
      const sizes = [];
      followed = null;
      $('#reco .reco-body p').click();
      if (button) {
        check(button.dataset.recobc === sku && !followed && $('#bc').open &&
          $('#bcsku').textContent.startsWith(sku) && $('#bcname').textContent === title,
          'Wrong barcode product '+sku);
        check($('#bcsku').textContent.includes(tag) && !unsupported.test($('#bcsku').textContent), 'Wrong barcode tag '+sku);
        for (const size of $$('#bcsizes button:not(:disabled)')) {
          size.click();
          const code = $('#bccode').textContent, label = size.dataset.sz;
          check(valid(code) && $('#bars rect') && bcItem.sizes.some(s => s.avail && s.label === label && s.upc === code),
            'Wrong barcode '+sku+' '+label);
          sizes.push([label,code]);
          codes++;
        }
        check(sizes.length, 'No buyable size '+sku);
        $('#bc [data-act="close"]').click();
      } else {
        check(!$('#bc').open && (exact(followed,sku) || (!followed && $('#reco .oos'))), 'Unsafe fallback '+sku);
      }
      products.set(sku,{sku,link,title,sizes});
      cards++;
    });
  }
  const extra = {...stock.items,...stock.recommended,...stock.extra};
  for (const fresh of [false,true]) {
    if (fresh) {
      catalogs.big.items = big;
      catalogs.small.items = small;
      adopt({...stock.fullData,extra});
      render();
    }
    for (const sport of SPORTS) inspect('footwear','all',sport);
    inspect('footwear','kids');
    for (const gender of ['all','kids']) inspect('apparel',gender);
    for (const gender of ['all','men','women','kids']) inspect('equipment',gender);
  }
  check(cards === 90 && products.size === 37, 'Unexpected guide coverage '+cards+'/'+products.size);

  // A refreshed catalog can drop a shoe or contain a URL for a different style.
  const wrong = 'https://www.nike.com/kr/t/other/FD2722-002';
  delete extra[pegasus];
  const others = big.filter(r => r.sku !== pegasus);
  for (const rows of [others,[...others,{sku:pegasus,pdp:wrong,sizes:[['250','198960772157',true]]}]]) {
    catalogs.big.items = rows;
    show('footwear','all','running',0);
    followed = null;
    $('#reco .reco-body p').click();
    check(!$('#bc').open && !$('#reco [data-recobc]') && exact(followed,pegasus), 'Missing Pegasus fallback');
  }
  extra['IF5888-100'] = {active:false,pdpUrl:wrong,sizes:[]};
  adopt({...stock.fullData,extra});
  show('apparel','all',null,0);
  check(!$('#reco [data-recobc]') && !$('#reco a') && $('#reco .oos'), 'Unsafe unavailable apparel link');
  return {cards,codes,products:[...products.values()]};
}

const read = name => readFileSync(new URL('../'+name,import.meta.url),'utf8');
const stock = JSON.parse(read('nike_kr_live_stock.json'));
const items = kind => JSON.parse(read('nike_kr_'+kind+'size_catalog.json')).items;
const fixture = mkdtempSync(join(tmpdir(),'dsis-guide-'));
let result;
try {
  const page = join(fixture,'check.html');
  const args = JSON.stringify([stock,items('big'),items('small')]).replaceAll('<','\\u003c');
  const script = `<script>
    try { document.body.dataset.result = encodeURIComponent(JSON.stringify((${checkGuides})(...${args}))); }
    catch (error) { document.body.dataset.result = encodeURIComponent(JSON.stringify({error:error.stack})); }
  </script>`;
  writeFileSync(page,read('index.html').replace('</body>',() => script+'</body>'));
  const dom = execFileSync(process.env.CHROME_BIN || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    ['--headless','--no-first-run','--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND',
      '--user-data-dir='+join(fixture,'chrome'),'--dump-dom',pathToFileURL(page).href],
    {encoding:'utf8',timeout:30000,maxBuffer:8*1024*1024,stdio:['ignore','pipe','pipe']});
  result = JSON.parse(decodeURIComponent(dom.match(/<body[^>]*data-result="([^"]+)"/)?.[1] || '{}'));
  if (!result.products) throw Error(result.error || 'Guide check did not run');
  console.log('PASS',result.cards,'guide views,',result.products.length,'products,',result.codes,'size barcodes');
} finally {
  rmSync(fixture,{recursive:true,force:true,maxRetries:5});
}

async function checkNike({sku,link,sizes}) {
  if (!link) throw Error('UNVERIFIED no official URL');
  const response = await fetch(link,{signal:AbortSignal.timeout(15000)});
  if (!response.ok) throw Error(([404,410].includes(response.status)?'MISSING':'UNVERIFIED')+' HTTP '+response.status);
  const html = await response.text();
  const raw = html.match(/<script[^>]*id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/)?.[1];
  const product = raw && JSON.parse(raw).props?.pageProps?.selectedProduct;
  if (!product?.styleColor) throw Error('UNVERIFIED no selected Nike style');
  if (product.styleColor !== sku || !response.url.endsWith('/'+sku))
    throw Error('WRONG STYLE '+product.styleColor+' at '+decodeURI(response.url));
  if (product.statusModifier !== 'BUYABLE_BUY' && sizes.length)
    throw Error('CHECK STOCK '+product.statusModifier);
  const official = new Map(product.sizes.map(s => [
    s.localizedLabel.replace('원 사이즈','ONE SIZE').replace(/^KR (.+) \/ US .+$/,'$1'),
    s.gtins.map(v => v.gtin.slice(-12))
  ]));
  for (const [label,code] of sizes) {
    if (!official.get(label)?.includes(code)) throw Error('WRONG UPC at size '+label);
  }
  console.log(response.redirected?'REDIRECT':'OK',sku,product.productInfo.fullTitle,product.statusModifier);
}
if (process.argv.includes('--live')) {
  for (const product of result.products) {
    try { await checkNike(product); }
    catch (error) { console.error(product.sku,error.message); process.exitCode = 1; }
  }
}

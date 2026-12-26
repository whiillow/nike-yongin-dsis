// node scripts/check-i18n-sizes.mjs [local kiosk URL] · Node, playwright-core and Chrome
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
const {chromium} = createRequire(import.meta.url)('playwright-core');
const url = process.argv[2] || 'http://localhost/';

// Independent spot checks, including gaps in EU sizes and repeated KR rows.
function checkCharts() {
  const test = (gender, label, en, zh, ja, extra={}, department='footwear') => {
    const p={department,gender}, s={label,...extra};
    for (const [locale,primary] of Object.entries({ko:label,en,zh,ja})) {
      lang=locale;
      const expected=lang==='ko'?label:primary?primary+' (KR '+label+')':'KR '+label;
      if (sizeText(p,s)!==expected) throw Error([gender,locale,label,expected,sizeText(p,s)].join(' / '));
    }
  };
  for (const [kr,us,eu,jp] of [
    ['250','7','40','25.0'],['260','8','41','26.0'],['265','8.5','42','26.5'],
    ['270','9','42.5','27.0'],['275','9.5','43','27.5'],['280','10','44','28.0'],
    ['290','11','45','29.0'],['295','11.5','45.5','29.5'],['300','12','46','30.0'],
    ['305','12.5','47','30.5'],['330','15','49.5','33.0']
  ]) test('men',kr,'US M '+us,'EU '+eu,jp+'cm');
  test('unisex','250','US M 7','EU 40','25.0cm');
  test('unisex','250','US W 8.5','EU 40','25.0cm',{usSize:'US W 8.5'});
  for (const [kr,us,eu,jp] of [
    ['220','5','35.5','22.0'],['230','6','36.5','23.0'],['235','6.5','37.5','23.5'],
    ['240','7','38','24.0'],['250','8','39','25.0'],['260','9','40.5','26.0']
  ]) test('women',kr,'US W '+us,'EU '+eu,jp+'cm');
  test('kids','80','US 2C','EU 17','8.0cm');
  test('kids','165','US 10.5C','EU 27.5','16.5cm');
  test('kids','200','US 1Y','EU 32','20.0cm');
  test('kids','230','US 4Y','EU 36','23.0cm');
  test('kids','235','US 4.5Y','EU 36.5','23.5cm',{usSize:'4.5Y'});
  test('kids','235','US 5Y','EU 37.5','23.5cm',{sku:{label:'5Y'}});
  test('kids','240','US 6Y','EU 38.5','24.0cm',{us:'US 6Y'});
  test('kids','250','US 7Y','EU 40','25.0cm');
  test('men','240','US M 6','EU 38.5','24.0cm',{usSize:'M 6'});
  for (const [fit,label] of [['kids','235'],['kids','240'],['women','210'],['men','235'],
    ['men','240'],['men','271'],['unknown','270'],[undefined,'270'],['kids','255']]) test(fit,label);
  test('kids','235',null,null,null,{usSize:'6Y'});
  test('women','250',null,null,null,{usSize:'8.5'});
  for (const label of ['S','M','L','250']) test('men',label,null,null,null,{},'apparel');
  for (const label of ['OS','ONE SIZE','FREE']) test('unisex',label,'One Size','均码','ワンサイズ',{},'equipment');
  test('men','240 - 270',null,null,null,{},'equipment');
  lang='en';
  const row={sku:'TEST',name:'Test',small:['230'],sizes:[['230','012345678905']]};
  for (const [sub,expected] of [['여성 신발','US W 6'],['신발',''],['남성 여성 신발','']]) {
    const p=sizeProduct({...row,sub},'235-');
    if (localSize(p,p.sizes[0])!==expected) throw Error('Wrong size catalog fit '+sub);
  }
  lang='ko';
}

// Measure all rows, even disabled ones. Mobile has a page scroll but no nested size scroll.
function checkLayout(sheet) {
  const grid=$(sheet?'#bcsizes':'#sizes'), scope=$(sheet?'#bc':'.spot');
  const rect=el=>el.getBoundingClientRect();
  const require=(ok,msg)=>{if(!ok)throw Error([innerWidth,lang,cur()?.sku,grid.id,msg].join(' '))};
  if (!sheet && innerWidth<700 && !collection) scope.scrollIntoView({block:'start'});
  const top=sheet?0:rect($('#scroll')).top, bottom=sheet?innerHeight:rect($('.bar')).top;
  const buttons=[...grid.querySelectorAll('button')];
  require(buttons.length===(sheet&&bcItem?bcItem:cur()).sizes.length,'missing sizes');
  require(grid.scrollHeight<=grid.clientHeight+1 && grid.scrollWidth<=grid.clientWidth+1,'nested scroll');
  require($('#scroll').scrollWidth<=$('#scroll').clientWidth+1,'horizontal page overflow');
  if (sheet) require(scope.scrollHeight<=scope.clientHeight+1 && scope.scrollWidth<=scope.clientWidth+1,'sheet overflow');
  const elements=sheet?[$('#bcsize'),$('#bccode'),$('#bars'),$('#bcLang'),$('#bcname')]:
    [$('#stock span'),$('#stock small'),$('#stock a')];
  const boxes=[];
  for (const el of [...buttons,...elements.filter(Boolean)]) {
    const r=rect(el);
    require(r.width>0 && r.height>0 && r.left>=0 && r.right<=innerWidth+1 && r.top>=top-1 && r.bottom<=bottom+1,
      'offscreen '+el.textContent);
    // Use text bounds so enlarged, transparent tap targets don't count as clipped text.
    const text=document.createRange();
    text.selectNodeContents(el);
    for (const line of text.getClientRects()) {
      require(line.left>=r.left-1 && line.right<=r.right+1 && line.top>=r.top-1 && line.bottom<=r.bottom+1,
        'clipped '+el.textContent);
    }
    require(!boxes.some(b=>r.left<b.right && r.right>b.left && r.top<b.bottom && r.bottom>b.top),'overlap '+el.textContent);
    boxes.push(r);
  }
  const cta=$('.dock .cta-label');
  require(cta.scrollWidth<=cta.clientWidth+1 && cta.scrollHeight<=cta.clientHeight+1 &&
    rect(cta).height<=rect($('.dock .cta')).height,'clipped summary');
  return buttons.length;
}

async function check(width,height) {
  const page=await browser.newPage({viewport:{width,height},hasTouch:true,locale:'ko-KR',reducedMotion:'reduce',serviceWorkers:'block'});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text())});
  if (!process.argv[2]) await page.route('http://localhost/**',route=>{
    const path=new URL(route.request().url()).pathname.slice(1)||'index.html';
    if (!/^(index\.html|nike_kr_\w+\.json|manifest\.json|assets\/[\w/.-]+)$/.test(path)) return route.fulfill({status:404});
    return route.fulfill({path:fileURLToPath(new URL('../'+path,import.meta.url))});
  });
  await page.addInitScript(()=>{Math.random=()=>0.5});
  await page.goto(url);
  await page.waitForFunction(()=>data.extra && catalogs.af1.items.length && catalogs.big.items.length);
  await page.evaluate(()=>document.fonts.ready);
  await page.addStyleTag({content:'*,*::before,*::after{transition:none!important;animation:none!important;scroll-behavior:auto!important}'});
  await page.evaluate(checkCharts);
  const tap=selector=>page.locator(selector).tap();
  const change=async locale=>{
    await tap('#bcLang');
    await tap('[data-setlang="'+locale+'"]');
    await page.waitForFunction(()=>!$('#langDlg').open && !ignorePop);
  };
  const close=async()=>{
    await tap('#bcBack');
    await page.waitForFunction(()=>!$('#bc').open && !ignorePop && !history.state?.dsisDepth);
  };
  let count=0;
  for (const [c,g,preferred,en,zh,ja] of [
    ['footwear','men','270','US M 9','EU 42.5','27.0cm'],
    ['footwear','women','250','US W 8','EU 39','25.0cm'],
    ['footwear','kids','230','US 4Y','EU 36','23.0cm'],
    ['apparel','all','L','KR L','KR L','KR L'],
    ['equipment','all','ONE SIZE','One Size','均码','ワンサイズ']
  ]) {
    // Exercise an available live SKU, even if the daily snapshot changes.
    const original=await page.evaluate(({c,g,preferred})=>{
      select(0,c,'top5',{reset:true});
      genderFilter=g;
      const list=visibleList();
      const best=list.findIndex(p=>p.sizes.some(s=>s.avail&&s.label===preferred));
      select(Math.max(best,0));
      const p=cur(), sizes=p.sizes.filter(s=>s.avail);
      const s=sizes.find(s=>s.label===preferred)||sizes.at(-1);
      $('#sizes [data-upc="'+s.upc+'"]').click();
      return [p.sku,s.label,s.upc];
    },{c,g,preferred});
    await tap('.dock .cta');
    const bars=await page.locator('#bars').innerHTML();
    assert.ok(bars.includes('<rect'));
    for (const locale of ['ko','en','zh','ja','ko']) {
      if (await page.locator('html').getAttribute('lang')!==locale) await change(locale);
      const state=await page.evaluate(()=>{
        const selected=$('#sizes [aria-pressed=true]'), bc=$('#bcsizes [aria-pressed=true]');
        const expected=sizeText(cur(),cur().sizes.find(s=>s.upc===selected.dataset.upc));
        return [lang,cur().sku,sz,$('#bccode').textContent,selected.dataset.sz,bc.dataset.sz,bc.dataset.upc,
          $('#bcsku').textContent.includes(cur().sku),$('.cta-label').textContent.includes(expected),
          $('#bcsize').firstChild.textContent===expected,bc.innerText===selected.innerText,
          !!$('#stock small')===(lang!=='ko')];
      });
      const [sku,kr,upc]=original;
      assert.deepEqual(state,[locale,sku,kr,upc,kr,kr,upc,true,true,true,true,true]);
      if (kr===preferred) {
        const primary={ko:kr,en,zh,ja}[locale];
        const label=locale==='ko'||c==='apparel'?primary:primary+'\nKR '+kr;
        assert.equal(await page.locator('#bcsizes [aria-pressed=true]').innerText(),label);
      }
      assert.equal(await page.locator('#bars').innerHTML(),bars);
      count+=await page.evaluate(checkLayout,true);
      count+=await page.evaluate(checkLayout,false);
    }
    await close();
  }
  // The longest available size run and the search color strip must fit together.
  const longRun=await page.evaluate(()=>{
    const p=productPool('footwear').filter(p=>searchSwatches(p).length>1).sort((a,b)=>b.sizes.length-a.sizes.length)[0];
    openSearchBarcode({p,c:'footwear',mode:'all'});
    return p.sku;
  });
  await page.locator('#bcsizes button:enabled').last().tap();
  const code=await page.locator('#bccode').textContent();
  for (const locale of ['en','zh','ja','ko']) {
    await change(locale);
    assert.equal(await page.evaluate(()=>bcItem.sku),longRun);
    assert.equal(await page.locator('#bccode').textContent(),code);
    count+=await page.evaluate(checkLayout,true);
  }
  await close();
  // Synthetic metadata distinguishes two UPCs sharing KR 235 without guessing from their order.
  await page.evaluate(()=>{
    const item=af1ItemToProd(catalogs.af1.items.find(p=>p.g==='kids'));
    openBarcode({...item,sizes:[{label:'235',upc:'012345678905',avail:true,usSize:'4.5Y'},
      {label:'235',upc:'036000291452',avail:true,usSize:'5Y'}]});
  });
  await tap('#bcsizes button:last-child');
  for (const [locale,text] of [['en','US 5Y'],['zh','EU 37.5'],['ja','23.5cm'],['ko','235']]) {
    await change(locale);
    assert.equal(await page.locator('#bccode').textContent(),'036000291452');
    assert.equal(await page.locator('#bcsizes button:last-child').getAttribute('aria-pressed'),'true');
    assert.equal(await page.locator('#bcsize').evaluate(el=>el.firstChild.textContent),locale==='ko'?text:text+' (KR 235)');
  }
  await close();
  assert.deepEqual(errors,[]);
  await page.close();
  console.log('PASS',width+'x'+height,count,'size buttons, charts, same SKU/KR/UPC and barcode, no clipping or console errors');
}

const browser=await chromium.launch(process.env.CHROME_BIN?{executablePath:process.env.CHROME_BIN}:{channel:'chrome'});
try {
  await Promise.all([check(800,1280),check(1280,800),check(390,844)]);
} finally {
  await browser.close();
}

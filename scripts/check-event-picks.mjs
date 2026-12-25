// Node, playwright-core and Chrome. Pass the local kiosk URL and an optional screenshot folder.
import assert from 'node:assert/strict';
import {mkdirSync} from 'node:fs';
import {createRequire} from 'node:module';
import {join} from 'node:path';
import {checkCutouts} from './check-cutouts.mjs';
const {chromium} = createRequire(import.meta.url)('playwright-core');
const [, , url, output] = process.argv;
assert.match(url || '', /^https?:\/\//);
if (output) mkdirSync(output, {recursive:true});

const starts = {
  W1:'2026-12-26', W2:'2027-01-09', W3:'2027-01-23', LUN:'2027-02-06',
  W4:'2027-02-10', W5:'2027-02-20', default:'2027-03-06'
};
const categories = ['footwear','apparel','equipment'];

async function check(width,height) {
  const size = width+'x'+height;
  const page = await browser.newPage({viewport:{width,height}, locale:'ko-KR', timezoneId:'America/Los_Angeles',
    serviceWorkers:'block', reducedMotion:'reduce', hasTouch:true});
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.setDefaultTimeout(10000);
  const tap = selector => page.locator(selector).tap();
  // Hold the clock just before launch. Previews must override the local day only inside Event Picks.
  await page.clock.setFixedTime(new Date('2026-12-25T16:00:00+09:00'));
  const shot = async name => {
    if (!output) return;
    await page.waitForFunction(() => [...document.querySelectorAll('#cards .box img,#spotImg img,.reco-thumb img')]
      .every(img => img.complete && img.naturalWidth && img.src!==NOIMG));
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(400);
    await page.screenshot({path:join(output,'after-'+size+'-'+name+'.png')});
  };
  let cards=0, variants=0, sizes=0;
  for (const id of Object.keys(starts)) {
    const target = new URL(url);
    if (id!=='default') target.searchParams.set('wave',id);
    await page.goto(target.href,{waitUntil:'domcontentloaded'});
    await page.waitForFunction(()=>data.extra && ['big','af1','equip'].every(k=>catalogs[k].items.length));
    assert.equal(await page.locator('#waveToggle,#waveBody,#waveChips').count(),0);
    assert.equal(await page.locator('header .tools button:visible').count(),3);
    assert.ok(await page.locator('.hero-title').isVisible());
    assert.equal(await page.locator('#eventTheme').textContent(),'');
    if (id==='default') await shot('home');
    await tap('[data-shelf=recommended]');
    await page.waitForFunction(()=>!catalogs.small.pending);
    assert.equal(await page.locator('#eventTheme').isVisible(),id!=='default');
    for (const category of categories) {
      if (category!=='footwear') await tap('[data-cat='+category+']');
      const list = await page.evaluate(() => visibleList().map(p=>p.sku));
      assert.equal(list.length,5);
      assert.equal(new Set(list).size,5);
      if (id!=='default') await page.evaluate(()=>{
        for (const g of ['men','women','kids']) {
          const pool=productPool(cat).filter(p=>matchesGender(p,cat,g));
          const picks=eventShelf(cat,pool,g);
          if (new Set(picks.map(p=>p.sku)).size!==5 || !picks.every(p=>matchesGender(p,cat,g)&&eventStock(p))) {
            throw Error('Invalid filtered shelf '+cat+' '+g);
          }
        }
      });
      assert.deepEqual(await page.locator('#cards .sku>span:first-child').allTextContents(),list);
      await shot(id+'-'+category);
      console.log('PASS',size,id,category,list.join(' '));
      for (const [i,sku] of list.entries()) {
        await tap('#cards [data-card="'+i+'"]');
        const result = await page.evaluate(sku=>{
          const p=cur(), live=LIVE_EXTRA[sku];
          const row=[...catalogs.small.items,...catalogs.big.items,...catalogs.equip.items].find(x=>x.sku===sku);
          const source=live || row;
          const valid=code=>/^\d{12}$/.test(code) && [...code].reduce((n,d,i)=>n+d*(i%2?1:3),0)%10===0;
          const stock=live?live.sizes:row.sizes.map(([label,upc,avail])=>({label,upc,avail:avail!==false}));
          if (p.sku!==sku || source.active===false || p.price!==source.price || !(p.price>0)) throw Error('Stock or price '+sku);
          const original=source.fullPrice||source.orig;
          if (original>source.price && p.originalPrice!==original) throw Error('Discount '+sku);
          const buttons=$$('#sizes button');
          if (buttons.length!==stock.length) throw Error('Size count '+sku);
          const bottom=$('.bar').getBoundingClientRect().top;
          for (const [i,b] of buttons.entries()) {
            const s=stock[i], rect=b.getBoundingClientRect();
            if (b.dataset.sz!==s.label || b.disabled===!!(s.avail&&valid(s.upc))) throw Error('Size '+sku+' '+s.label);
            if (rect.bottom>bottom+1 || rect.top<0 || rect.left<0 || rect.right>innerWidth) throw Error('Clipped size '+sku+' '+s.label);
          }
          const codes=stock.filter(s=>s.avail && valid(s.upc));
          if (!codes.length) throw Error('No buyable sizes '+sku);
          return {last:codes.at(-1).upc,count:codes.length};
        },sku);
        cards++;
        sizes+=result.count;
        await page.locator('#sizes button:enabled').last().tap();
        await tap('.dock .cta');
        assert.equal(await page.locator('#bccode').textContent(),result.last,sku);
        assert.ok(await page.locator('#bars rect').count()>0);
        await tap('#bcBack');
        await page.waitForFunction(()=>!history.state?.dsisDepth && !document.querySelector('#bc').open);
        const colors=page.locator('#spotTxt [data-sw][aria-pressed=false]');
        if (await colors.count()) {
          const sw=colors.first(), alt=await sw.getAttribute('data-sw');
          await sw.tap();
          assert.ok(await page.evaluate(alt=>cur().sku===alt && LIVE_EXTRA[alt].active!==false &&
            LIVE_EXTRA[alt].sizes.some(scannable) && cur().price===LIVE_EXTRA[alt].price,alt));
          assert.equal(new Set(await page.locator('#cards .sku>span:first-child').allTextContents()).size,5);
          variants++;
        }
      }
    }
    await tap('.top [data-act=home]');
    assert.ok(await page.evaluate(()=>cat==='footwear' && shelfMode==='top5' && !$('#eventTheme').textContent));
    if (id==='W3') {
      // A newly sold-out catalog SKU and an inactive overlay must both be replaced on sync.
      await tap('[data-shelf=recommended]');
      await page.evaluate(()=>{
        const extra={...data.extra};
        const [a,b,c]=visibleList();
        extra[a.sku]={...a,active:false};
        extra[b.sku]={...b,sizes:[]};
        extra[c.sku]={...c,sizes:[{label:'240',avail:true,upc:'invalid'}]};
        adopt({...data,extra});
        render();
        const items=visibleList();
        if (items.length!==5 || items.some(p=>[a,b,c].some(x=>x.sku===p.sku))) throw Error('Stock fallback failed');
      });
    }
  }
  await tap('[data-shelf=recommended]');
  let previous='default';
  for (const [id,start] of Object.entries(starts)) {
    const midnight=Date.parse(start+'T00:00:00+09:00');
    for (const [time,expected] of [[midnight-1,previous],[midnight,id]]) {
      await page.clock.setFixedTime(new Date(time));
      const active=await page.evaluate(()=>{
        render();
        const title=$('#eventTheme').textContent;
        return title ? EVENT_WAVES.find(w=>w.names[0]===title)?.id : 'default';
      });
      assert.equal(active,expected);
    }
    previous=id;
  }
  assert.deepEqual(errors,[]);
  console.log('PASS',size,cards,'cards/barcodes,',sizes,'buyable sizes,',variants,'swatches, Home, Back, KST boundaries, stock fallback, zero JS errors');
  await page.close();
}
const browser = await chromium.launch(process.env.CHROME_BIN ? {executablePath:process.env.CHROME_BIN} : {channel:'chrome'});
try {
  await checkCutouts(browser);
  await Promise.all([check(800,1280),check(1280,800)]);
} finally {
  await browser.close();
}

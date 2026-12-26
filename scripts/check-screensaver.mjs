// node scripts/check-screensaver.mjs http://127.0.0.1:8080/ (Chrome + playwright-core)
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const {chromium} = createRequire(import.meta.url)('playwright-core');
const url = process.argv[2];
assert.match(url || '', /^https?:\/\//);
const coats = ['IO9004-010','IO9125-507'], shoes = ['CW2288-111','HQ0458-004'];
const views = [
  ['IO9004-010','IO9004-010-back','IO9004-010-hood','IO9004-010-hem','IO9004-010-packable'],
  ['IO9125-507','IO9125-507-back','IO9125-507-baffle','IO9125-507-hood','IO9125-507-packable']
];
const shoeViews = [
  'CW2288-111','CW2288-111-pair','CW2288-111-top','CW2288-111-heel','CW2288-111-outsole',
  'HQ0458-004','HQ0458-004-side','HQ0458-004-top','HQ0458-004-heel','HQ0458-004-outsole'
];
const prices = ['463,200원 · -20%','463,200원 · -20%','149,000원','199,000원'];
const browser = await chromium.launch(process.env.CHROME_BIN ? {executablePath:process.env.CHROME_BIN} : {channel:'chrome'});
const errors = [];
async function kiosk({offlineReload=false,...options} = {}) {
  const page = await browser.newPage({viewport:{width:800,height:1280},hasTouch:true,locale:'ko-KR',...options});
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => {
    if (m.type() !== 'error') return;
    // The live stock request is deliberately network-only even on offline startup.
    if (offlineReload && m.text().includes('ERR_INTERNET_DISCONNECTED') &&
        m.location().url.startsWith(new URL('nike_kr_live_stock.json?',url).href))
      return console.log('Offline reload: live stock unavailable as expected');
    errors.push(m.text());
  });
  return page;
}

async function offline() {
  const page = await kiosk({reducedMotion:'reduce',offlineReload:true});
  const now = Date.now();
  await page.clock.install({time:now});
  await page.clock.pauseAt(now + 1000);
  await page.goto(url);
  await page.waitForFunction(() => navigator.serviceWorker.controller);
  await page.context().setOffline(true);
  const reload = await page.reload();
  assert.ok(reload.ok() && reload.fromServiceWorker());
  await page.evaluate(async ({jackets,shoes}) => {
    const shell = 'yongin-dsis-v104-shell';
    if (navigator.onLine || !await caches.match('./index.html',{cacheName:shell}) ||
        !(await fetch('./index.html',{cache:'no-store'})).ok) throw Error('Missing offline v104 shell');
    window.shoeBounds = {};
    for (const sku of jackets.concat(shoes)) {
      const photo = await fetch('./lookbook/images/' + sku + '.webp',{cache:'no-store'});
      if (!photo?.ok) throw Error('Missing precached photo ' + sku);
      const bitmap = await createImageBitmap(await photo.blob());
      if (bitmap.width < 2048 || bitmap.width * 5 !== bitmap.height * 4) throw Error('Unexpected photo size ' + sku);
      if (shoes.includes(sku)) {
        const ctx = new OffscreenCanvas(256,320).getContext('2d');
        ctx.drawImage(bitmap,0,0,256,320);
        const rgba = ctx.getImageData(0,0,256,320).data;
        let left=256, right=0, top=320, bottom=0;
        for (let i=0; i<256*320; i++) {
          if (!rgba[i*4+3]) continue;
          const x=i%256, y=Math.floor(i/256);
          left=Math.min(left,x); right=Math.max(right,x+1);
          top=Math.min(top,y); bottom=Math.max(bottom,y+1);
        }
        if (!left || !top || right===256 || bottom===320 || right<=left || bottom<=top)
          throw Error('Empty or non-transparent shoe border ' + sku);
        shoeBounds[sku] = [left/256,top/320,right/256,bottom/320];
      }
      bitmap.close();
    }
    document.querySelector('.saver-btn').click();
  }, {jackets:views.flat(),shoes:shoeViews});
  await page.waitForSelector('.winter-pair',{state:'attached'});
  const seen = new Set();
  for (let i=0;i<shoeViews.length;i++) {
    // Sample after the scheduled swap and its possible two-second stagger.
    if (i) await page.clock.runFor(i===1 ? 9400 : 7200);
    const file = await page.locator('.winter-shoe img').evaluate(img => img.src.split('/').pop().slice(0,-5));
    seen.add(file);
    await layout(page);
  }
  assert.deepEqual(seen,new Set(shoeViews));
  console.log('PASS v104 offline reload, 20 studio photos, 2048px or wider, transparent shoe borders, 10 shoe views × 5 viewports');
  await page.context().close();
}

async function gestures() {
  const page = await kiosk();
  await page.goto(url);
  await page.waitForSelector('body[data-ready="1"]');
  for (const [width,height] of [[390,844],[1280,800],[1920,1080],[800,1280]]) {
    await page.setViewportSize({width,height});
    const button = page.locator('.saver-btn');
    assert.equal((await button.innerText()).trim(),'화면보호기');
    const box = await button.boundingBox(), home = await page.locator('.tools .home-btn').boundingBox();
    assert.ok(box.height >= (width < 700 ? 44 : 48));
    const gap = home.x - box.x - box.width;
    assert.ok(box.x >= 0 && gap >= 6 && gap <= 12, width + ' button gap ' + gap);
    assert.ok(Math.abs(box.y + box.height/2 - home.y - home.height/2) < 1);
    await page.locator('.top button').evaluateAll((buttons,h) => {
      for (const button of buttons) {
        const r = button.getBoundingClientRect();
        const items = [...button.children].map(el => el.getBoundingClientRect()).filter(r => r.width);
        if (r.height !== h || Math.abs(items[0].left + items.at(-1).right - r.left - r.right) > 2 ||
            items.some(i => Math.abs(i.top + i.bottom - r.top - r.bottom) > 2))
          throw Error('Header alignment ' + button.dataset.act);
      }
    },box.height);
    assert.ok(await page.locator('.top').evaluate(el => el.scrollWidth <= el.clientWidth));
  }
  const box = await page.locator('.saver-btn').boundingBox();
  const tap = () => page.touchscreen.tap(box.x + box.width/2,box.y + box.height/2);
  await page.evaluate(() => {
    window.taps = 0;
    document.addEventListener('click', () => window.taps++);
    document.querySelector('.saver-btn').addEventListener('click', () => window.start = performance.now());
  });
  await tap();
  const open = () => page.locator('#attract[open]').count();
  assert.equal(await open(),1);
  await tap();
  const early = await page.evaluate(() => performance.now() - window.start);
  assert.ok(early < 400 && await open(), 'Premature touch at ' + early);
  await page.waitForTimeout(450);
  await tap();
  const start = await page.evaluate(() => performance.now());
  await page.waitForTimeout(500);
  assert.equal(await open(),0);
  assert.equal(await page.evaluate(() => window.taps),1);
  await page.waitForFunction(() => document.querySelector('#attract[open] .winter-pair'),null,{timeout:32000});
  const idle = Math.round(await page.evaluate(() => performance.now()) - start);
  assert.ok(idle >= 29800 && idle < 32000,'Idle after dismissal ' + idle);
  console.log('PASS instant open, early touch ignored at',Math.round(early),'ms, no click-through, idle',idle,'ms');
  for (const kind of ['coat','shoe']) {
    await page.waitForFunction(kind => document.querySelector('.winter-'+kind)
      .getAnimations({subtree:true}).length >= 2,kind,{timeout:9000});
    const motion = await page.evaluate(kind => {
      const panel = document.querySelector('.winter-'+kind);
      const animations = panel.getAnimations({subtree:true});
      const photoAnim = animations.find(a => a.effect.target.matches('.winter-photo'));
      const imgAnim = animations.find(a => a.effect.target.tagName === 'IMG');
      return {
        trackCount: document.querySelector('.winter-track').getAnimations({subtree:true}).length,
        copyCount: panel.querySelectorAll('.winter-copy').length,
        transition: photoAnim?.effect.target.dataset.transition || '',
        hasPhotoAnim: Boolean(photoAnim),
        hasImgAnim: Boolean(imgAnim),
        duration: photoAnim?.effect.getTiming().duration || 0
      };
    },kind);
    assert.equal(motion.trackCount,2);
    assert.equal(motion.copyCount,1);
    assert.ok(motion.hasPhotoAnim && motion.hasImgAnim,'Missing WAAPI photo/img animation for '+kind);
    assert.ok(motion.transition,'Missing dataset.transition on '+kind);
    assert.ok(motion.duration >= 720 && motion.duration <= 800,'Unexpected duration '+motion.duration);
    await page.waitForFunction(() => document.querySelectorAll('.winter-photo').length === 2);
    console.log('PASS',kind,motion.transition,motion.duration+'ms, independent GPU transition');
  }
  await page.waitForFunction(() => document.querySelector('.winter-coat').getAnimations({subtree:true}).length);
  await visibility(page,true);
  assert.equal(await page.locator('.winter-photo').count(),2);
  assert.equal(await page.locator('#winterBook').evaluate(el => el.getAnimations({subtree:true}).length),0);
  await visibility(page,false);
  await page.waitForFunction(() => document.querySelector('.winter-coat').getAnimations({subtree:true}).length);
  await page.keyboard.press('Escape');
  await page.locator('#winterBook').waitFor({state:'detached'});
  console.log('PASS background and Escape during active animation');
  await page.context().close();
}

async function layout(page) {
  for (const [width,height] of [[390,844],[800,1280],[1024,768],[1280,800],[1920,1080]]) {
    await page.setViewportSize({width,height});
    // The reduced-motion stylesheet still gives resized elements a .01ms transition.
    await page.locator('.winter-pair').evaluate(async pair => {
      for (let active; (active=pair.getAnimations({subtree:true})).length;)
        await Promise.allSettled(active.map(animation => animation.finished));
    });
    const actual = await page.locator('.winter-pair section').evaluateAll(panels => panels.map(panel => {
      const {x,y,width,height} = panel.getBoundingClientRect();
      const stack = panel.querySelector('.winter-copy');
      const copy = stack.getBoundingClientRect();
      if (panel.matches('.winter-shoe')) {
        const img = panel.querySelector('img'), rect = img.getBoundingClientRect();
        const file = img.src.split('/').pop().slice(0,-5);
        const [l,t,r,b] = shoeBounds[file];
        if (rect.left+l*rect.width < x || rect.right-(1-r)*rect.width > x+width ||
            rect.top+t*rect.height < y || rect.top+b*rect.height > copy.top)
          throw Error('Clipped shoe or caption overlap ' + file + ' at ' + innerWidth+'x'+innerHeight);
      }
      if (copy.x < x || copy.y < y || copy.right > x+width || copy.bottom > y+height)
        throw Error('Caption outside panel');
      if (Math.abs(copy.x + copy.width/2 - x - width/2) > 1) throw Error('Off-center caption');
      const [line,name,price] = [...stack.children].map(el => el.getBoundingClientRect());
      if (Math.abs((name.top - line.bottom) - (price.top - name.bottom)) > 1)
        throw Error('Uneven caption spacing');
      for (const el of panel.querySelectorAll('.winter-copy small, .winter-copy h2')) {
        if (el.scrollWidth > el.clientWidth) throw Error('Horizontal overflow in ' + el.tagName);
      }
      return [panel.className.split(' ')[0],...[x,y,width,height].map(Math.round)];
    }));
    const split = Math.round(height * .58);
    assert.deepEqual(actual,width > height
      ? [['winter-coat',0,0,width/2,height],['winter-shoe',width/2,0,width/2,height]]
      : [['winter-coat',0,0,width,split],['winter-shoe',0,split,width,height-split]]);
  }
}

async function visibility(page,hidden) {
  await page.evaluate(hidden => {
    Object.defineProperty(document,'hidden',{value:hidden,configurable:true});
    document.dispatchEvent(new Event('visibilitychange'));
  },hidden);
}

// Observe actual DOM changes while Playwright advances the browser's timers.
async function cycles() {
  const page = await kiosk({reducedMotion:'reduce',serviceWorkers:'block'});
  const now = Date.now();
  await page.clock.install({time:now});
  await page.clock.pauseAt(now + 1000);
  await page.goto(url);
  await page.evaluate(() => {
    const schedule = window.setTimeout, cancel = window.clearTimeout;
    window.pending = new Map();
    window.setTimeout = (callback,ms,...args) => {
      const id = schedule(() => { pending.delete(id); callback(...args); },ms);
      // Ignore the separate 8 s chip-color fetch timeout.
      if (ms > 0 && ms !== 8000) pending.set(id,ms);
      return id;
    };
    window.clearTimeout = id => { pending.delete(id); cancel(id); };
    window.swaps = [];
    new MutationObserver(records => {
      for (const record of records) for (const photo of record.addedNodes) {
        if (!photo.matches?.('.winter-photo')) continue;
        const panel = record.target, img = photo.querySelector('img');
        if (!img.naturalWidth || panel.querySelectorAll('img').length !== 1 ||
            panel.getAnimations({subtree:true}).length) throw Error('Missing image or reduced motion violation');
        swaps.push({time:performance.now(),kind:panel.className,sku:panel.dataset.sku,
          price:panel.querySelector('p').textContent,file:img.src.split('/').pop().replace(/\.webp$/,'')});
      }
    }).observe(document.querySelector('#attract'),{childList:true,subtree:true});
  });
  const timers = () => page.evaluate(() => [...pending.values()].sort((a,b) => a-b));
  const events = () => page.evaluate(() => swaps.splice(0));
  const ready = async () => {
    await page.waitForSelector('.winter-pair',{state:'attached',timeout:5000});
    assert.deepEqual(await timers(),[4200,7400]);
  };
  const launch = async () => {
    await page.evaluate(() => document.querySelector('.saver-btn').click());
    await ready();
  };
  const click = () => page.evaluate(() => document.querySelector('#attract').click());
  const dismiss = async () => {
    await page.evaluate(() => new Promise(resolve => {
      addEventListener('popstate',() => resolve(),{once:true});
      document.querySelector('#attract').click();
    }));
    assert.equal(await page.locator('#winterBook').count(),0);
    assert.deepEqual(await timers(),[30000]);
  };

  await launch();
  await page.clock.runFor(399);
  await click();
  assert.equal(await page.locator('#attract[open]').count(),1);
  await page.clock.runFor(1);
  await dismiss();
  await page.clock.runFor(29999);
  assert.equal(await page.locator('#attract[open]').count(),0);
  await page.clock.runFor(1);
  await ready();
  const opening = await events();
  assert.equal(opening.length,4);
  assert.equal(opening[2].time-opening[0].time,30400);
  console.log('PASS ignored click at 399 ms, dismissed at 400 ms, idle re-entry at 30000 ms');

  await page.clock.runFor(7200*402);
  const changes = await events();
  const [apparel,footwear] = ['winter-coat','winter-shoe'].map((kind,i) => {
    const swaps = changes.filter(item => item.kind === kind);
    assert.ok(swaps.length >= 400);
    const shots = [...opening.filter(item => item.kind === kind),...swaps];
    const pool = i ? shoeViews : views.flat();
    if (i) assert.deepEqual(shots.slice(0,2).map(s => s.file),shoes);
    const orders = new Set();
    for (const [j,{file,sku,price}] of shots.entries()) {
      assert.notEqual(file,shots[j-1]?.file,'Consecutive repeat '+file);
      if (i) {
        assert.equal(sku,shoes[j%2],'Shoes must alternate across launches');
        assert.notEqual(file,shots[j-2]?.file,'Repeated angle for '+sku);
      }
      assert.ok(file === sku || file.startsWith(sku+'-'));
      assert.equal(price,prices[coats.concat(shoes).indexOf(sku)]);
      if ((j+1)%pool.length === 0) {
        const bag = shots.slice(j+1-pool.length,j+1).map(s => s.file);
        orders.add(bag.join());
        assert.deepEqual(bag.sort(),[...pool].sort());
      }
    }
    assert.ok(orders.size > 1);
    return swaps.map(s => s.time-opening[2].time);
  });
  assert.deepEqual(apparel.slice(0,5),[4200,10600,17000,23800,31000]);
  assert.deepEqual(footwear.slice(0,5),[7400,14600,21800,29000,36200]);
  let minGap = Infinity;
  for (const a of apparel) for (const f of footwear) minGap = Math.min(minGap,Math.abs(a-f));
  assert.ok(minGap >= 2000,'Gap '+minGap);
  console.log('PASS',apparel.length,'apparel,',footwear.length,'footwear swaps, minimum gap',minGap,
    'ms across',apparel.length*footwear.length,'pairs, zero repeats, full shuffled galleries, reduced motion');

  await visibility(page,true);
  assert.deepEqual(await timers(),[]);
  await page.clock.runFor(60000);
  assert.deepEqual(await events(),[]);
  await visibility(page,false);
  await ready();
  // Force both timers overdue in one turn, as after a blocked main thread.
  await page.clock.fastForward(10000);
  const delayed = await events();
  assert.equal(delayed.length,1);
  await page.clock.runFor(1999);
  assert.deepEqual(await events(),[]);
  await page.clock.runFor(1);
  const next = await events();
  assert.equal(next.length,1);
  assert.notEqual(delayed[0].kind,next[0].kind);
  assert.equal(next[0].time-delayed[0].time,2000);
  await dismiss();
  const history = [...opening,...changes,...delayed,...next];
  for (let i=0;i<5;i++) {
    await launch();
    await page.clock.runFor(7400);
    const resumed = await events();
    assert.deepEqual(resumed.map(s => s.kind),['winter-coat','winter-shoe','winter-coat','winter-shoe']);
    history.push(...resumed);
    await dismiss();
  }
  const played = history.filter(s => s.kind==='winter-shoe');
  for (let i=0;i<played.length;i+=shoeViews.length) {
    const bag = played.slice(i,i+shoeViews.length);
    assert.equal(new Set(bag.map(s=>s.file)).size,bag.length,'Shoe queue reset on re-entry');
    for (const [j,shot] of bag.entries()) assert.equal(shot.sku,shoes[j%2]);
  }
  console.log('PASS hidden pause, overdue timers, clean dismissal and shoe queues across five re-entries');

  // A corrupt file should remove just that view, leaving the jacket and both shoes in rotation.
  await page.evaluate(files => {
    const decode = HTMLImageElement.prototype.decode;
    HTMLImageElement.prototype.decode = function() {
      return files.some(file=>this.src.endsWith(file+'.webp')) ? Promise.reject(new Error('Corrupt image')) : decode.call(this);
    };
  },[coats[0],shoeViews[0]]);
  await launch();
  await page.clock.runFor(140000);
  const remaining = await events();
  assert.deepEqual(new Set(remaining.map(s=>s.file)),new Set([...views.flat().slice(1),...shoeViews.slice(1)]));
  const working = remaining.filter(s=>s.kind==='winter-shoe');
  for (let i=1;i<working.length;i++) assert.notEqual(working[i].sku,working[i-1].sku);
  console.log('PASS corrupt views skipped, nine jacket views and nine shoe views, alternating unequal galleries');
  await page.context().close();
}

async function transitions() {
  const page = await kiosk({viewport:{width:1280,height:800},serviceWorkers:'block'});
  const now = Date.now();
  await page.clock.install({time:now});
  await page.clock.pauseAt(now + 1000);
  await page.goto(url);
  await page.evaluate(() => {
    window.fxSwaps = [];
    window.detailDriftChecks = 0;
    window.fxError = '';
    new MutationObserver(records => {
      for (const record of records) for (const photo of record.addedNodes) {
        if (!photo.matches?.('.winter-photo') || !photo.dataset.transition) continue;
        const panel = record.target;
        if (photo.matches('.winter-photo.detail') && photo.dataset.transition === 'parallax-drift') {
          const img = photo.querySelector('img');
          const anim = img.getAnimations()[0];
          const duration = anim?.effect.getTiming().duration || 0;
          const checkBounds = label => {
            const pr = photo.getBoundingClientRect(), ir = img.getBoundingClientRect();
            if (ir.left > pr.left + 0.5 || ir.right < pr.right - 0.5) {
              window.fxError = `parallax-drift ${label} edge gap: img=[${ir.left.toFixed(2)},${ir.right.toFixed(2)}] photo=[${pr.left.toFixed(2)},${pr.right.toFixed(2)}]`;
            }
          };
          checkBounds('start');
          if (anim && duration) {
            const prev = anim.currentTime;
            anim.pause();
            anim.currentTime = duration * 0.25;
            checkBounds('mid');
            anim.currentTime = prev;
            anim.play();
          }
          window.detailDriftChecks++;
        }
        fxSwaps.push({
          kind: panel.className,
          fx: photo.dataset.transition,
          copies: panel.querySelectorAll('.winter-copy').length
        });
      }
    }).observe(document.querySelector('#attract'),{childList:true,subtree:true});
  });
  await page.evaluate(() => document.querySelector('.saver-btn').click());
  await page.waitForSelector('.winter-pair',{state:'attached',timeout:5000});
  await page.clock.runFor(7200 * 14);
  for (let i = 0; i < 24 && !await page.evaluate(() => window.detailDriftChecks > 0); i++) {
    await page.clock.runFor(6400);
  }
  assert.equal(await page.evaluate(() => window.fxError), '');
  const driftChecks = await page.evaluate(() => window.detailDriftChecks);
  assert.ok(driftChecks > 0, 'Expected parallax-drift transition on .winter-photo.detail');
  const swaps = await page.evaluate(() => fxSwaps.splice(0));
  for (const kind of ['winter-coat','winter-shoe']) {
    const items = swaps.filter(s => s.kind === kind);
    assert.ok(items.length >= 12, kind + ' transition count ' + items.length);
    for (const [i, item] of items.entries()) {
      assert.equal(item.copies, 1);
      assert.notEqual(item.fx, items[i - 1]?.fx, 'Consecutive repeat ' + item.fx + ' on ' + kind);
    }
    const distinct = new Set(items.map(s => s.fx));
    assert.deepEqual(distinct,new Set(['editorial-scale','curtain-h','curtain-v','ios-slide','diagonal-reveal','parallax-drift']));
    console.log('PASS', kind, items.length, 'swaps,', distinct.size, 'distinct presets, zero repeats');
  }
  console.log('PASS parallax-drift detail edge coverage verified across', driftChecks, 'runs');
  await page.context().close();
}

try {
  await Promise.all([offline(),gestures(),cycles(),transitions()]);
  assert.deepEqual(errors,[]);
  console.log('PASS twenty offline photos, four header sizes, zero JS or unexpected console errors');
} finally {
  await browser.close();
}

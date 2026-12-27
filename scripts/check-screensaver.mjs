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
    const shell = 'yongin-dsis-v106-shell';
    if (navigator.onLine || !await caches.match('./index.html',{cacheName:shell}) ||
        !(await fetch('./index.html',{cache:'no-store'})).ok) throw Error('Missing offline v106 shell');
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
  console.log('PASS v106 offline reload, 20 studio photos, 2048px or wider, transparent shoe borders, 10 shoe views × 5 viewports');
  await page.context().close();
}

async function gestures() {
  const page = await kiosk();
  await page.goto(url);
  await page.waitForSelector('body[data-ready="1"]');
  const saverBoxes = {};
  for (const [width,height] of [[390,844],[1280,800],[1920,1080],[800,1280]]) {
    await page.setViewportSize({width,height});
    const button = page.locator('.saver-btn');
    assert.equal((await button.innerText()).trim(),'화면보호기');
    const box = await button.boundingBox(), home = await page.locator('.tools .home-btn').boundingBox();
    saverBoxes[`${width}x${height}`] = box;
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
  // Verify #winterLang never overlaps .saver-btn across viewports, and 390x844 double-tap on .saver-btn center dismisses #attract.
  const noOverlap = (a, b) => a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y;
  const smallBox = saverBoxes['390x844'];
  await page.setViewportSize({width:390, height:844});
  await page.touchscreen.tap(smallBox.x + smallBox.width/2, smallBox.y + smallBox.height/2);
  await page.waitForSelector('#attract[open] #winterBook .winter-pair');
  for (const [vp, sb] of Object.entries(saverBoxes)) {
    const [w, h] = vp.split('x').map(Number);
    await page.setViewportSize({width:w, height:h});
    const langBox = await page.locator('#winterLang').boundingBox();
    assert.ok(noOverlap(langBox, sb), `#winterLang overlaps .saver-btn at ${vp}: ${JSON.stringify({langBox, sb})}`);
  }
  await page.setViewportSize({width:390, height:844});
  await page.waitForTimeout(450);
  await page.touchscreen.tap(smallBox.x + smallBox.width/2, smallBox.y + smallBox.height/2);
  await page.waitForFunction(() => !document.querySelector('#attract')?.open);
  await page.setViewportSize({width:800, height:1280});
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

async function interactive() {
  const page = await kiosk({viewport:{width:1280,height:800}});
  const nonGet = [];
  page.on('request', req => { if (req.method() !== 'GET') nonGet.push(`${req.method()} ${req.url()}`); });
  await page.goto(url);
  await page.waitForSelector('body[data-ready="1"]');
  await page.waitForFunction(() => Boolean(LIVE_EXTRA['CW2288-111']));

  const forbiddenRe = /\uBC18\uB9D0|\uC0C1\uD488\s*\uD0DC\uADF8|\uD0DC\uADF8|\uC911\uBCF5\s*\uBD88\uAC00|30\uBD84\s*\uC774\uB0B4/;
  const checkForbidden = async label => {
    const txt = await page.evaluate(() => document.querySelector('#winterBook')?.innerText || '');
    assert.ok(!forbiddenRe.test(txt), `Forbidden phrase in ${label}: ${txt.match(forbiddenRe)?.[0]}`);
  };

  // Verify 107 SHOE_CHARTS rows across ko/en/zh/ja via live page helpers.
  const chartSummary = await page.evaluate(() => {
    const saved = lang;
    let rows = 0;
    try {
      for (const [gender, list] of Object.entries(SHOE_CHARTS)) {
        for (const [kr, n, jp, eu] of list) {
          rows++;
          const p = {department:'footwear', gender};
          const s = {label:String(kr), usSize:String(n)};
          const prefix = gender === 'women' ? 'W' : gender === 'kids' ? '' : 'M';
          const expected = {
            ko: String(kr),
            en: `${['US', prefix, n].filter(Boolean).join(' ')} (KR ${kr})`,
            zh: `EU ${eu} (KR ${kr})`,
            ja: `${jp.toFixed(1)}cm (KR ${kr})`
          };
          for (const [lc, exp] of Object.entries(expected)) {
            lang = lc;
            const actual = sizeText(p, s);
            if (actual !== exp) throw Error(`Chart mismatch ${gender} ${lc} ${kr}: ${actual} !== ${exp}`);
          }
        }
      }
    } finally {
      lang = saved;
    }
    return rows;
  });
  assert.equal(chartSummary, 107);

  // Open screensaver manually and test KR/EN/ZH/JA switching & main app sync.
  await page.locator('.saver-btn').click();
  await page.waitForSelector('#winterBook .winter-pair');
  const langChecks = [
    {lc:'en', explore:'Explore', shoeLine:"Men's Shoes", cue:/Online reference/},
    {lc:'zh', explore:'\u67E5\u770B\u8BE6\u60C5', shoeLine:'\u7537\u6B3E\u978B\u7C7B', cue:/\u7EBF\u4E0A\u53C2\u8003/},
    {lc:'ja', explore:'\u8A73\u3057\u304F\u898B\u308B', shoeLine:'\u30E1\u30F3\u30BA\u30B7\u30E5\u30FC\u30BA', cue:/\u30AA\u30F3\u30E9\u30A4\u30F3\u57FA\u6E96/},
    {lc:'ko', explore:'\uC790\uC138\uD788 \uBCF4\uAE30', shoeLine:'\uB0A8\uC131 \uC2E0\uBC1C', cue:/\uC628\uB77C\uC778 \uAE30\uC900/}
  ];
  for (const c of langChecks) {
    await page.locator(`#winterLang button[data-winter-lang="${c.lc}"]`).click();
    assert.equal(await page.locator('#attract[open]').count(), 1);
    assert.equal(await page.locator(`#winterLang button[data-winter-lang="${c.lc}"]`).getAttribute('aria-pressed'), 'true');
    assert.equal((await page.locator('.winter-shoe .winter-explore-btn').innerText()).trim(), c.explore);
    assert.ok((await page.locator('.winter-shoe .winter-copy small').innerText()).includes(c.shoeLine));
    assert.match(await page.locator('.winter-cue').innerText(), c.cue);
    assert.equal(await page.evaluate(() => ({lang, docLang:document.documentElement.lang})).then(r => r.lang), c.lc);
    await checkForbidden('screensaver-' + c.lc);
  }

  // Open CW2288-111 detail and test language sync with fixed KR size & UPC-A barcode.
  await page.locator('.winter-shoe .winter-explore-btn[data-sku="CW2288-111"]').click();
  await page.waitForSelector('#winterDetail');
  const firstInStock = page.locator('#winterDetail .wd-sizes button:not(.is-oos):not([data-wd-sz="235"]):not([data-wd-sz="240"])').first();
  const chosenKr = await firstInStock.getAttribute('data-wd-sz');
  const chosenUpc = await firstInStock.getAttribute('data-wd-upc');
  await firstInStock.click();
  assert.match(chosenUpc || '', /^\d{12}$/);
  assert.equal((await page.locator('#wdCode').innerText()).trim(), chosenUpc);

  for (const [lc, expectedSub, sizePat] of [
    ['en', 'KR size for checkout', new RegExp(`^US M .+ \\(KR ${chosenKr}\\)$`)],
    ['zh', '\u7ED3\u8D26\u65F6\u8BF7\u6838\u5BF9 KR \u5C3A\u7801', new RegExp(`^EU .+ \\(KR ${chosenKr}\\)$`)],
    ['ja', '\u30EC\u30B8\u3067KR\u30B5\u30A4\u30BA\u3092\u78BA\u8A8D', new RegExp(`^\\d+\\.\\dcm \\(KR ${chosenKr}\\)$`)],
    ['ko', '', new RegExp(`^${chosenKr}$`)]
  ]) {
    await page.locator(`#winterDetail .wd-lang button[data-winter-lang="${lc}"]`).click();
    assert.equal(await page.locator('#winterDetail').count(), 1);
    const activeSz = page.locator('#winterDetail .wd-sizes button[aria-pressed="true"]');
    assert.equal(await activeSz.getAttribute('data-wd-sz'), chosenKr);
    assert.equal(await activeSz.getAttribute('data-wd-upc'), chosenUpc);
    assert.equal((await page.locator('#wdCode').innerText()).trim(), chosenUpc);
    assert.match((await page.locator('.wd-barcode-sz').innerText()).split('\n')[0].trim(), sizePat);
    if (expectedSub) assert.equal((await page.locator('.wd-barcode-sz small').innerText()).trim(), expectedSub);
    // Ambiguous 240 without disambiguating usSize must never guess: stays KR 240 in non-ko locales.
    if (lc !== 'ko') {
      assert.equal((await page.locator('#winterDetail .wd-sizes button[data-wd-sz="240"]').innerText()).trim(), 'KR 240');
    }
    await checkForbidden('detail-' + lc);
  }

  // Multi-angle exploration on CW2288-111 (5 angles) -> switch to CW2288-001 (1 angle, strip hidden).
  assert.equal(await page.locator('#winterDetail .wd-thumb').count(), 5);
  assert.equal((await page.locator('.wd-angle-count').innerText()).trim(), '1 / 5');
  await page.locator('#winterDetail .wd-thumb[data-wd-angle="1"]').click();
  assert.equal((await page.locator('.wd-angle-count').innerText()).trim(), '2 / 5');
  await page.locator('#winterDetail [data-wd-stage]').click();
  assert.equal((await page.locator('.wd-angle-count').innerText()).trim(), '3 / 5');

  await page.locator('#winterDetail .wd-sw[data-wd-sku="CW2288-001"]').click();
  assert.equal(await page.locator('#winterDetail .wd-thumb').count(), 0);
  assert.equal(await page.locator('#winterDetail .wd-angle-count').count(), 0);
  assert.equal(await page.locator('#winterDetail [data-wd-stage].is-interactive').count(), 0);

  await page.locator('#winterDetail .wd-sw[data-wd-sku="CW2288-111"]').click();
  assert.equal(await page.locator('#winterDetail .wd-thumb').count(), 5);
  assert.equal((await page.locator('.wd-angle-count').innerText()).trim(), '1 / 5');

  // Honest live SHIP vs store stock separation & clickable .is-oos size flow.
  assert.match(await page.locator('#winterDetail .wd-status').innerText(), /\uC628\uB77C\uC778\(SHIP\).*\uAC00\uAE4C\uC6B4 \uC9C1\uC6D0\uC5D0\uAC8C \uBB38\uC758\uD574 \uC8FC\uC138\uC694/);
  const oosBtn = page.locator('#winterDetail .wd-sizes button.is-oos').first();
  assert.ok(await oosBtn.count() > 0, 'Expected at least one .is-oos size on CW2288-111');
  assert.equal(await oosBtn.isDisabled(), false);
  await oosBtn.click();
  assert.equal(await oosBtn.getAttribute('aria-pressed'), 'true');
  assert.match(await page.locator('#winterDetail .wd-status').innerText(), /\uC628\uB77C\uC778 \uD488\uC808 · \uB9E4\uC7A5 \uBCF4\uC720 \uC5EC\uBD80\uB294 \uAC00\uAE4C\uC6B4 \uC9C1\uC6D0\uC5D0\uAC8C \uBB38\uC758\uD574 \uC8FC\uC138\uC694/);
  assert.equal(await page.locator('#wdBars').count(), 0);
  await page.locator('#winterDetail [data-wd-act="ticket"]').click();
  assert.equal(await page.locator('#winterDetail .wd-ticket').count(), 1);
  const bodyBox = await page.locator('#winterDetail .wd-body').boundingBox();
  const ticketBox = await page.locator('#winterDetail .wd-ticket').boundingBox();
  const centerDelta = Math.abs((ticketBox.x + ticketBox.width/2) - (bodyBox.x + bodyBox.width/2));
  assert.ok(centerDelta <= 2, `Expected .wd-ticket centered in .wd-body on 1280x800, delta=${centerDelta}`);
  assert.match(await page.locator('#winterDetail .wd-ticket').innerText(), /\uAC00\uAE4C\uC6B4 \uC9C1\uC6D0\uC5D0\uAC8C \uBB38\uC758\uD574 \uC8FC\uC138\uC694/);
  assert.match(await page.locator('#winterDetail .wd-ticket').innerText(), /\uC0AC\uC9C4\uC73C\uB85C \uB0A8\uACA8 \uC8FC\uC138\uC694/);
  await checkForbidden('oos-ticket');
  await page.locator('#winterDetail [data-wd-act="back-detail"]').click();

  // Layered Escape: #winterDetail -> #winterBook -> #attract closed.
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('#winterDetail').count(), 0);
  assert.equal(await page.locator('#attract[open] #winterBook').count(), 1);

  // HQ0458-004 (₩199,000, stale catalog) <-> HQ0458-202 (₩179,100 · -10% & dynamic sizes).
  await page.evaluate(() => openWinterDetail('HQ0458-004'));
  await page.waitForSelector('#winterDetail');
  assert.match(await page.locator('#winterDetail .wd-price').innerText(), /₩199,000/);
  assert.match(await page.locator('#winterDetail .wd-status').innerText(), /\uC2E4\uC2DC\uAC04 \uC7AC\uACE0 \uBBF8\uD655\uC778/);
  const sz004 = await page.locator('#winterDetail .wd-sizes button').evaluateAll(bs => bs.map(b => b.dataset.wdSz));
  assert.deepEqual(sz004, ['220','225','230','235','240','245','250']);
  await page.locator('#winterDetail .wd-thumb[data-wd-angle="2"]').click();
  assert.equal((await page.locator('.wd-angle-count').innerText()).trim(), '3 / 5');
  await page.locator('#winterDetail .wd-sw[data-wd-sku="HQ0458-202"]').click();
  assert.equal((await page.locator('.wd-angle-count').innerText()).trim(), '1 / 5');
  assert.match(await page.locator('#winterDetail .wd-price').innerText(), /-10%/);
  assert.match(await page.locator('#winterDetail .wd-price').innerText(), /₩179,100/);
  const sz202 = await page.locator('#winterDetail .wd-sizes button').evaluateAll(bs => bs.map(b => b.dataset.wdSz));
  assert.deepEqual(sz202, ['225','230','235','240','245','250','260']);

  // Offline status verification inside #winterDetail.
  await page.context().setOffline(true);
  await page.evaluate(() => window.dispatchEvent(new Event('offline')));
  assert.match(await page.locator('#winterDetail .wd-status').innerText(), /\uC624\uD504\uB77C\uC778 · \uC2E4\uC2DC\uAC04\/\uB9E4\uC7A5 \uC7AC\uACE0 \uBBF8\uD655\uC778/);
  await page.context().setOffline(false);
  await page.evaluate(() => window.dispatchEvent(new Event('online')));

  // Unregistered apparel: IO9004-010 and IO9125-507 (Code128 style code, no fabricated sizes, staff inquiry).
  for (const coatSku of coats) {
    await page.evaluate(s => openWinterDetail(s), coatSku);
    assert.equal(await page.locator('#winterDetail .wd-thumb').count(), 5);
    assert.equal(await page.locator('#winterDetail .wd-sw').count(), 0);
    assert.equal(await page.locator('#winterDetail .wd-single-color').count(), 1);
    assert.equal(await page.locator('#winterDetail .wd-sizes button').count(), 0);
    assert.match(await page.locator('#winterDetail .wd-price').innerText(), /₩463,200/);
    assert.match(await page.locator('#winterDetail .wd-price').innerText(), /-20%/);
    assert.match(await page.locator('#winterDetail .wd-status').innerText(), /\uC800\uC7A5\uC18C \uC2E4\uC2DC\uAC04 \uC7AC\uACE0\/\uC0AC\uC774\uC988\uD45C \uBBF8\uB4F1\uC7AC/);
    assert.equal((await page.locator('#wdCode').innerText()).trim(), coatSku);
    assert.equal(await page.locator('#wdBars').count(), 1);
    await page.locator('#winterDetail [data-wd-act="ticket"]').click();
    assert.match(await page.locator('#winterDetail .wd-ticket').innerText(), /\uAC00\uAE4C\uC6B4 \uC9C1\uC6D0\uC5D0\uAC8C \uBB38\uC758\uD574 \uC8FC\uC138\uC694/);
    await checkForbidden('coat-' + coatSku);
  }

  // Close #winterDetail then #winterBook via Escape.
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('#winterDetail').count(), 0);
  await page.keyboard.press('Escape');
  await page.locator('#winterBook').waitFor({state:'detached'});
  assert.equal(await page.locator('#attract[open]').count(), 0);
  assert.deepEqual(nonGet, []);
  console.log('PASS interactive lookbook, 107 shoe chart rows, i18n sync, OOS flow, honest stock, Escape layers, zero non-GET');
  await page.context().close();
}

async function langTimers() {
  const page = await kiosk({viewport:{width:1280,height:800},reducedMotion:'reduce',serviceWorkers:'block'});
  const now = Date.now();
  await page.clock.install({time:now});
  await page.clock.pauseAt(now + 1000);
  await page.goto(url);
  await page.waitForSelector('body[data-ready="1"]');

  // Set main app language to EN -> manual .saver-btn preserves EN.
  await page.evaluate(() => { lang = 'en'; applyLang(); });
  await page.evaluate(() => document.querySelector('.saver-btn').click());
  await page.waitForSelector('#winterBook .winter-pair');
  assert.equal(await page.locator('#winterLang button[data-winter-lang="en"]').getAttribute('aria-pressed'), 'true');
  assert.equal((await page.locator('.winter-shoe .winter-explore-btn').innerText()).trim(), 'Explore');

  // Open detail in EN -> 30s idle inside #winterBook resets detail and returns to KR.
  await page.locator('.winter-shoe .winter-explore-btn').click();
  await page.waitForSelector('#winterDetail');
  await page.clock.runFor(29999);
  assert.equal(await page.locator('#winterDetail').count(), 1);
  assert.equal(await page.evaluate(() => lang), 'en');
  await page.clock.runFor(1);
  assert.equal(await page.locator('#winterDetail').count(), 0);
  assert.equal(await page.evaluate(() => lang), 'ko');
  assert.equal(await page.locator('#winterLang button[data-winter-lang="ko"]').getAttribute('aria-pressed'), 'true');

  // Switch to JA, dismiss #attract, then wait 30s idle entry -> resets to KR.
  await page.locator('#winterLang button[data-winter-lang="ja"]').click();
  assert.equal(await page.evaluate(() => lang), 'ja');
  await page.clock.runFor(450);
  await page.evaluate(() => new Promise(resolve => {
    addEventListener('popstate', () => resolve(), {once:true});
    document.querySelector('#attract').click();
  }));
  assert.equal(await page.evaluate(() => lang), 'ja');
  await page.clock.runFor(29999);
  assert.equal(await page.locator('#attract[open]').count(), 0);
  await page.clock.runFor(1);
  await page.waitForSelector('#winterBook .winter-pair');
  assert.equal(await page.evaluate(() => lang), 'ko');
  assert.equal(await page.locator('#winterLang button[data-winter-lang="ko"]').getAttribute('aria-pressed'), 'true');
  console.log('PASS manual entry preserves lang; 30s detail/screensaver idle and 30s main idle reset to KR');
  await page.context().close();
}

try {
  await Promise.all([offline(),gestures(),cycles(),transitions()]);
  await interactive();
  await langTimers();
  assert.deepEqual(errors,[]);
  console.log('PASS twenty offline photos, four header sizes, zero JS or unexpected console errors');
} finally {
  await browser.close();
}

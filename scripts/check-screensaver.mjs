// node scripts/check-screensaver.mjs http://127.0.0.1:8080/ (Chrome + playwright-core)
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const {chromium} = createRequire(import.meta.url)('playwright-core');
const url = process.argv[2];
assert.match(url || '', /^https?:\/\//);
const coats = ['IB2976-010','IF5906-010'], shoes = ['CW2288-111','HQ0458-004'];
const prices = ['215,200원 · -20%','239,200원 · -20%','149,000원','199,000원'];
const expected = coats.flatMap(c => shoes.map(s => c + '/' + s));
const browser = await chromium.launch(process.env.CHROME_BIN ? {executablePath:process.env.CHROME_BIN} : {channel:'chrome'});
const errors = [];
async function kiosk(options = {}) {
  const page = await browser.newPage({viewport:{width:800,height:1280},hasTouch:true,locale:'ko-KR',...options});
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  return page;
}

async function gestures() {
  const page = await kiosk();
  await page.goto(url);
  await page.waitForSelector('body[data-ready="1"]');
  await page.waitForFunction(() => navigator.serviceWorker.controller);
  await page.context().setOffline(true);
  await page.evaluate(async skus => {
    for (const sku of skus) {
      const photo = await fetch('./lookbook/images/' + sku + '.webp',{cache:'no-store'});
      if (!photo?.ok) throw Error('Missing precached photo ' + sku);
      const bitmap = await createImageBitmap(await photo.blob());
      if (bitmap.width < 1200) throw Error('Low resolution ' + sku);
      bitmap.close();
    }
  }, coats.concat(shoes));
  await page.context().setOffline(false);
  for (const [width,height] of [[390,844],[1280,800],[800,1280]]) {
    await page.setViewportSize({width,height});
    const button = page.locator('.saver-btn');
    assert.equal((await button.innerText()).trim(),'화면보호기');
    const box = await button.boundingBox(), home = await page.locator('.tools .home-btn').boundingBox();
    assert.ok(box.height >= (width < 700 ? 44 : 48));
    assert.ok(box.x >= 0 && box.x + box.width <= home.x && home.x - box.x - box.width <= 12);
    assert.ok(Math.abs(box.y + box.height/2 - home.y - home.height/2) < 1);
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
  await page.waitForFunction(() => document.querySelector('.winter-track').getAnimations().length);
  const motion = await page.evaluate(() => {
    const effect = document.querySelector('.winter-track').getAnimations()[0].effect;
    const {duration,easing} = effect.getTiming();
    return [duration,easing,effect.getKeyframes().at(-1).transform];
  });
  assert.deepEqual(motion,[600,'cubic-bezier(0.22, 1, 0.36, 1)','translateX(-100%)']);
  console.log('PASS horizontal transition',motion);
  await page.context().close();
}

// Advance the browser clock between real renders. Inspect the DOM, including cycle boundaries.
async function cycles() {
  const page = await kiosk({reducedMotion:'reduce',serviceWorkers:'block'});
  const now = Date.now();
  await page.clock.install({time:now});
  await page.clock.pauseAt(now + 1000);
  await page.goto(url);
  const current = () => page.evaluate(() => {
    const track = document.querySelector('.winter-track');
    if (track.children.length !== 1 || track.getAnimations().length) throw Error('Reduced motion');
    return [...track.querySelectorAll('section')].map(el => {
      if (!el.querySelector('img').naturalWidth) throw Error('Missing photo');
      return [el.dataset.sku,el.querySelector('p').innerText];
    });
  });
  async function launch() {
    await page.evaluate(() => document.querySelector('.saver-btn').click());
    await page.waitForSelector('.winter-pair',{state:'attached', timeout:5000});
    await page.locator('.winter-pair img').evaluateAll(imgs => Promise.all(imgs.map(img => img.decode())));
  }
  const dismiss = () => page.evaluate(() => new Promise(resolve => {
    addEventListener('popstate',() => resolve(),{once:true});
    document.querySelector('#attract').click();
  }));
  await launch();
  await page.clock.fastForward(399);
  await page.evaluate(() => document.querySelector('#attract').click());
  assert.equal(await page.locator('#attract[open]').count(),1);
  await page.clock.fastForward(1);
  await dismiss();
  assert.equal(await page.locator('#attract[open]').count(),0);
  console.log('PASS ignored click at 399 ms, dismissed at 400 ms');
  let previous, repeats = 0;
  const orders = new Set();
  for (let i=0;i<50;i++) {
    await launch();
    for (let lap=0;lap<2;lap++) {
      const seen = [];
      for (let j=0;j<4;j++) {
        if (j || lap) await page.clock.fastForward(6500);
        const panels = await current();
        const key = panels.map(([sku]) => sku).join('/');
        for (const [sku,price] of panels) assert.equal(price,prices[coats.concat(shoes).indexOf(sku)]);
        if (key === previous) repeats++;
        previous = key;
        seen.push(key);
      }
      orders.add(seen.join());
      assert.deepEqual([...seen].sort(),expected);
    }
    await dismiss();
  }
  assert.equal(repeats,0);
  assert.ok(orders.size > 1);
  console.log('PASS 50 launches, 100 complete cycles, 400 slides,',orders.size,'orders, 0/399 repeats (0%), reduced motion');
  // A corrupt file should remove just that product, leaving both shoes in rotation.
  await page.evaluate(sku => {
    const decode = HTMLImageElement.prototype.decode;
    HTMLImageElement.prototype.decode = function() {
      return this.src.endsWith(sku+'.webp') ? Promise.reject(new Error('Corrupt image')) : decode.call(this);
    };
  },coats[0]);
  await launch();
  const first = await current();
  await page.clock.fastForward(6499);
  assert.deepEqual(await current(),first);
  await page.clock.fastForward(1);
  const second = await current();
  assert.equal(first[0][0],coats[1]);
  assert.equal(second[0][0],coats[1]);
  assert.notEqual(first[1][0],second[1][0]);
  console.log('PASS bad image skipped, two remaining pairs, 6500 ms interval');
  await page.context().close();
}

try {
  await Promise.all([gestures(),cycles()]);
  assert.deepEqual(errors,[]);
  console.log('PASS four offline photos, three header sizes, zero JS and console errors');
} finally {
  await browser.close();
}

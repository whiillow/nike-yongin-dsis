// node scripts/check-screensaver.mjs http://127.0.0.1:8080/ (Chrome + playwright-core)
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const {chromium} = createRequire(import.meta.url)('playwright-core');
const url = process.argv[2];
assert.match(url || '', /^https?:\/\//);
const coats = ['IB2976-010','IF5906-010'], shoes = ['CW2288-111','HQ0458-004'];
const views = [
  ['IB2976-010','IB2976-010-back','IB2976-010-collar','IB2976-010-pocket'],
  ['IF5906-010','IF5906-010-back','IF5906-010-hem','IF5906-010-lining']
];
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
  await page.evaluate(async ({jackets,shoes}) => {
    for (const sku of jackets.concat(shoes)) {
      const photo = await fetch('./lookbook/images/' + sku + '.webp',{cache:'no-store'});
      if (!photo?.ok) throw Error('Missing precached photo ' + sku);
      const bitmap = await createImageBitmap(await photo.blob());
      if (bitmap.width < 2048 || bitmap.width * 5 !== bitmap.height * 4) throw Error('Unexpected photo size ' + sku);
      if (shoes.includes(sku)) {
        const ctx = document.createElement('canvas').getContext('2d');
        ctx.drawImage(bitmap,0,0,8,10);
        const rgba = ctx.getImageData(0,0,8,10).data;
        if ([0,7,72,79].some(i => rgba[i*4+3])) throw Error('Opaque shoe background ' + sku);
      }
      bitmap.close();
    }
  }, {jackets:views.flat(),shoes});
  console.log('PASS 10 offline studio photos, 2048px or wider, transparent shoe corners');
  await page.context().setOffline(false);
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
  await page.waitForFunction(() => document.querySelector('.winter-track').getAnimations().length);
  const motion = await page.evaluate(() => {
    const effect = document.querySelector('.winter-track').getAnimations()[0].effect;
    const {duration,easing} = effect.getTiming();
    return [duration,easing,effect.getKeyframes().at(-1).transform];
  });
  assert.deepEqual(motion,[600,'cubic-bezier(0.22, 1, 0.36, 1)','translateX(-100%)']);
  console.log('PASS horizontal transition',motion);
  await page.waitForFunction(() => document.querySelectorAll('.winter-pair').length === 1);
  await layout(page);
  await page.context().close();
}

async function layout(page) {
  for (const [width,height] of [[390,844],[800,1280],[1024,768],[1280,800],[1920,1080]]) {
    await page.setViewportSize({width,height});
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const actual = await page.locator('.winter-pair section').evaluateAll(panels => panels.map(panel => {
      const {x,y,width,height} = panel.getBoundingClientRect();
      const stack = panel.querySelector('.winter-copy');
      const copy = stack.getBoundingClientRect();
      if (copy.x < x || copy.y < y || copy.right > x+width || copy.bottom > y+height)
        throw Error('Caption outside panel');
      if (Math.abs(copy.x + copy.width/2 - x - width/2) > 1) throw Error('Off-center caption');
      const [line,name,price] = [...stack.children].map(el => el.getBoundingClientRect());
      if (Math.abs((name.top - line.bottom) - (price.top - name.bottom)) > 1)
        throw Error('Uneven caption spacing');
      return [panel.className.split(' ')[0],...[x,y,width,height].map(Math.round)];
    }));
    const split = Math.round(height * .58);
    assert.deepEqual(actual,width > height
      ? [['winter-coat',0,0,width/2,height],['winter-shoe',width/2,0,width/2,height]]
      : [['winter-coat',0,0,width,split],['winter-shoe',0,split,width,height-split]]);
    console.log('PASS',width+'x'+height,width>height ? '50/50 left coat, right shoe' : '58/42 top coat, bottom shoe');
  }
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
      const file = el.querySelector('img').src.split('/').pop().replace(/\.webp$/,'');
      return [el.dataset.sku,el.querySelector('p').innerText,file];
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
  const galleries = [[],[]];
  function record(panels) {
    const [[sku,,photo],[shoe,,shoePhoto]] = panels;
    const index = coats.indexOf(sku);
    assert.equal(shoePhoto,shoe);
    const gallery = galleries[index];
    gallery.push(photo);
    if (gallery.length === 4) {
      assert.deepEqual(gallery.splice(0).sort(),views[index]);
    }
  }
  record(await current());
  await page.clock.fastForward(399);
  await page.evaluate(() => document.querySelector('#attract').click());
  assert.equal(await page.locator('#attract[open]').count(),1);
  await page.clock.fastForward(1);
  await dismiss();
  assert.equal(await page.locator('#attract[open]').count(),0);
  console.log('PASS ignored click at 399 ms, dismissed at 400 ms');
  let previous, previousPhoto, previousShoe, repeats = 0;
  const orders = new Set();
  for (let i=0;i<50;i++) {
    await launch();
    for (let lap=0;lap<2;lap++) {
      const seen = [];
      for (let j=0;j<4;j++) {
        if (j || lap) await page.clock.fastForward(6500);
        const panels = await current();
        record(panels);
        const key = panels.map(([sku]) => sku).join('/');
        assert.notEqual(panels[0][2],previousPhoto,'Repeated jacket photo');
        assert.notEqual(panels[1][2],previousShoe,'Repeated shoe photo');
        previousPhoto = panels[0][2];
        previousShoe = panels[1][2];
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
  console.log('PASS 50 launches, 100 complete cycles, 400 slides,',orders.size,'orders, 0/399 pair or photo repeats, 4 views per coat, reduced motion');
  // A corrupt file should remove just that view, leaving the jacket and both shoes in rotation.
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
  const remaining = [first,await current()];
  assert.notEqual(remaining[0][1][0],remaining[1][1][0]);
  for (let i=2;i<16;i++) {
    await page.clock.fastForward(6500);
    remaining.push(await current());
  }
  assert.deepEqual(new Set(remaining.map(([coat])=>coat[2])),new Set(views.flat().slice(1)));
  console.log('PASS bad image skipped, seven remaining jacket views, 6500 ms interval');
  await page.context().close();
}

try {
  await Promise.all([gestures(),cycles()]);
  assert.deepEqual(errors,[]);
  console.log('PASS ten offline photos, four header sizes, zero JS and console errors');
} finally {
  await browser.close();
}

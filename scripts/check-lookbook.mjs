// Node 22+, playwright-core and Chrome. Use CHROME_BIN for a custom executable.
// node scripts/check-lookbook.mjs http://127.0.0.1:8080/ [screenshot-dir]
// Accepts a deployed URL. Two fresh profiles, GET only, real idle timers, no checkout.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
import {mkdirSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
const {chromium} = createRequire(import.meta.url)('playwright-core');
const [, , url, output] = process.argv;
assert.ok(url && /^https?:\/\//.test(url), 'Pass the local or deployed kiosk URL as the first argument');
if (output) mkdirSync(output, {recursive:true});
const models = {
  p: ['BV1021-023','BV1021-112','BV1021-022'],
  air: ['DD8959-100','DD8959-001','IX7363-104'],
  z: ['IV4311-102','IV4311-100','HQ0458-202']
};

// SHA-256 of the 45 binary SHA-256 digests (thumbnail then views 1–4, in the order above)
// from the approved standalone HTML. Check the real offline files, not just their URLs.
async function verifyCache(page) {
  const digest = await page.evaluate(async skus => {
    const paths = skus.flatMap(sku => ['.png','-1.jpg','-2.jpg','-3.jpg','-4.jpg']
      .map(ext => './lookbook/images/' + sku + ext));
    const hashes = await Promise.all(paths.map(async path => {
      const cached = await caches.match(path);
      if (!cached?.ok) throw Error('Missing offline photo ' + path);
      return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', await cached.arrayBuffer())));
    }));
    for (const name of await caches.keys()) {
      if ((await (await caches.open(name)).keys()).some(r => new URL(r.url).pathname.endsWith('/nike_kr_live_stock.json')))
        throw Error('Live stock should not be cached');
    }
    return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new Uint8Array(hashes.flat()))));
  }, Object.values(models).flat());
  assert.equal(Buffer.from(digest).toString('hex'), 'b66b236a52c3bc0b1557e9b41275859678fb7cffd071e20d6094e680e8f4d6b8');
}

// Compare to the four responses actually received in the frame, not local files or a second fetch.
function checkStock(feeds, now, sku, inputs, source, note) {
  const fresh = feeds.filter(f => f.time <= now && now - f.time < 86400000);
  const override = fresh.find(f => f.name === 'live_stock')?.data;
  const live = override && (override.extra?.[sku] || override.recommended?.[sku] || override.items?.[sku]);
  const current = live ? fresh.find(f => f.data === override) : fresh
    .filter(f => Array.isArray(f.data.items) && f.data.items.some(item => item.sku === sku))
    .sort((a,b) => b.time - a.time)[0];
  const item = live || current?.data.items.find(i => i.sku === sku);
  const rows = (item?.sizes || []).map(s => Array.isArray(s)
    ? [s[0],s[1],s.length === 2 || s[2]] : [s?.label,s?.upc,s?.avail]);
  const available = new Set(rows.filter(([size,upc,on]) => /^\d{3}$/.test(size) && /^\d{12}$/.test(upc) && on === true)
    .map(([size]) => String(size)));
  const soldOut = item?.active === false || (rows.length > 0 && rows.every(([size,,on]) => /^\d{3}$/.test(size) && on === false));
  const known = soldOut || available.size > 0;
  assert.equal(source, known ? current.name : 'request', sku + ' stock source');
  if (known) assert.equal(note, '', sku + ' stock timestamp');
  else assert.doesNotMatch(note, /온라인|기준/);
  for (const i of inputs) {
    assert.equal(i.disabled, soldOut || (known && !available.has(i.size)), sku + ' ' + i.size);
  }
}

async function check(browser, width, height) {
  const tag = width < height ? 'portrait' : 'landscape';
  const page = await browser.newPage({viewport:{width,height}, deviceScaleFactor:1, hasTouch:true,
    reducedMotion:'reduce', timezoneId:'Asia/Seoul', locale:'ko-KR'});
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  // An unavailable winter category must still open the original interactive lookbook.
  await page.addInitScript(() => {
    const decode = HTMLImageElement.prototype.decode;
    HTMLImageElement.prototype.decode = function() {
      if (/\/lookbook\/images\/(IO9004-010|IO9125-507)(-\w+)?\.webp$/.test(this.src))
        return Promise.reject(new Error('Simulated missing jacket'));
      return decode.call(this);
    };
  });
  await page.context().route('**/*', r => {
    if (r.request().method() === 'GET') return r.continue();
    errors.push('Blocked ' + r.request().method() + ' ' + r.request().url());
    return r.abort();
  });
  const shot = async name => {
    if (output) await page.screenshot({path:join(output, 'after-' + name + '-' + tag + '.png')});
  };
  const main = await page.goto(url, {waitUntil:'domcontentloaded', timeout:30000});
  assert.equal(main.status(), 200);
  const html = createHash('sha256').update(await main.body()).digest('hex');
  await page.waitForSelector('body[data-ready="1"]');
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(1000);
  await shot('kiosk');
  await page.waitForFunction(() => !!navigator.serviceWorker.controller, null, {timeout:30000});
  await verifyCache(page);
  const book = page.frameLocator('#lookbookFrame');
  const el = selector => book.locator(selector);
  const tap = selector => el(selector).tap();
  const home = async () => {
    await el('#home:checked').waitFor({state:'attached'});
    assert.equal(await el('#show:checked, .sizes input:checked, .colors input:checked').count(), 0);
    assert.deepEqual(await el('main').evaluate(m => [m.offsetWidth,m.offsetHeight]), [width,height]);
    await el('.photo .first img').evaluateAll(imgs => Promise.all(imgs.map(img => img.decode())));
  };
  const exit = async () => {
    await page.locator('#attract[open],#lookbookFrame').first().waitFor({state:'detached'});
    await page.waitForTimeout(550);
    assert.equal(await page.locator('dialog[open]').count(), 0);
    await page.locator('.dock .cta').waitFor({state:'visible'});
  };

  const responses = new Map();
  page.on('response', response => {
    const m = /\/nike_kr_(live_stock|smallsize_catalog|bigsize_catalog|af1_catalog)\.json\?t=/.exec(response.url());
    if (m && response.frame() !== page.mainFrame()) responses.set(m[1], response);
  });
  const start = await page.evaluate(() => {
    document.dispatchEvent(new Event('pointerdown'));
    return performance.now();
  });
  await page.waitForFunction(() => document.querySelector('#attract').open, null, {timeout:34000});
  const idle = Math.round(await page.evaluate(() => performance.now()) - start);
  assert.ok(idle >= 29800 && idle < 33000, tag + ' idle ' + idle);
  await home();
  await el('html[data-stock="ready"]').waitFor({state:'attached'});
  await page.waitForTimeout(560);
  await shot('idle');
  assert.equal(responses.size, 4, 'Expected four fresh feed requests');
  const feeds = await Promise.all([...responses].map(async ([name, response]) => {
    assert.equal(response.status(), 200, name);
    const data = await response.json();
    const time = Date.parse(data.fetchedAt);
    assert.ok(Number.isFinite(time), name + ' timestamp');
    return {name,data,time};
  }));
  const now = Date.now();
  console.log('PASS', tag, 'idle', idle, 'ms, 45 original photos in offline cache');

  // Use each visible control. Disabled labels must not silently select an adjacent size.
  await tap('.photo.p .hit');
  const results = [];
  for (const [model, skus] of Object.entries(models)) {
    if (model !== 'p') await tap('.models [for=' + model + ']');
    const panel = '.info.' + model;
    for (const [i, sku] of skus.entries()) {
      const selected = panel + ' .swatch[data-sku="' + sku + '"]';
      if (i) await tap(selected);
      assert.equal(await el(selected).getAttribute('aria-pressed'), 'true');
      assert.equal(await el('.sizes input:checked').count(), 0, sku + ' retained last size');
      assert.equal(await el(panel + ' .title b:visible').innerText(), sku);
      const grid = panel + ' .sizes[data-v="' + model + '-' + i + '"]';
      await el(grid).waitFor({state:'visible'});
      if (model === 'air' && !i) await shot('air');
      for (const angle of [2,3,4,1]) {
        await tap(panel + ' .thumbs label[for="' + model + '-pic-' + angle + '"]');
        assert.ok(await el('#' + model + '-pic-' + angle).isChecked());
        const img = el('.photo.' + model + ' .still').nth(angle - 1).locator('img');
        const photo = await img.evaluate(async image => {
          await image.decode();
          const frame = image.closest('.photo').getBoundingClientRect();
          const view = image.parentElement.getBoundingClientRect();
          if (Math.abs(frame.left - view.left) > 1) throw Error('Photo is outside the visible slide');
          return image.src.split('/').pop();
        });
        assert.equal(photo, sku + '-' + angle + '.jpg');
      }
      const inputs = await el(grid + ' input').evaluateAll(nodes => nodes.map(i => ({size:i.value, disabled:i.disabled})));
      assert.deepEqual(inputs.map(i => +i.size), Array.from({length:sku.startsWith('DD8959') ? 15 : 9}, (_,n) => 220 + n*5));
      const enabled = inputs.filter(i => !i.disabled).map(i => i.size);
      const source = await el(grid).getAttribute('data-source');
      const status = el(grid + ' .online');
      const note = await status.textContent();
      assert.equal(await status.isVisible(), source === 'request', sku + ' stock notice visibility');
      checkStock(feeds, now, sku, inputs, source, note);
      results.push({sku, source, note, enabled});
      const label = size => grid + ' label[data-size="' + size + '"]';
      for (const {size,disabled} of inputs) {
        if (disabled) {
          const box = await el(label(size)).boundingBox();
          await page.touchscreen.tap(box.x + box.width/2, box.y + box.height/2);
          assert.equal(await el('.sizes input:checked').count(), 0, sku + ' disabled ' + size);
        }
      }
      for (const size of enabled) {
        await tap(label(size));
        assert.equal(await el(grid + ' input:checked').inputValue(), size);
      }
      if (!enabled.length) continue;
      const size = enabled.includes('240') ? '240' : enabled[0];
      await tap(label(size));
      if (model === 'z' && i !== 1) await shot(i ? 'brown' : 'vomero');
      await tap(panel + ' .cta');
      await el('.service .reset').waitFor({state:'visible'});
      assert.equal(await el('.service .ref:visible').innerText(), sku);
      assert.equal(await el('.service .chosen b').innerText(), size);
      assert.equal(await el('.service .message b').innerText(), size);
      assert.equal(await el('.service .proof img:visible').getAttribute('src'), 'images/' + sku + '-1.jpg');
      if (sku !== models.z.at(-1)) await tap('.service .change');
    }
  }
  // A sold-out final color must stay in detail view, with no stale consultation.
  const consulting = results.at(-1).enabled.length > 0;
  assert.equal(await el('#show').isChecked(), consulting);
  const last = await el('html').evaluate(() => Date.now());
  await shot(consulting ? 'staff' : 'unavailable');
  console.log('PASS', tag, '36 photos and 93 size controls, enabled', results.map(r => r.enabled.length));
  const selectedSize = await el('.service .chosen b').textContent();
  await page.setViewportSize({width:height, height:width});
  assert.equal(await el('.service .chosen b').textContent(), selectedSize);
  assert.equal(await el(consulting ? '.service .ref:visible' : '.info.z .title b:visible').innerText(), models.z.at(-1));
  await page.setViewportSize({width,height});
  await el('#home:checked').waitFor({state:'attached',timeout:34000});
  const reset = await el('html').evaluate(() => Date.now()) - last;
  assert.ok(reset >= 29500 && reset < 33000, tag + ' reset ' + reset);
  await home();
  await tap('.photo.air .hit');
  await tap('.back');
  await home();
  await tap('#exit-lookbook');
  await exit();

  // No browser HTTP cache: the service worker must restore the kiosk from a cold reload.
  await page.context().setOffline(true);
  await page.reload({waitUntil:'domcontentloaded'});
  await page.waitForSelector('body[data-ready="1"]');
  await page.evaluate(() => ACT.attract());
  await home();
  await tap('.photo.p .hit');
  await tap('.models [for=z]');
  await tap('.swatch[data-sku="HQ0458-202"]');
  const offline = '.sizes[data-v="z-2"]';
  assert.equal(await el(offline).getAttribute('data-source'), 'request');
  assert.match(await el(offline + ' .online').innerText(), /오프라인/);
  await tap(offline + ' label[data-size="240"]');
  await shot('offline');
  await tap('.info.z .cta');
  assert.equal(await el('.service .ref:visible').innerText(), 'HQ0458-202');
  assert.equal(await el('.service .chosen b').innerText(), '240');
  await tap('.service .reset');
  await home();
  await page.keyboard.press('Escape');
  await exit();
  assert.deepEqual(errors, []);
  console.log('PASS', tag, 'reset',reset,'ms, kiosk return, offline reload, request, reset and Escape');
  await page.context().close();
  return {width,height,html,idle,reset,results};
}

const browser = await chromium.launch(process.env.CHROME_BIN ? {executablePath:process.env.CHROME_BIN} : {channel:'chrome'});
try {
  const checks = await Promise.all([check(browser,800,1280),check(browser,1280,800)]);
  assert.equal(checks[0].html, checks[1].html);
  const report = {url,checked:new Date(),engine:browser.version(),checks};
  if (output) writeFileSync(join(output,'after.json'), JSON.stringify(report,null,2) + '\n');
  console.log('PASS', url, checks[0].html);
} finally {
  await browser.close();
}

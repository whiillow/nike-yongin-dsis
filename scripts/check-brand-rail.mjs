// node scripts/check-brand-rail.mjs http://127.0.0.1:8080/ (Chrome and playwright-core)
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const {chromium} = createRequire(import.meta.url)('playwright-core');
const url = process.argv[2];
assert.match(url || '', /^https?:\/\//);
const browser = await chromium.launch(process.env.CHROME_BIN ? {executablePath:process.env.CHROME_BIN} : {channel:'chrome'});

const palette = {
  acg:['#FFE3D1','#EA580C'], skims:['#F0E2DC','#A67B70'], gore:['#DCECF9','#31475F'],
  af1:['#FAFBFC','#94A3B8'], run:['#F0FBC8','#B8E600']
};
const rgb = hex=>'rgb('+hex.slice(1).match(/../g).map(c=>parseInt(c,16)).join(', ')+')';

// Compare the surrounding surfaces, including any overlays, with the unselected home screen.
function surroundings() {
  return $$('#brandRail,.hero-banner,#brandCount,#brandRail button').map(el=>
    [null,'::before','::after'].map(pseudo=>{
      const s = getComputedStyle(el,pseudo);
      return [s.content,s.color,s.backgroundColor,s.backgroundImage,s.borderColor,s.boxShadow,s.animationName];
    })
  );
}

async function check(width,height) {
  const page = await browser.newPage({viewport:{width,height}, hasTouch:true, locale:'ko-KR', timezoneId:'Asia/Seoul'});
  const errors = [];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',m=>{if(m.type()==='error') errors.push(m.text())});
  await page.goto(url);
  await page.waitForFunction(()=>data.extra && $('#brandRail img').complete);
  const tap = selector=>page.locator(selector).tap();
  const active = '#brandRail [aria-pressed=true]';
  const counts = {};
  const neutral = await page.evaluate(surroundings);
  for (const [key,[tint,rim]] of Object.entries(palette)) {
    await tap('[data-brand="'+key+'"]');
    await page.waitForFunction(()=>!$('#brandCount').hidden);
    assert.equal(await page.locator(active).getAttribute('data-brand'),key);
    assert.deepEqual(await page.evaluate(surroundings),neutral,key+' tinted a surrounding surface');
    const lens = await page.evaluate(async()=>{
      const el = $('#brandRail .category-lens'), cue = getComputedStyle(el,'::before');
      if (cue.animationName!=='brandSheen' || cue.animationIterationCount!=='1' || cue.animationDuration!=='0.58s')
        throw Error('Missing one-shot lens sheen');
      await Promise.all(el.getAnimations({subtree:true}).map(a=>a.finished));
      const selected = $('#brandRail [aria-pressed=true]').getBoundingClientRect(), rect = el.getBoundingClientRect();
      if (Math.abs(rect.left+rect.width/2-selected.left-selected.width/2)>1) throw Error('Lens off selection');
      const {backgroundColor,boxShadow,opacity} = getComputedStyle(el);
      return {backgroundColor,boxShadow,opacity};
    });
    assert.equal(lens.opacity,'1');
    assert.equal(lens.backgroundColor,rgb(tint));
    assert.ok(lens.boxShadow.includes(rgb(rim)),key+' rim');
    assert.deepEqual(await page.evaluate(surroundings),neutral,key+' changed a surrounding surface');
    counts[key] = await page.evaluate(key=>{
      const list = visibleList(), buttons = $$('#brandRail button');
      if (new Set(list.map(p=>p.sku)).size!==list.length || list.some(p=>!eventStock(p))) throw Error('Duplicate or unavailable SKU');
      if ($$('#cards .card').length!==list.length || parseInt($('#brandCount').textContent)!==list.length) throw Error('Incorrect count');
      if (!list.length && (!$('.empty-g') || !$('.spot').hidden || !$('.dock .cta').disabled)) throw Error('Invalid empty state');
      if ($('#scroll').scrollWidth>innerWidth) throw Error('Horizontal overflow');
      let right = 0;
      for (const button of buttons) {
        const box = button.getBoundingClientRect(), logo = button.querySelector('img'), r = logo.getBoundingClientRect();
        if (button.dataset.brand!==key && !getComputedStyle(logo).filter.includes('grayscale(1)'))
          throw Error('Inactive logo retained color '+button.dataset.brand);
        if (!logo.naturalWidth || box.left<=right || box.right>innerWidth || r.left<box.left || r.right>box.right ||
            r.top<box.top || r.bottom>box.bottom) throw Error('Logo fit '+key);
        right = box.right;
      }
      return list.length;
    },key);
    for (const reset of [active,'[data-gender=all]','[data-shelf=top5]','[data-shelf=recommended]']) {
      if (reset!==active) await tap('[data-brand="'+key+'"]');
      await tap(reset);
      assert.equal(await page.locator(active).count(),0);
      assert.equal(await page.evaluate(()=>collection),'');
      assert.equal(await page.locator('#brandRail .category-lens.is-clear').count(),1);
    }
  }
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.locator('[data-brand=acg]').press('ArrowRight');
  assert.equal(await page.locator(active).getAttribute('data-brand'),'skims');
  await page.locator(active).dragTo(page.locator('[data-brand=af1]'));
  assert.equal(await page.locator(active).getAttribute('data-brand'),'af1');
  assert.equal(await page.evaluate(()=>[$('#brandRail'),$('#brandCount')].flatMap(el=>el.getAnimations({subtree:true})).length),0);
  await tap(active);
  await page.evaluate(()=>{
    for (const [name,expected] of [
      ['ACG 페가수스 트레일 고어텍스',['acg','gore','run']], ['나이키스킴스',['skims']],
      ['에어 포스 1 GORE-TEX',['gore','af1']], ['보메로 18',['run']], ['GTX',['gore']],
      ['페가수스 1 G 골프화',[]], ['줌 보메로 5',[]], ['TRUNK',[]], ['JORDAN TRUNNER',[]], ['런치 토트백',[]]
    ]) {
      const found = brandKeys.filter(k=>matchesBrand(k,{name}));
      if (found.join()!==expected.join()) throw Error('Classification '+name+' '+found);
    }
  });
  await page.evaluate(()=>navigator.serviceWorker.ready);
  assert.ok(await page.evaluate(async()=>{
    const logos = $$('#brandRail img');
    const cached = await Promise.all(logos.map(img=>caches.match(img.src)));
    return cached.length===5 && cached.every(r=>r?.ok);
  }));
  assert.deepEqual(errors,[]);
  console.log('PASS',width+'x'+height,counts,'lens tints and rims, neutral surroundings, sheen, reduced motion, keyboard, drag, resets, fit, aliases, offline logos');
  await page.close();
}
try {
  for (const [width,height] of [[800,1280],[1280,800],[390,844]]) await check(width,height);
} finally {
  await browser.close();
}

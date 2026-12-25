// node scripts/check-cutouts.mjs · Chrome and playwright-core, no server or network.
import {readdirSync} from 'node:fs';
import {createRequire} from 'node:module';
import {fileURLToPath, pathToFileURL} from 'node:url';

const root = new URL('../', import.meta.url);
const assets = readdirSync(new URL('assets/hd/', root))
  .filter(name => /\.(webp|png|jpe?g)$/i.test(name)).map(name => 'assets/hd/' + name);

// Run against the actual kiosk and checkout feeds, including stock-dependent replacements.
async function inspect(files) {
  await loadCatalog('small');
  if (Object.values(catalogs).some(c => !c.items.length)) throw Error('Missing catalog data');
  const errors = [], paths = new Set(files), skus = new Set(), picks = new Set();
  function checkSource(p) {
    const src = img(p);
    skus.add(p.sku);
    const names = [p.sku, p.sku + '-1200', 'catalog-' + p.sku];
    if (!paths.has(src) || !names.some(name => src === 'assets/hd/' + name + '.webp') || img(p,true) !== src) {
      errors.push(p.sku + ' needs a local cutout for this colorway: ' + src.slice(0, 100));
    }
  }
  const today = currentDay;
  for (const category of CATS) {
    const pool = productPool(category);
    pool.forEach(checkSource);
    for (const wave of [...EVENT_WAVES, null]) {
      currentDay = wave?.start || today;
      // Check reserve preferences even when none of the current top five sold out.
      for (const sku of wave?.[category] || []) checkSource(pool.find(p => p.sku === sku) || {sku});
      for (const gender of GENDERS) {
        const eligible = pool.filter(p => matchesGender(p, category, gender));
        const shelf = eventShelf(category, eligible, gender);
        for (const p of shelf) {
          checkSource(p);
          if (wave && gender === 'all') picks.add(p.sku);
        }
      }
    }
  }
  for (const sku of Object.keys(GUIDE_CONTENT)) checkSource({sku});

  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d', {willReadFrequently:true});
  for (const file of files) {
    const photo = new Image();
    photo.src = file;
    try { await photo.decode(); } catch { errors.push(file + ' cannot decode'); continue; }
    const w = canvas.width = photo.naturalWidth, h = canvas.height = photo.naturalHeight;
    ctx.drawImage(photo, 0, 0);
    const rgba = ctx.getImageData(0, 0, w, h).data;
    const alpha = (x,y) => rgba[(y*w+x)*4+3];
    const corners = [alpha(0,0), alpha(w-1,0), alpha(0,h-1), alpha(w-1,h-1)];
    let border = 0, solid = 0, left = w, right = 0, top = h, bottom = 0;
    for (let y=0; y<h; y++) for (let x=0; x<w; x++) {
      if (alpha(x,y) <= 12) continue;
      if (!x || !y || x===w-1 || y===h-1) border++;
      solid++;
      left = Math.min(left,x); right = Math.max(right,x);
      top = Math.min(top,y); bottom = Math.max(bottom,y);
    }
    // A tightly trimmed sole may touch an edge. A studio rectangle, even padded, must fail.
    const fill = solid / ((right-left+1)*(bottom-top+1));
    if (!solid || Math.max(w,h)<400 || Math.max(right-left+1,bottom-top+1)<300 || corners.some(a => a>12) ||
        border > (2*w+2*h-4)*0.35 || fill>0.97) {
      errors.push(file + ' ' + w + 'x' + h + ' corner alpha=' + corners +
        ' border pixels=' + border + ' bounding box fill=' + fill.toFixed(3));
    }
  }
  if (errors.length) throw Error([...new Set(errors)].join('\n'));
  return {images:files.length, skus:skus.size, picks:picks.size};
}

export async function checkCutouts(browser) {
  const page = await browser.newPage({serviceWorkers:'block'});
  try {
    await page.clock.setFixedTime(new Date('2026-12-25T16:00:00+09:00'));
    await page.route('**/*', route => {
      const {origin, pathname} = new URL(route.request().url());
      const file = pathname.slice(1) || 'index.html';
      if (origin !== 'http://localhost' || !/^(index\.html|nike_kr_\w+\.json|assets\/hd\/[\w.-]+)$/.test(file)) {
        return route.abort();
      }
      if (file.startsWith('assets/') && !assets.includes(file)) return route.fulfill({status:404});
      return route.fulfill({path:fileURLToPath(new URL(file, root))});
    });
    await page.goto('http://localhost/', {waitUntil:'domcontentloaded'});
    await page.waitForFunction(() => data.extra && ['big','equip','af1'].every(k => catalogs[k].items.length));
    const result = await page.evaluate(inspect, assets);
    console.log('PASS cutouts:', result.images, 'files,', result.skus, 'SKUs including', result.picks, 'wave picks');
  } finally {
    await page.close();
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const {chromium} = createRequire(import.meta.url)('playwright-core');
  const browser = await chromium.launch(process.env.CHROME_BIN ? {executablePath:process.env.CHROME_BIN} : {channel:'chrome'});
  try { await checkCutouts(browser); } finally { await browser.close(); }
}

// Run from a checkout with Node.js and Chrome: node scripts/check-card-backgrounds.mjs
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';

// Runs in the kiosk page's Chrome context.
async function checkBackgrounds() {
  const transparent = 'rgba(0, 0, 0, 0)';
  const white = 'rgb(255, 255, 255)';
  function checkSurface(element, name, expectedColor = transparent) {
    if (!element) throw new Error(`Missing ${name}`);
    const {backgroundColor, backgroundImage} = getComputedStyle(element);
    if (backgroundColor !== expectedColor) throw new Error(`${name}: expected ${expectedColor}, got ${backgroundColor}`);
    if (backgroundImage !== 'none') {
      throw new Error(`${name}: unexpected background layer ${backgroundImage}`);
    }
  }

  if (document.body.dataset.ready !== '1') throw new Error('The kiosk did not initialize');
  checkSurface(document.body, 'Page canvas', white);
  checkSurface(document.querySelector('.app'), 'App shell');
  checkSurface(document.querySelector('.spot'), 'Spotlight panel');
  const guidePanel = matchMedia('(min-width: 1100px) and (max-height: 960px) and (orientation: landscape)').matches;
  checkSurface(document.querySelector('.reco'), 'Recommendation panel');
  if (guidePanel) checkSurface(document.querySelector('.find-sec'), 'Guide panel');

  const cards = [...document.querySelectorAll('#cards .card')];
  if (cards.length !== 5 || cards.filter(card => card.getAttribute('aria-pressed') === 'true').length !== 1) {
    throw new Error('Expected five product cards with one selected');
  }
  async function checkPhoto(slot, name) {
    checkSurface(slot, `${name} photo slot`);
    const image = slot.querySelector('img');
    checkSurface(image, `${name} photo`);
    const loading = image.getAttribute('loading');
    try {
      image.loading = 'eager';
      await image.decode();
      if (!image.naturalWidth || image.getAttribute('src') === NOIMG) throw new Error(`${name}: missing product image`);
    } finally {
      if (loading === null) image.removeAttribute('loading');
      else image.setAttribute('loading', loading);
    }
  }

  await Promise.all([
    ...cards.map((card, index) => {
      const name = `Card ${index + 1} (${card.getAttribute('aria-pressed') === 'true' ? 'selected' : 'unselected'})`;
      checkSurface(card, name, card.getAttribute('aria-pressed') === 'true' ? white : transparent);
      return checkPhoto(card.querySelector('.box'), name);
    }),
    checkPhoto(document.querySelector('#spotImg'), 'Spotlight'),
    checkPhoto(document.querySelector('.reco-thumb'), 'Recommendation'),
  ]);
}

const browserCheck = `(${checkBackgrounds})()`;

// evaluate runs an expression in the loaded kiosk page, awaits its promise and propagates errors.
export function assertCardBackgrounds(evaluate) {
  return evaluate(browserCheck);
}

function runFromCheckout() {
  const chrome = process.env.CHROME_BIN || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
  const fixture = mkdtempSync(join(tmpdir(), 'dsis-card-backgrounds-'));
  try {
    const page = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
    const probe = `<script>
      ${browserCheck}.then(
        () => parent.postMessage({cardBackgroundCheck: 'pass'}, '*'),
        error => parent.postMessage({cardBackgroundCheck: error.message}, '*')
      );
    </script>`;
    writeFileSync(join(fixture, 'index.html'), page.replace('</body>', () => probe + '</body>'));

    const harness = join(fixture, 'harness.html');
    for (const [width, height] of [[800, 1280], [1280, 800]]) {
      // An iframe gives the page exact CSS dimensions across Chrome installations.
      writeFileSync(harness, `<!doctype html><body><script>
        addEventListener('message', ({source, data}) => {
          if (source === document.querySelector('iframe').contentWindow && data?.cardBackgroundCheck) {
            document.body.dataset.cardBackgroundCheck = encodeURIComponent(data.cardBackgroundCheck);
          }
        });
      </script><iframe src="index.html" width="${width}" height="${height}" style="border:0"></iframe>`);
      const dom = execFileSync(chrome, [
        '--headless', '--no-first-run', '--disable-background-networking', '--dump-dom',
        '--virtual-time-budget=8000', `--user-data-dir=${fixture}/chrome`, '--window-size=1360,1400',
        pathToFileURL(harness).href,
      ], {encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 8 * 1024 * 1024, timeout: 20000});
      const result = dom.match(/<body\b[^>]*\bdata-card-background-check="([^"]+)"/)?.[1];
      assert.equal(result && decodeURIComponent(result), 'pass', `Card backgrounds at ${width}×${height}`);
      console.log(`PASS · card backgrounds at ${width}×${height}`);
    }
  } finally {
    rmSync(fixture, {recursive: true, force: true, maxRetries: 5});
  }
}

if (import.meta.main ?? (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url)) {
  runFromCheckout();
}

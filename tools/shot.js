// headless check: builds nothing, opens dist/index.html in Chromium (SwiftShader), reports console errors, saves screenshots
// usage: node tools/shot.js [outDir] [query]   e.g. node tools/shot.js /tmp/shots "play=1"
const { chromium } = require('playwright'), path = require('path'), fs = require('fs');
(async () => {
  const out = process.argv[2] || path.join(__dirname, '..', 'shots'), query = process.argv[3] || 'play=1', script = process.argv[4];
  fs.mkdirSync(out, { recursive: true });
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--js-flags=--expose-gc'] });
  const page = await browser.newPage({ viewport: { width: +process.env.VW || 1280, height: +process.env.VH || 720 }, deviceScaleFactor: 1 });
  const errs = []; page.on('console', m => { if ((m.type() === 'error' || m.type() === 'warning') && !/AudioContext|GPU stall|fullscreen|orientation/.test(m.text())) errs.push(m.type() + ': ' + m.text()); }); page.on('pageerror', e => errs.push('pageerror: ' + e.message));
  await page.goto('file://' + path.join(__dirname, '..', 'dist', 'index.html') + '?shot=1&lang=zh&' + query);
  try { await page.waitForFunction(() => window.__nl && window.__nl.A.state !== 'boot', null, { timeout: 45000 }); } catch (e) { console.log('BOOT TIMEOUT\n' + errs.join('\n')); await browser.close(); process.exit(1); }
  const steps = script ? JSON.parse(fs.readFileSync(script, 'utf8')) : [{ wait: 1500, name: 'a' }];
  for (const st of steps) {
    if (st.eval) { const r = await page.evaluate(st.eval); if (r !== undefined) console.log('eval:', JSON.stringify(r)); }
    if (st.key) await page.keyboard.press(st.key);
    if (st.click) await page.click(st.click);
    if (st.wait) await page.waitForTimeout(st.wait);
    if (st.name) { await page.screenshot({ path: path.join(out, st.name + '.png') }); console.log('shot', st.name); }
  }
  console.log(errs.length ? errs.slice(0, 30).join('\n') : 'no console errors');
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });

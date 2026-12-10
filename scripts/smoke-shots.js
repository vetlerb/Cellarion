#!/usr/bin/env node
// Skjermbilder til røyktesten, og en sammenligning som bare viser det som er endret.
// Kjøres av Vetle i codespacen, mot appen i Docker (docker compose up --build).
//
// Skriptet ligger på branchen test/smoke-data i forken, som aldri sendes upstream.
// Det kopieres til hjemmemappen (~) og kjøres derfra, så det virker uansett hvilken
// branch klonen står på. Hent det på nytt etter hver retting:
//   git fetch origin test/smoke-data && git show origin/test/smoke-data:scripts/smoke-shots.js > ~/smoke-shots.js
//
// Én gang per codespace:
//   cd ~ && npm i playwright && npx playwright install --with-deps chromium
//
// Alle kommandoer kjøres fra ~:
// 1) Appen bygget fra main:        node smoke-shots.js shoot before /cellars /bottles/<id> ...
// 2) Appen bygget fra testbranchen: node smoke-shots.js shoot after  /cellars /bottles/<id> ...
// 3)                               node smoke-shots.js compare before after
//    → smoke/diff/: ett bilde per skjermbilde som er endret (før | etter | endring),
//      beskåret til området som endret seg, og smoke/diff/summary.txt.
//    Last opp smoke/diff (zip) i chatten. Bilder uten endring sendes ikke.
//
// Hvert skjermbilde tas på telefon (390 px, berøring) og PC (1440 px), i lyst og
// mørkt tema. Feil i konsollen og svar fra /api/ med status 400 og over skrives til
// smoke/<navn>/console-<bredde>.txt.
//
// Innenfor ett tema lastes bare den første ruten på nytt. De andre åpnes inne i
// appen, som når man klikker på en lenke. En side som bare ser feil ut når den
// åpnes direkte i adressefeltet, må derfor testes for hånd.
//
// 4) Et lite utsnitt i stor skala, før over etter (koordinatene fra summary.txt):
//      node smoke-shots.js zoom before after <fil.png> <x> <y> <bredde> <høyde> [skala]
//    → smoke/zoom/<fil>-<x>-<y>.png
// I en Claude-økt i skyen gjør scripts/smoke-round.sh steg 1 til 3 med én kommando.
//
// SMOKE_THEMES=light tar bare lyst tema (halvparten av bildene).
// Til skjermbilder i en PR: SMOKE_SCALE=2 gir skarpe bilder, og SMOKE_CLIP=700 tar
// bare de øverste 700 px av skjermen, uten bunnmenyen på telefon. Bruk dem bare
// med `shoot after` (eller en egen mappe), ikke til sammenligningen.
// Uten SMOKE_CLIP gjøres vinduet like høyt som siden før bildet tas, så faste
// elementer som bunnmenyen står nederst og ikke midt over innholdet.
// SMOKE_TARGETS=desktop (eller phone) tar bare den ene bredden, for eksempel når
// en kjøring stoppet halvveis. Bildene som allerede er tatt, blir liggende.
//
// Miljø: SMOKE_URL (standard http://localhost), SMOKE_USER, SMOKE_PASS (demobrukeren).
// Databasen ligger i et Docker-volum og er lik i begge kjøringene, så id-er i
// rutene kan gjenbrukes. Hver kjøring logger inn én gang, og PC-delen gjenbruker
// økten fra telefonen. Får du
// «for mange forespørsler», kjør `docker compose restart backend`.

const fs = require('fs');
const path = require('path');
const { chromium, devices } = require('playwright');

const BASE = (process.env.SMOKE_URL || 'http://localhost').replace(/\/$/, '');
const USER = process.env.SMOKE_USER || 'user@cellarion.app';
const PASS = process.env.SMOKE_PASS || 'User1234!demo';
const ROOT = path.resolve('smoke');
const KNOWN_NOISE = [/\/api\/exchange-rates/, /status of 503 \(Service Unavailable\)/];
const THEMES = (process.env.SMOKE_THEMES || 'light,dark').split(',').map((t) => t.trim());
const SCALE = Number(process.env.SMOKE_SCALE) || 1;
const CLIP = Number(process.env.SMOKE_CLIP) || 0;
const TARGETS = {
  // Scale 1 by default keeps the images small: they are compared and uploaded, not printed.
  phone: { ...devices['iPhone 13'], viewport: { width: 390, height: 844 }, deviceScaleFactor: SCALE },
  desktop: { viewport: { width: 1440, height: 900 }, deviceScaleFactor: SCALE },
};

const slug = (route) => route.replace(/^\/+/, '').replace(/[^a-zA-Z0-9]+/g, '-').replace(/-$/, '') || 'home';

async function login(page, out) {
  await page.goto(`${BASE}/login`, { waitUntil: 'domcontentloaded' });
  await page.fill('input[autocomplete="username"]', USER);
  await page.fill('input[autocomplete="current-password"]', PASS);
  try {
    await Promise.all([
      page.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 20000 }),
      page.click('form button[type="submit"]'),
    ]);
  } catch (e) {
    const file = path.join(out, 'login-error.png');
    await page.screenshot({ path: file }).catch(() => {});
    const msg = await page.locator('[role="alert"], .error, .alert, [class*="error"]').allInnerTexts().catch(() => []);
    throw new Error(`Innloggingen feilet. Melding på siden: «${msg.join(' ').trim() || 'ingen'}». Se ${path.relative(process.cwd(), file)}. `
      + 'Står det «too many requests», kjør `docker compose restart backend` og prøv igjen.');
  }
}

// Logs in only when the saved session from the previous width no longer works,
// so one run normally logs in once (the login limit is low).
async function ensureLoggedIn(page, out) {
  await page.goto(`${BASE}/cellars`, { waitUntil: 'load' });
  await settle(page);
  if (new URL(page.url()).pathname.startsWith('/login')) await login(page, out);
}

async function settle(page) {
  // The app keeps an event stream open, so the network is never idle and
  // waiting for networkidle always ran into its cap. A short cap is enough
  // for the page's own API calls; the skeleton check below does the rest.
  await page.waitForLoadState('networkidle', { timeout: 1500 }).catch(() => {});
  await page.waitForFunction(() => !document.querySelector('[class*="skeleton"]'), null, { timeout: 6000 }).catch(() => {});
  await page.evaluate(() => document.fonts && document.fonts.ready);
  await page.waitForTimeout(400);
}

async function shoot(name, routes) {
  if (!routes.length) throw new Error('Gi minst én rute, for eksempel /cellars');
  const out = path.join(ROOT, name);
  fs.mkdirSync(out, { recursive: true });
  const wanted = (process.env.SMOKE_TARGETS || Object.keys(TARGETS).join(',')).split(',').map((t) => t.trim());
  const browser = await chromium.launch();
  let state;
  for (const [target, opts] of Object.entries(TARGETS)) {
    if (!wanted.includes(target)) continue;
    const log = [];
    const ctx = await browser.newContext({ ...opts, reducedMotion: 'reduce', locale: 'en-US', ...(state ? { storageState: state } : {}) });
    const page = await ctx.newPage();
    // Nothing is logged before the first route: on the login page the app asks
    // /api/auth/refresh without a session and gets 401, which is expected.
    let where = '';
    page.on('console', (m) => { if (where && m.type() === 'error') log.push(`${where}  console: ${m.text()}`); });
    page.on('pageerror', (e) => { if (where) log.push(`${where}  pageerror: ${e.message}`); });
    page.on('response', (r) => {
      if (where && r.status() >= 400 && new URL(r.url()).pathname.startsWith('/api/')) log.push(`${where}  ${r.status()} ${r.url()}`);
    });
    await ensureLoggedIn(page, out);
    for (const theme of THEMES) {
      await page.evaluate((t) => localStorage.setItem('cellarion-theme', t), theme);
      for (const [i, route] of routes.entries()) {
        where = `${target} ${theme} ${route}`;
        // Only the first route of a theme loads the page (the theme is read at
        // start). The rest move inside the app like a click on a link, because
        // every full load asks /api/auth/refresh, and a few dozen of those in a
        // row hit the server's refresh limit (429).
        if (i === 0) await page.goto(BASE + route, { waitUntil: 'load' });
        else await page.evaluate((r) => { window.scrollTo(0, 0); history.pushState({}, '', r); window.dispatchEvent(new PopStateEvent('popstate')); }, route);
        await settle(page);
        const file = path.join(out, `${slug(route)}__${target}__${theme}.png`);
        const vp = page.viewportSize();
        if (CLIP) {
          await page.screenshot({ path: file, clip: { x: 0, y: 0, width: vp.width, height: Math.min(CLIP, vp.height) }, animations: 'disabled', caret: 'hide' });
        } else {
          // A full-page shot keeps fixed elements (the bottom menu, the add
          // button) where they are in the first screen, so they cover the middle
          // of a long page. Make the window as tall as the page instead, so they
          // sit at the bottom as after scrolling down, then put it back.
          const h = await page.evaluate(() => document.documentElement.scrollHeight);
          await page.setViewportSize({ width: vp.width, height: Math.max(h, vp.height) });
          await page.waitForTimeout(300);
          await page.screenshot({ path: file, animations: 'disabled', caret: 'hide' });
          await page.setViewportSize(vp);
        }
        console.log('  ', path.relative(process.cwd(), file));
      }
    }
    state = await ctx.storageState();
    await ctx.close();
    const file = path.join(out, `console-${target}.txt`);
    fs.writeFileSync(file, log.join('\n') + '\n');
    console.log(`${target}: ${log.length} feil i konsollen eller fra API-et, se ${path.relative(process.cwd(), file)}`);
  }
  await browser.close();
}

// Compares in the browser with a canvas, so no image library is needed.
async function compare(a, b) {
  const dirA = path.join(ROOT, a), dirB = path.join(ROOT, b), out = path.join(ROOT, 'diff');
  fs.rmSync(out, { recursive: true, force: true });
  fs.mkdirSync(out, { recursive: true });
  const files = fs.readdirSync(dirB).filter((f) => f.endsWith('.png')).sort();
  const browser = await chromium.launch();
  const page = await browser.newPage();
  const summary = [];
  for (const f of files) {
    const pa = path.join(dirA, f);
    if (!fs.existsSync(pa)) { summary.push(`${f}: finnes bare i «${b}»`); continue; }
    const res = await page.evaluate(async ([srcA, srcB]) => {
      const load = (src) => new Promise((ok, bad) => { const i = new Image(); i.onload = () => ok(i); i.onerror = bad; i.src = src; });
      const [ia, ib] = await Promise.all([load(srcA), load(srcB)]);
      const w = Math.max(ia.width, ib.width), h = Math.max(ia.height, ib.height);
      const px = (img) => { const c = new OffscreenCanvas(w, h); const x = c.getContext('2d'); x.fillStyle = '#ff00ff'; x.fillRect(0, 0, w, h); x.drawImage(img, 0, 0); return x.getImageData(0, 0, w, h).data; };
      const A = px(ia), B = px(ib);
      let n = 0, x0 = w, y0 = h, x1 = -1, y1 = -1;
      const mask = new Uint8Array(w * h);
      for (let i = 0; i < w * h; i++) {
        const k = i * 4;
        if (Math.abs(A[k] - B[k]) + Math.abs(A[k + 1] - B[k + 1]) + Math.abs(A[k + 2] - B[k + 2]) > 30) {
          mask[i] = 1; n++;
          const x = i % w, y = (i / w) | 0;
          if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
        }
      }
      if (!n) return { n, w, h, ha: ia.height, hb: ib.height };
      const m = 60;
      x0 = Math.max(0, x0 - m); y0 = Math.max(0, y0 - m); x1 = Math.min(w - 1, x1 + m); y1 = Math.min(h - 1, y1 + m);
      const cw = x1 - x0 + 1, ch = Math.min(y1 - y0 + 1, 2400), gap = 12;
      const c = new OffscreenCanvas(cw * 3 + gap * 2, ch);
      const x = c.getContext('2d');
      x.fillStyle = '#888'; x.fillRect(0, 0, c.width, c.height);
      x.drawImage(ia, x0, y0, cw, ch, 0, 0, cw, ch);
      x.drawImage(ib, x0, y0, cw, ch, cw + gap, 0, cw, ch);
      x.globalAlpha = 0.35; x.drawImage(ib, x0, y0, cw, ch, (cw + gap) * 2, 0, cw, ch); x.globalAlpha = 1;
      x.fillStyle = 'rgba(230,0,0,0.85)';
      for (let yy = 0; yy < ch; yy++) for (let xx = 0; xx < cw; xx++) if (mask[(y0 + yy) * w + (x0 + xx)]) x.fillRect((cw + gap) * 2 + xx, yy, 1, 1);
      // Keep the upload small: at most 1800 px wide.
      const s = Math.min(1, 1800 / c.width);
      const o = new OffscreenCanvas(Math.round(c.width * s), Math.round(c.height * s));
      o.getContext('2d').drawImage(c, 0, 0, o.width, o.height);
      const blob = await o.convertToBlob({ type: 'image/png' });
      const buf = new Uint8Array(await blob.arrayBuffer());
      let bin = ''; for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
      return { n, w, h, ha: ia.height, hb: ib.height, box: [x0, y0, cw, y1 - y0 + 1], png: btoa(bin) };
    }, [`data:image/png;base64,${fs.readFileSync(pa).toString('base64')}`, `data:image/png;base64,${fs.readFileSync(path.join(dirB, f)).toString('base64')}`]);
    const pct = ((res.n / (res.w * res.h)) * 100).toFixed(2);
    const height = res.ha === res.hb ? '' : `, sidehøyde ${res.ha} → ${res.hb} px`;
    if (!res.n) { summary.push(`${f}: uendret`); continue; }
    fs.writeFileSync(path.join(out, f), Buffer.from(res.png, 'base64'));
    summary.push(`${f}: ENDRET, ${pct} % av pikslene, område x${res.box[0]} y${res.box[1]} ${res.box[2]}×${res.box[3]}${height}`);
  }
  await browser.close();
  for (const name of [a, b]) {
    for (const c of fs.readdirSync(path.join(ROOT, name)).filter((f) => /^console.*\.txt$/.test(f)).sort()) {
      const lines = fs.readFileSync(path.join(ROOT, name, c), 'utf8').trim().split('\n').filter(Boolean);
      // Known noise: a stack without internet (a cloud session) has no
      // exchange rates, so /api/exchange-rates answers 503 on every page that
      // shows a price. Counted, not listed.
      const noise = lines.filter((l) => KNOWN_NOISE.some((re) => re.test(l)));
      const rest = lines.filter((l) => !noise.includes(l));
      summary.push('', `--- ${c} fra «${name}» ---`, rest.join('\n') || '(ingen feil)');
      if (noise.length) summary.push(`(${noise.length} linjer kjent støy: valutakurser uten internett)`);
    }
  }
  fs.writeFileSync(path.join(out, 'summary.txt'), summary.join('\n') + '\n');
  console.log(summary.join('\n'));
  console.log(`\nLast opp mappen ${path.relative(process.cwd(), out)} (for eksempel som zip) i chatten.`);
}

// A small cut-out of the same area in two sets, stacked (before on top) and
// scaled up, for a detail the diff images show too small or too wide.
// Writes smoke/zoom/<file>-x-y.png.
async function zoom(a, b, file, x, y, w, h, scale = 3) {
  const [X, Y, W, H, S] = [x, y, w, h, scale].map(Number);
  if (![X, Y, W, H].every(Number.isFinite)) throw new Error('Bruk: zoom <før> <etter> <fil.png> <x> <y> <bredde> <høyde> [skala]');
  const out = path.join(ROOT, 'zoom');
  fs.mkdirSync(out, { recursive: true });
  const src = (set) => `data:image/png;base64,${fs.readFileSync(path.join(ROOT, set, file)).toString('base64')}`;
  const browser = await chromium.launch();
  const page = await browser.newPage();
  const png = await page.evaluate(async ([sa, sb, X, Y, W, H, S, la, lb]) => {
    const load = (s) => new Promise((ok, bad) => { const i = new Image(); i.onload = () => ok(i); i.onerror = bad; i.src = s; });
    const [ia, ib] = await Promise.all([load(sa), load(sb)]);
    const label = 14, gap = 6;
    const c = new OffscreenCanvas(W * S, (H * S + label) * 2 + gap);
    const x = c.getContext('2d');
    x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height);
    x.imageSmoothingEnabled = false;
    x.fillStyle = '#c00'; x.font = '12px sans-serif';
    [[ia, la], [ib, lb]].forEach(([img, name], i) => {
      const top = i * (H * S + label + gap);
      x.fillText(name, 2, top + 11);
      x.drawImage(img, X, Y, W, H, 0, top + label, W * S, H * S);
    });
    const blob = await c.convertToBlob({ type: 'image/png' });
    const buf = new Uint8Array(await blob.arrayBuffer());
    let bin = ''; for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
    return btoa(bin);
  }, [src(a), src(b), X, Y, W, H, S || 3, a, b]);
  await browser.close();
  const name = path.join(out, `${file.replace(/\.png$/, '')}-${X}-${Y}.png`);
  fs.writeFileSync(name, Buffer.from(png, 'base64'));
  console.log(path.relative(process.cwd(), name));
}

const [cmd, ...args] = process.argv.slice(2);
const run = cmd === 'shoot' ? () => shoot(args[0], args.slice(1))
  : cmd === 'compare' ? () => compare(args[0] || 'before', args[1] || 'after')
  : cmd === 'zoom' ? () => zoom(...args)
  : () => Promise.reject(new Error('Bruk: smoke-shots.js shoot <navn> <rute ...> | compare <før> <etter> | zoom <før> <etter> <fil.png> <x> <y> <bredde> <høyde> [skala]'));
run()
  .catch((e) => { console.error(e.message || e); process.exit(1); });

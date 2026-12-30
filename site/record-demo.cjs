// Records one of the landing page's clips, `demo` (answering), `deploy` (two sessions sharing dev) or `deploy-phone`
// (the same, narrow), from a simulator that is already running the scene, `demo` or `deploy`:
//   CORA_HOME=<scratch home> CORA_SIM_SCENE=<scene> node packages/server/dist/cli.js start --sim --no-open --port 4318
//   PLAYWRIGHT=<playwright-core folder> CHROME=<chrome.exe> FFMPEG=<ffmpeg.exe> node site/record-demo.cjs <scratch home> <work folder> <clip>
// Writes site/img/<clip>.mp4 and a still, <clip>.webp. Everything on screen is the real app; only the pointer is drawn.
const { chromium } = require(process.env.PLAYWRIGHT || 'playwright-core');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const [home, work, clip = 'demo'] = process.argv.slice(2);
const talk = clip.startsWith('deploy');
const wide = clip === 'deploy';
const URL = 'http://127.0.0.1:4318';
const POINTER = '<svg width="26" height="30" viewBox="0 0 26 30"><path d="M3 2v21l5.5-5 3.6 8.4 4-1.7-3.6-8.2H20z" fill="#fff" stroke="#111" stroke-width="1.6" stroke-linejoin="round"/></svg>';

(async () => {
  const key = fs.readFileSync(path.join(home, 'ui-token'), 'utf8').trim();
  const frames = path.join(work, 'frames');
  fs.rmSync(frames, { recursive: true, force: true });
  fs.mkdirSync(frames, { recursive: true });
  // a real 2x screen: emulated scaling lays a Flux page out wrong
  const browser = await chromium.launch({ executablePath: process.env.CHROME, args: ['--force-device-scale-factor=2', `--window-size=${wide ? '1138,796' : '1518,996'}`, '--enable-gpu', '--use-angle=d3d11'] });
  const context = await browser.newContext({ viewport: null });
  // a touch screen on the PC that records would get the tablet layout
  await context.addInitScript(() => Object.defineProperty(Navigator.prototype, 'maxTouchPoints', { get: () => 0 }));
  const p = await context.newPage();
  p.setDefaultTimeout(4000);
  p.on('pageerror', (e) => console.log('page error:', e.message));
  await p.goto(`${URL}/auth?key=${key}`);
  await p.waitForTimeout(7000);
  await p.addStyleTag({ content: '.toasts,.vibes,.slack-outbox,.so-card,.cora-float{display:none!important}' });
  if (talk) {
    await p.getByText('Billing', { exact: true }).first().click();
    await p.waitForTimeout(800);
    await p.getByText('Page 1').first().click();
    await p.waitForTimeout(1200);
    if (wide) await p.locator('.bd-pn', { hasText: 'Conversation' }).last().locator('.bd-ph button').first().click();
  } else {
    await p.evaluate(() => [...document.querySelectorAll('[data-ping="ses:sim-scene-search"]')].find((x) => x.getClientRects().length)?.click());
  }
  await p.waitForTimeout(2500);
  await p.evaluate((svg) => {
    document.activeElement?.blur();
    const d = document.createElement('div');
    d.id = 'demo-pointer';
    d.innerHTML = svg;
    d.style.cssText = 'position:fixed;left:0;top:0;z-index:2147483647;pointer-events:none;transform:translate(760px,690px);transition:transform .75s cubic-bezier(.4,0,.2,1)';
    document.body.append(d);
  }, POINTER);
  console.log('window', await p.evaluate(() => [innerWidth, innerHeight, devicePixelRatio]));

  const send = (sid, text) => p.evaluate(async ([sid, text]) => {
    const j = await (await fetch('/api/terminals')).json();
    const t = (Array.isArray(j) ? j : j.terminals).find((x) => x.sessionId === sid);
    await fetch(`/api/terminals/${t.terminalId}/input`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text, submit: true, force: true }) });
  }, [sid, text]);
  const goTo = async (x, y) => {
    await p.evaluate(([x, y]) => { document.getElementById('demo-pointer').style.transform = `translate(${x - 3}px,${y - 2}px)`; }, [x, y]);
    await p.waitForTimeout(820);
    await p.mouse.move(x, y);
  };
  const click = async (name, within) => {
    const b = p.locator('button:visible').filter({ hasText: name }).first();
    const box = await b.boundingBox();
    if (!box) throw new Error(`no ${name} button (${within})`);
    const [x, y] = [box.x + box.width * 0.55, box.y + box.height * 0.6];
    await goTo(x, y);
    await p.waitForTimeout(260);
    await p.mouse.click(x, y);
    console.log(`${((Date.now() - t0) / 1000).toFixed(1)}s ${within}`);
  };

  const cdp = await p.context().newCDPSession(p);
  const shots = [];
  cdp.on('Page.screencastFrame', ({ data, metadata, sessionId }) => {
    const f = path.join(frames, `${String(shots.length).padStart(5, '0')}.jpg`);
    fs.writeFileSync(f, Buffer.from(data, 'base64'));
    shots.push([f, metadata.timestamp]);
    cdp.send('Page.screencastFrameAck', { sessionId }).catch(() => {}); // the browser may be closing
  });
  const t0 = Date.now();
  await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 95, everyNthFrame: 1 });
  let crop = '';
  if (talk) {
    await p.evaluate(() => { document.getElementById('demo-pointer').style.display = 'none'; });
    // the conversation alone, down to its last message
    const box = await p.evaluate(() => {
      const el = [...document.querySelectorAll('.bd-pn')].filter((x) => /^\s*Conversation/.test(x.textContent) && x.getClientRects().length).sort((a, b) => b.clientWidth - a.clientWidth)[0];
      const { x, y, width, height } = el.getBoundingClientRect();
      return { x, y, width, height };
    });
    console.log('panel', JSON.stringify(box));
    const even = (n) => Math.round(n) * 2;
    crop = `crop=${even(box.width)}:${even(wide ? 430 : 668)}:${even(box.x)}:${even(box.y)},`;
    await p.waitForTimeout(700);
    for (const ms of [2300, 3300, 1900, 2300, 2800, 4200]) {
      await send('sim-scene-invoice', '/next');
      await p.waitForTimeout(ms);
    }
  } else {
    await p.waitForTimeout(1200);
    await send('sim-scene-search', '/measure');
    await p.waitForTimeout(1100);
    await send('sim-scene-login', '/allow');
    await p.waitForTimeout(1500);
    await click(/^\s*Allow/, 'allowed the push');
    await send('sim-scene-search', '/measure');
    await p.waitForTimeout(900);
    await click(/^\s*Yes/, 'answered the export');
    await p.waitForTimeout(700);
    await send('sim-scene-search', '/measure');
    await p.waitForTimeout(700);
    await send('sim-scene-node', '/done');
    await p.waitForTimeout(1500);
    await click(/^\s*Yes/, 'answered the upgrade');
    await p.waitForTimeout(500);
    await goTo(760, 690);
    await p.waitForTimeout(1700);
  }
  const end = Date.now() / 1000;
  await cdp.send('Page.stopScreencast');
  await browser.close();

  const list = shots.map(([f, at], i) => `file '${f.replace(/\\/g, '/')}'\nduration ${Math.max(0.001, (shots[i + 1]?.[1] ?? end) - at).toFixed(4)}`).join('\n');
  fs.writeFileSync(path.join(work, 'frames.txt'), `${list}\nfile '${shots.at(-1)[0].replace(/\\/g, '/')}'\n`);
  console.log(`${shots.length} frames, ${(end - shots[0][1]).toFixed(1)}s`);
  const img = path.join(__dirname, 'img');
  const ff = (...a) => execFileSync(process.env.FFMPEG || 'ffmpeg', ['-y', '-loglevel', 'error', ...a], { stdio: 'inherit' });
  ff('-f', 'concat', '-safe', '0', '-i', path.join(work, 'frames.txt'), '-vf', `fps=30,${crop}scale=${wide ? 1440 : talk ? 760 : 2040}:-2:flags=lanczos:in_range=full:in_color_matrix=bt601:out_range=tv:out_color_matrix=bt709,format=yuv420p`, '-color_range', 'tv', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-c:v', 'libx264', '-preset', 'slow', '-crf', talk ? '25' : '23', '-movflags', '+faststart', '-an', path.join(img, `${clip}.mp4`));
  // the talk's still is its end, where it can be read
  ff(...(talk ? ['-sseof', '-0.5'] : []), '-i', path.join(img, `${clip}.mp4`), '-frames:v', '1', '-quality', '86', path.join(img, `${clip}.webp`));
  console.log(`${clip}.mp4 ${(fs.statSync(path.join(img, `${clip}.mp4`)).size / 1e6).toFixed(2)} MB`);
})().catch((e) => { console.error(e.message); process.exit(1); });

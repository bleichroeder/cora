// Sweep the surfaces a view-only key can reach, at one size: per surface, text that is clipped and the smallest type. AUDIT=1 lists, in place of that, the controls that sit side by side at different heights.
const { chromium } = require('playwright-core'); const fs = require('fs'), path = require('path'), os = require('os');
const CLIP = `(()=>{const o=[];for(const e of document.querySelectorAll('body *')){if(!e.childElementCount&&e.textContent.trim()&&e.offsetParent){const cs=getComputedStyle(e);const x=e.scrollWidth>e.clientWidth+1&&cs.textOverflow!=='ellipsis'&&cs.overflowX!=='visible'&&cs.overflowX!=='auto'&&cs.overflowX!=='scroll';const y=e.scrollHeight>e.clientHeight+2&&cs.overflowY==='hidden';if(x||y)o.push((typeof e.className==='string'&&e.className||e.tagName)+': '+e.textContent.trim().slice(0,24))}}return o})()`;
(async () => {
  const [out, W, H] = [process.argv[2], +(process.env.W || 1600), +(process.env.H || 1000)];
  const view = fs.readFileSync(path.join(os.homedir(), '.cora', 'view-token'), 'utf8').trim();
  const b = await chromium.launch({ executablePath: path.join(process.env.LOCALAPPDATA, 'ms-playwright', 'chromium-1260', 'chrome-win64', 'chrome.exe') });
  const touch = process.env.TOUCH === '1';
  const ctx = await b.newContext({ viewport: { width: W, height: H }, hasTouch: touch, isMobile: touch });
  const page = await ctx.newPage(); const errs = [];
  await page.addInitScript(([vals, t]) => { try { if (!localStorage.getItem('cora.swept')) { for (const k in vals) localStorage.setItem(k, vals[k]); localStorage.setItem('cora.swept', '1'); if (!t) localStorage.setItem('cora.tablet', 'off'); } } catch {} }, [JSON.parse(fs.readFileSync('synced.json', 'utf8')).values, touch]);
  page.on('pageerror', (e) => errs.push(e.message));
  await page.goto(`${process.env.BASE || 'http://127.0.0.1:4317'}/auth?view=${view}`); await page.waitForTimeout(5000);
  const res = {}; let n = 0;
  const AUD = {}; const mark = async (name) => { await page.waitForTimeout(900); res[name] = await page.evaluate(CLIP); if (process.env.AUDIT) { for (const l of await page.evaluate("(() => { const ctl = [...document.querySelectorAll('button, [role=button], [role=tab], select, input:not([type=checkbox]):not([type=radio]), a.btn')].filter((e) => e.offsetParent && e.getBoundingClientRect().height >= 14 && e.getBoundingClientRect().height <= 44); const rows = new Map(); for (const e of ctl) { const p = e.parentElement; const d = getComputedStyle(p).display; if (!/flex|grid/.test(d)) continue; (rows.get(p) || rows.set(p, []).get(p)).push(e); } const out = []; for (const [p, es] of rows) { const r0 = es[0].getBoundingClientRect(); const same = es.filter((e) => Math.abs(e.getBoundingClientRect().top + e.getBoundingClientRect().height / 2 - (r0.top + r0.height / 2)) < 6); if (same.length < 2) continue; const hs = [...new Set(same.map((e) => Math.round(e.getBoundingClientRect().height)))]; if (hs.length > 1) out.push((p.className || p.tagName).toString().slice(0, 40) + ': ' + same.map((e) => (e.className || e.tagName).toString().split(' ').slice(0, 2).join('.').slice(0, 22) + ' ' + Math.round(e.getBoundingClientRect().height)).slice(0, 8).join(', ')); } return out; })()")) (AUD[l] ||= []).push(name); } if (out) await page.screenshot({ path: `${out}-${String(++n).padStart(2, '0')}-${name.replace(/\W+/g, '_')}.png` }); };
  const tryClick = async (sel, name) => { try { await page.click(sel, { timeout: 2500 }); await mark(name); return true; } catch { res[name] = 'unreached'; return false; } };
  await mark('session');
  if (!touch) {
    for (const t of ['Explains', 'Changes', 'Journal']) await tryClick(`.rtab:has-text("${t}")`, 'tab ' + t);
    await page.keyboard.press('Control+k'); await mark('palette'); await page.keyboard.press('Escape');
    await tryClick('text=Cora\'s board', 'board');
    await tryClick('text=Inbox', 'inbox'); await page.keyboard.press('Escape');
    if (await tryClick('.rf-ib[title^=Settings]', 'settings')) {
      const items = await page.$$eval('.modal.settings nav button, .modal.settings .set-nav button', (bs) => bs.map((x) => x.textContent.trim()));
      for (const it of items) { const name = it.replace(/[•●].*$/, '').trim(); try { await page.click(`.modal.settings nav button:has-text("${name}")`, { timeout: 2000 }); await mark('settings ' + name); } catch { res['settings ' + name] = 'unreached'; } }
      await page.keyboard.press('Escape');
    }
    await tryClick('text=New session', 'new session'); await page.keyboard.press('Escape');
  }
  const min = await page.evaluate(`Math.min(...[...document.querySelectorAll('body *')].filter(e=>e.offsetParent&&!e.childElementCount&&e.textContent.trim()).map(e=>parseFloat(getComputedStyle(e).fontSize)))`);
  if (process.env.AUDIT) { for (const [k, v] of Object.entries(AUD)) console.log(v.length + 'x ' + v[0] + ' | ' + k); return void await b.close?.(); }
  console.log(JSON.stringify({ surfaces: Object.keys(res).length, unreached: Object.keys(res).filter((k) => res[k] === 'unreached'), clipped: Object.fromEntries(Object.entries(res).filter(([, v]) => Array.isArray(v) && v.length)), min, errs }, null, 1));
  await b.close();
})();

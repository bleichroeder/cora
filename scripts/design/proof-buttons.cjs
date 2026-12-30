// The same markup under two stylesheets: for each scope x variant x state, the computed properties that differ.
const { chromium } = require('playwright-core'); const fs = require('fs'), path = require('path');
const SCOPES = { base: '', dlg: 'dlg', needs: 'needs-you', console: 'cc-card>cc-card-a', ask: 'cc-ask', goal: 'cc-goal', plcard: 'pl-card', outbox: 'slack-outbox', ptt: 'ptt', empty: 'empty-state', jump: 'focus-h>jump', picks: 'needs-you>ny-picks', toast: 'toast-acts', term: 'term-confirm', notes: 'nt-confirm', fp: 'fp-f', plog: 'pl-log-h', undo: 'live-board>lb-undo', hs: 'hs-a', trust: 'cmp-trust' };
const VARIANTS = ['', 'ghost', 'allow', 'deny', 'danger', 'on', 'ghost no', 'go', 'sm', 'sm ghost', 'ghost bad', 'plain'];
const PROPS = ['display', 'height', 'width', 'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft', 'borderTopWidth', 'borderTopColor', 'borderRadius', 'backgroundColor', 'boxShadow', 'color', 'fontFamily', 'fontSize', 'fontWeight', 'lineHeight', 'whiteSpace', 'opacity', 'gap'];
(async () => {
  const b = await chromium.launch({ executablePath: path.join(process.env.LOCALAPPDATA, 'ms-playwright', 'chromium-1260', 'chrome-win64', 'chrome.exe') });
  const run = async (css) => {
    const page = await b.newPage({ viewport: { width: 1200, height: 800 } });
    let html = '';
    for (const [name, sc] of Object.entries(SCOPES)) for (const v of VARIANTS) for (const dis of [false, true]) {
      const id = `${name}|${v}|${dis ? 'disabled' : ''}`; const parts = sc ? sc.split('>') : [];
      html += parts.map((c) => `<div class="${c}">`).join('') + `<button data-id="${id}" class="btn ${v}" ${dis ? 'disabled' : ''}>Allow once</button>` + parts.map(() => '</div>').join('');
    }
    await page.setContent(`<style>${fs.readFileSync(css, 'utf8').replace(/<\/style/g, '')}</style><style>*{transition:none!important}</style><body>${html}</body>`);
    const read = () => page.evaluate((P) => Object.fromEntries([...document.querySelectorAll('[data-id]')].map((e) => { const cs = getComputedStyle(e); return [e.dataset.id, Object.fromEntries(P.map((p) => [p, cs[p]]))]; })), PROPS);
    const rest = await read(); const hov = {};
    for (const el of await page.$$('[data-id]:not([disabled])')) { const id = await el.getAttribute('data-id'); await el.scrollIntoViewIfNeeded(); try { await el.hover({ force: true, timeout: 2000 }); } catch { continue; } hov[id] = await el.evaluate((e, P) => { const cs = getComputedStyle(e); return Object.fromEntries(P.map((p) => [p, cs[p]])); }, PROPS); }
    await page.close(); return { rest, hov };
  };
  const A = await run('proof/before.css'), B = await run('proof/after.css'); const out = {};
  for (const st of ['rest', 'hov']) for (const id of Object.keys(A[st])) { const d = PROPS.filter((p) => A[st][id][p] !== B[st][id][p]).map((p) => `${p}: ${A[st][id][p]} -> ${B[st][id][p]}`); if (d.length) (out[id.split('|')[0]] ||= []).push(`[${st}] .btn.${id.split('|').slice(1).join(' ').trim() || '(plain)'}  ${d.join('; ')}`); }
  fs.writeFileSync('proof/diff.json', JSON.stringify(out, null, 1));
  for (const [k, v] of Object.entries(out)) console.log(k, v.length);
  console.log('scopes with no difference:', Object.keys(SCOPES).filter((k) => !out[k]).join(', '));
  await b.close();
})();

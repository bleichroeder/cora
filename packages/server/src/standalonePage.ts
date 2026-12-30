import { DEFAULT_CORA_COLOR, DEFAULT_SCHEME, SCHEMES, isCoraColor, isScheme } from '@cora/shared';

/**
 * The pages Cora serves whole, outside the app: joining a share, a share that ended, pairing when the client isn't
 * built, where a sign-in elsewhere lands, a key that isn't right. They cannot load the app's stylesheet (some are seen
 * by people with no sign-in at all), so one shell here carries the design language's tokens: the scheme's surfaces, the
 * ink steps, the radii and type sizes, and your Cora colour as the one accent. The font is the app's (Inter), when the
 * server found the client's copy of it (`fontIn`); else the system's.
 */

export type Look = { color: string; scheme: string; /** the address of the app's font file, when the client has one */ font?: string };

/** The address of the client build's Inter file (its name carries a hash), from the names in its assets folder. */
export function fontIn(assets: string[]): string | undefined {
  const f = assets.find((n) => /^inter-latin-wght-normal-[\w-]+\.woff2$/.test(n));
  return f ? `/assets/${f}` : undefined;
}

/** The look you chose, from what your screens sync to the server (`ab:ui`): your Cora colour and scheme. */
export function lookOf(ui: string | undefined): Look {
  let j: { coraColor?: unknown; scheme?: unknown } = {};
  try {
    const x: unknown = ui ? JSON.parse(ui) : null;
    if (x && typeof x === 'object') j = x;
  } catch {
    /* not what a screen wrote: the defaults */
  }
  return { color: isCoraColor(j.coraColor) ? j.coraColor.toLowerCase() : DEFAULT_CORA_COLOR, scheme: isScheme(j.scheme) ? j.scheme : DEFAULT_SCHEME };
}

export const escHtml = (s: string) => s.replace(/[<>&"']/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&#39;' })[c]!);

const css = (l: Look) => {
  const [bg, , raise, raise2] = (SCHEMES.find((s) => s.id === l.scheme) ?? SCHEMES[0]).surfaces;
  const face = l.font ? `@font-face{font-family:'Inter Variable';font-style:normal;font-display:swap;font-weight:100 900;src:url(${l.font}) format('woff2-variations')}\n` : '';
  return `${face}:root{color-scheme:dark;--bg:${bg};--raise:${raise};--raise2:${raise2};--ink:#e6ebf2;--ink2:#a4afbf;--ink3:#8b96a8;--hair:rgba(148,163,184,.09);--hair2:rgba(148,163,184,.14);--cora:${l.color};--bad:#f85149;--accent-bg:color-mix(in srgb,var(--cora) 14%,var(--raise));--accent-line:color-mix(in srgb,var(--cora) 55%,transparent);--r-3:8px;--r-4:10px;--ui:${l.font ? "'Inter Variable'," : ''}system-ui,-apple-system,'Segoe UI',sans-serif;--code:ui-monospace,'Cascadia Code',Menlo,Consolas,monospace}
*{box-sizing:border-box}
html{-webkit-text-size-adjust:100%}
body{margin:0;min-height:100vh;min-height:100dvh;display:grid;place-items:center;padding:max(16px,env(safe-area-inset-top)) max(16px,env(safe-area-inset-right)) max(16px,env(safe-area-inset-bottom)) max(16px,env(safe-area-inset-left));background:var(--bg);color:var(--ink2);font:400 14px/1.5 var(--ui)}
.box{width:min(380px,100%);padding:28px;border-radius:var(--r-4);background:var(--raise);box-shadow:inset 0 0 0 1px var(--hair2);text-align:center}
.box.bare{background:none;box-shadow:none}
.orb{width:44px;height:44px;margin:0 auto 14px;border-radius:50%;background:radial-gradient(circle at 38% 32%,color-mix(in srgb,var(--cora) 30%,#fff),var(--cora) 48%,color-mix(in srgb,var(--cora) 45%,#000))}
.orb.off{opacity:.5}
h1{margin:0 0 6px;color:var(--ink);font:600 17px var(--ui)}
p{margin:0 0 18px;color:var(--ink3);font-size:13px;overflow-wrap:anywhere}
p:last-child{margin-bottom:0}
.live{display:inline-flex;align-items:center;gap:6px;margin-bottom:12px;padding:2px 9px;border-radius:var(--r-3);background:color-mix(in srgb,var(--bad) 12%,transparent);color:var(--ink);font:600 12px var(--ui)}
.live i{width:6px;height:6px;border-radius:50%;background:var(--bad)}
input{width:100%;height:44px;padding:0 14px;border:0;border-radius:var(--r-3);background:var(--bg);box-shadow:inset 0 0 0 1px var(--hair2);color:var(--ink);font:500 16px var(--ui);outline:none}
input.code{height:48px;padding:0;font:600 24px var(--code);letter-spacing:.4em;text-align:center}
input:focus-visible{box-shadow:inset 0 0 0 1px var(--accent-line)}
input.bad{box-shadow:inset 0 0 0 1px var(--bad)}
button{margin-top:12px;width:100%;height:44px;border:0;border-radius:var(--r-3);background:var(--accent-bg);box-shadow:inset 0 0 0 1px var(--accent-line);color:var(--ink);font:600 14px var(--ui);cursor:pointer}
button:focus-visible{outline:2px solid var(--accent-line);outline-offset:2px}
button:disabled{opacity:.5;cursor:default}
.err{min-height:20px;margin-top:10px;color:var(--bad);font-size:13px}`;
};

/** `body` and `script` are this file's own markup: every value from outside is escaped before it reaches them. */
function shell(o: { title: string; look: Look; body: string; script?: string }): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta name="theme-color" content="${(SCHEMES.find((s) => s.id === o.look.scheme) ?? SCHEMES[0]).surfaces[0]}"><title>${escHtml(o.title)}</title><style>${css(o.look)}</style></head><body>${o.body}${o.script ? `\n<script>\n${o.script}\n</script>` : ''}</body></html>`;
}

/** Something to tell, and nothing to do: a share that ended, a sign-in that finished, a key that isn't right. */
export function messagePage(look: Look, title: string, text: string, o: { off?: boolean } = {}): string {
  return shell({ title, look, body: `<div class="box bare"><div class="orb${o.off ? ' off' : ''}"></div><h1>${escHtml(title)}</h1><p>${escHtml(text)}</p></div>` });
}

/** Joining a public share: your name (for showing only), then Cora. */
export function joinPage(look: Look, host: string): string {
  const h = escHtml(host);
  return shell({
    title: `Join ${host}'s Cora`,
    look,
    body: `<form class="box" id="f"><div class="orb"></div><div class="live"><i></i>Live</div><h1>Join ${h}'s Cora</h1><p>Watch ${h}'s sessions live. Your name shows to ${h}.</p><input id="n" maxlength="40" placeholder="Your name" aria-label="Your name" autocomplete="name" autofocus><button id="b">Join</button><div class="err" id="e" role="alert"></div></form>`,
    script: `const n = document.getElementById('n');
try { n.value = localStorage.getItem('cora-live-name') || ''; } catch {}
document.getElementById('f').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const name = n.value.trim();
  if (!name) { n.classList.add('bad'); n.focus(); return; }
  try { localStorage.setItem('cora-live-name', name); } catch {}
  document.getElementById('b').disabled = true;
  const token = location.pathname.split('/').pop();
  const r = await fetch('/api/live/join', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ token, name }) }).catch(() => null);
  const j = r ? await r.json().catch(() => ({})) : { error: "Couldn't reach it." };
  if (r && r.ok) return location.replace('/');
  document.getElementById('b').disabled = false;
  document.getElementById('e').textContent = j.error || 'That did not work.';
});
n.addEventListener('input', () => n.classList.remove('bad'));`,
  });
}

/** The page a new device pairs on when the client's own isn't built (it answers anyone; only the code your PC shows pairs). */
export function pairPage(look: Look): string {
  return shell({
    title: 'Pair with Cora',
    look,
    body: `<form class="box" id="f"><div class="orb"></div><h1>Pair with Cora</h1><p>On your PC: Settings \u203a Devices \u203a Pair a device. Type the code it shows.</p><input id="c" class="code" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="000000" aria-label="Pairing code" autofocus><button>Pair</button><div class="err" id="e" role="alert"></div></form>`,
    script: `const send = async (body) => {
  const r = await fetch('/api/pair', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).catch(() => null);
  const j = r ? await r.json().catch(() => ({})) : { why: "Cora didn't answer." };
  if (r && r.ok) return location.replace('/');
  document.getElementById('e').textContent = j.why || 'That did not work.';
};
const s = new URLSearchParams(location.search).get('c');
if (s) { history.replaceState(null, '', '/pair'); send({ secret: s }); }
document.getElementById('f').addEventListener('submit', (e) => { e.preventDefault(); send({ code: document.getElementById('c').value }); });`,
  });
}

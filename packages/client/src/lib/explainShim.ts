import { MORPH_JS, safeColour, type MorphSnap } from './morph';

/**
 * What Cora puts into every HTML explain, before the page's own scripts
 *:
 * - the theme as CSS variables (the page uses var(--cora) and the rest, so it follows the user's colours);
 * - `cora.change(fn)`: a page that changes itself runs the change in fn, and it shows as a change in place
 * - for a live explain, `cora.onData(fn)`: fn gets the latest data at once and on every change, which the viewer posts
 *   in (only messages from the viewer are taken);
 * - asking about something on the page: a selection's "Ask about this", Alt+click or Pick on a part of it;
 * - the room its content takes, so a small page is shown small (`data-cora-fill` on <html>: always the whole space);
 * - where the page was scrolled to, kept across a reload (a new version), reported back as it changes.
 */

/** The theme names a page uses, from the dashboard's own variables. */
export const THEME: Array<[string, string]> = [
  ['--bg', '--nav'],
  ['--panel', '--raise'],
  ['--panel2', '--raise2'],
  ['--ink', '--ink'],
  ['--ink2', '--ink2'],
  ['--ink3', '--ink3'],
  ['--hair', '--hair2'],
  ['--cora', '--cora'],
  ['--ok', '--work'],
  ['--warn', '--think'],
  ['--bad', '--need'],
  ['--scroll', '--scroll-thumb'],
];

/** The theme's values right now (from the dashboard's styles; a test passes them in). */
export function themeVars(read: (name: string) => string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [page, ours] of THEME) {
    const v = read(ours).trim();
    if (v) out[page] = v;
  }
  return out;
}

/** JSON safe inside a <script>: no way out of it. */
/** a character as its JSON escape (backslash, u, four hex digits) */
const esc = (c: string) => `${String.fromCharCode(92)}u${c.charCodeAt(0).toString(16).padStart(4, '0')}`;
const LS = new RegExp(String.fromCharCode(0x2028), 'g');
const PS = new RegExp(String.fromCharCode(0x2029), 'g');
const inScript = (v: unknown) => JSON.stringify(v ?? null).replace(/</g, esc).replace(LS, esc).replace(PS, esc);

export function explainShim(o: { vars: Record<string, string>; live?: boolean; data?: unknown; scroll?: number; /** the session's colour: its mark on the page when it changes it */ colour?: string; /** the page as it was before this version: what changed arrives as a change */ prev?: MorphSnap | null; /** on the session's Flux: you can ask about what is on the page, and step its versions with [ and ] */ ask?: boolean }): string {
  const vars = Object.entries(o.vars)
    .filter(([k, v]) => /^--[\w-]+$/.test(k) && !/[;{}<>]/.test(v))
    .map(([k, v]) => `${k}:${v}`)
    .join(';');
  // the app's scrollbar (a page that styles its own keeps it: this is the least specific rule there is)
  const style = `<style>:root{${vars}}</style><style>:root{color-scheme:dark}*{scrollbar-width:thin;scrollbar-color:var(--scroll,#1d2430) transparent}</style>`;
  const script = `<script>(function(){
var fns=[],has=${o.live && o.data !== undefined ? 'true' : 'false'},last=${o.live ? inScript(o.data) : 'null'};
${MORPH_JS}
var M=window.__coraMorph,col=${inScript(safeColour(o.colour))},prev=${inScript(o.prev ?? null)},shown=false,st,at=0;
// what is on the page, told to Cora once it settles: the next version is compared with it
// the room its content takes, told to Cora: a page that needs less than its Flux is shown at that size
// (data-cora-fill on <html> or <body>: it always takes the whole space)
var zt;function size(ev){var rs=!!(ev&&ev.type==='resize');clearTimeout(zt);zt=setTimeout(function(){try{if(!document.body)return;var d=document.documentElement,fill=d.hasAttribute('data-cora-fill')||document.body.hasAttribute('data-cora-fill');var e=fill?{w:0,h:0}:M.extent(document.body);if(!fill&&e.h){var bs=getComputedStyle(document.body),bh=Math.ceil(document.body.getBoundingClientRect().height+parseFloat(bs.marginTop)+parseFloat(bs.marginBottom));if(bh<window.innerHeight-1&&bh>e.h)e.h=bh}window.parent.postMessage({cora:'size',fill:fill,w:e.w,h:e.h,resized:rs,sw:d.scrollWidth,sh:d.scrollHeight,vw:window.innerWidth,vh:window.innerHeight},'*')}catch(x){}},80)}
window.addEventListener('load',size);window.addEventListener('resize',size);
// (shown as a card as tall as what is on it: no scrollbar, which would narrow it, wrap its text and make it taller)
window.addEventListener('message',function(ev){if(ev.source!==window.parent||!ev.data||ev.data.cora!=='card')return;document.documentElement.style.overflow=ev.data.on?'hidden':'';size()});
// (pressed: among several pages on a Flux, this is the one you are on)
window.addEventListener('pointerdown',function(){try{window.parent.postMessage({cora:'focus'},'*')}catch(x){}},true);
function tell(){size();clearTimeout(st);st=setTimeout(function(){try{if(document.body)window.parent.postMessage({cora:'snap',snap:M.snap(document.body)},'*')}catch(e){}},900)}
// a page that ticks (data again within a few seconds) changes quietly: the mark is for when the session does something
// (Cora is told when something showed: the session's light goes over its Flux)
function morph(from,loud){var now=Date.now(),quiet=!loud&&now-at<5000,n=0;at=now;try{if(from&&document.body)n=M.play(document.body,from,{colour:col,quiet:quiet})}catch(e){console.error(e)}if(n&&!quiet)window.parent.postMessage({cora:'changed',n:n},'*');tell()}
window.cora={onData:function(f){if(typeof f!=='function')return;fns.push(f);if(has)try{f(last)}catch(e){console.error(e)}},
// a page that changes itself (a button, a filter): what f changes on it moves as a change the session made does
change:function(f){var from=null;try{if(document.body)from=M.snap(document.body)}catch(x){}try{if(typeof f==='function')f()}catch(e){console.error(e)}if(from)requestAnimationFrame(function(){morph(from,true)})}};
// you ask the session about something on its page (a selection, or a part you pick): Cora puts it in your message
var A=null;function asks(){if(A||!document.body)return;try{A=M.ask(document.body,{colour:col,send:function(q){window.parent.postMessage({cora:'ask',q:q},'*')},done:function(){window.parent.postMessage({cora:'picked'},'*')}})}catch(e){}}
if(${o.ask ? 'true' : 'false'}){if(document.body)asks();else document.addEventListener('DOMContentLoaded',asks)}
window.addEventListener('message',function(e){if(e.source!==window.parent||!e.data||e.data.cora!=='pick')return;if(A)A.pick(e.data.on===true)});
// [ and ] step through its versions: Cora's keys, pressed while the page has the keyboard
window.addEventListener('keydown',function(e){var t=e.target;if(e.ctrlKey||e.metaKey||e.altKey||(t&&(t.tagName==='INPUT'||t.tagName==='TEXTAREA'||t.tagName==='SELECT'||t.isContentEditable)))return;if(${o.ask ? 'true' : 'false'}&&(e.key==='['||e.key===']'))window.parent.postMessage({cora:'step',d:e.key==='['?-1:1},'*')});
// the session points at something on its page
window.addEventListener('message',function(e){if(e.source!==window.parent||!e.data||e.data.cora!=='point'||typeof e.data.find!=='string')return;var ok=false;try{ok=M.point(document.body,e.data.find,{colour:col,note:typeof e.data.note==='string'?e.data.note:''})}catch(x){}window.parent.postMessage({cora:'pointed',ok:ok},'*')});
window.addEventListener('message',function(e){if(e.source!==window.parent||!e.data||e.data.cora!=='data')return;has=true;last=e.data.data;
var from=null;try{if(shown&&document.body)from=M.snap(document.body)}catch(x){}
for(var i=0;i<fns.length;i++)try{fns[i](last)}catch(err){console.error(err)}
if(from)requestAnimationFrame(function(){morph(from)});else tell()});
// a new version of the page: what differs from the one before it arrives as a change
window.addEventListener('load',function(){setTimeout(function(){shown=true;morph(prev);prev=null},60)});
var y=${Math.max(0, Math.round(o.scroll ?? 0))};if(y)window.addEventListener('load',function(){window.scrollTo(0,y)});
var t;window.addEventListener('scroll',function(){clearTimeout(t);t=setTimeout(function(){window.parent.postMessage({cora:'scroll',y:Math.round(window.scrollY)},'*')},150)},{passive:true});
})();</script>`;
  return style + script;
}

import { useSetup } from './state/setup';
import { applyNavWidth, savedNavWidth } from './lib/navWidth';
import { desktop } from './lib/desktop';
import { useVoice } from './lib/voice';
import { useWake } from './lib/wake/controller';
import { applyJira, useJiraWatch } from './state/jiraWatch';
// first: a screen's own settings that follow you across devices go up as they're written (lib/synced)
import { beMirror, pullSynced, restartWithSynced, syncedSettled } from './lib/synced';
import { screenSays } from './lib/diag';
import { createRoot } from 'react-dom/client';
// the base styles first, so each part's own stylesheet (imported with it) wins ties
import '@fontsource-variable/inter';
import '@fontsource-variable/jetbrains-mono';
import './design.css';
import './styles.css';
import './touch.css';
import { App } from './App';
import { useBrain } from './state/store';
import { useOrch } from './state/orchestrator';
import { useSlack } from './state/slack';
import { Boundary } from './components/Boundary';
import { Capture } from './components/Capture';
import { SlackBanner } from './components/SlackBanner';
import { VideoSlides } from './components/VideoSlides';
import { SeatCover, useSeat } from './components/SeatCover';
import { loadLive, useLive } from './state/live';

if (import.meta.env.DEV) Object.assign(window as any, { __brain: useBrain, __orch: useOrch, __slack: useSlack, __jira: { useJiraWatch, applyJira }, __voice: useVoice, __wake: useWake, __setup: useSetup });

// away from the desktop app (an iPad's browser): iPadOS scrolls even a pinned page to show a focused text box, leaving
// a black band; put it straight back, and size the page to what's actually visible (toolbars, keyboard)
if (!desktop && typeof window !== 'undefined') {
  const pin = () => (window.scrollX || window.scrollY) && window.scrollTo(0, 0);
  window.addEventListener('scroll', pin, { passive: true });
  const vv = window.visualViewport;
  if (vv) {
    // the tallest the page has been at each width (a phone's screens, each way up): what it goes back to when the
    // browser's own number is no good
    let full: Record<string, number> = {};
    try {
      full = JSON.parse(localStorage.getItem('cora.vvh') ?? '{}') ?? {};
    } catch {
      full = {};
    }
    const fit = () => {
      const w = String(Math.round(window.innerWidth));
      let h = Math.round(vv.height);
      if (h >= 120) {
        if (h > (full[w] ?? 0)) {
          full[w] = h;
          try {
            localStorage.setItem('cora.vvh', JSON.stringify(full));
          } catch {
            /* ignore */
          }
        }
      } else {
        // a folding phone changing screens can report no height (or a nonsense one), and go on doing so: the page
        // takes the full height it last had at this width, never none (a black screen) and never the height it had
        // with the keyboard up (a strip at the top). The keyboard, if it was up, is put away: it belonged to the
        // screen that was
        if (!full[w]) return;
        h = full[w];
        const el = document.activeElement as HTMLElement | null;
        if (el && /^(INPUT|TEXTAREA)$/.test(el.tagName)) el.blur();
      }
      document.documentElement.classList.add('vv');
      document.documentElement.style.setProperty('--vvh', `${h}px`);
      pin();
    };
    // asked again once the screen has settled: the change itself may come before the new size does
    const settle = () => (fit(), setTimeout(fit, 300), setTimeout(fit, 1200));
    vv.addEventListener('resize', fit);
    vv.addEventListener('scroll', fit);
    window.addEventListener('resize', settle);
    window.addEventListener('orientationchange', settle);
    document.addEventListener('visibilitychange', () => !document.hidden && settle());
    // the keyboard coming or going: an installed web app doesn't always say its window changed
    document.addEventListener('focusin', settle);
    document.addEventListener('focusout', settle);
    fit();
  }
  watchScreen();
}

/**
 * What happens to this screen, told to the server's log (sizes and states, nothing of what is on it): its size
 * changing, its drawing lost, and a moment later whether it still draws and what is in its middle.
 */
function watchScreen(): void {
  const tell = screenSays;
  const now = () => {
    const vv = window.visualViewport;
    const mid = document.elementFromPoint(window.innerWidth / 2, window.innerHeight / 2);
    const app = document.querySelector('.app')?.getBoundingClientRect();
    return {
      w: window.innerWidth,
      h: window.innerHeight,
      vv: vv ? `${Math.round(vv.width)}x${Math.round(vv.height)}@${vv.scale}` : '',
      vvh: document.documentElement.style.getPropertyValue('--vvh'),
      body: `${document.body.clientWidth}x${document.body.clientHeight}`,
      app: app ? `${Math.round(app.width)}x${Math.round(app.height)}` : 'none',
      mid: mid ? `${mid.tagName.toLowerCase()}.${String((mid as HTMLElement).className ?? '').split(' ')[0]}` : 'none',
      vis: document.visibilityState,
      dpr: window.devicePixelRatio,
      canvases: document.querySelectorAll('canvas').length,
      on: (/iPhone|iPad|Android/i.exec(navigator.userAgent)?.[0] ?? 'other') + (document.documentElement.classList.contains('flow') ? ' flow' : ' pinned') + (matchMedia('(display-mode: standalone)').matches ? ' app' : ' tab'),
    };
  };
  let t: ReturnType<typeof setTimeout> | undefined;
  const changed = (ev: string) => {
    tell(ev, now());
    clearTimeout(t);
    // once it has settled: where it ended up, and whether the page still draws (a frame comes, or it doesn't)
    t = setTimeout(() => {
      // frames in a second (a page that draws slowly feels dead to a tap), and what is at the nav's place
      let frames = 0;
      let on = true;
      const tick = () => on && (frames++, requestAnimationFrame(tick));
      requestAnimationFrame(tick);
      setTimeout(() => ((on = false), tell('settled', { ...now(), frames, left: at(30, window.innerHeight / 2) })), 1000);
    }, 1500);
  };
  const at = (x: number, y: number) => {
    const e = document.elementFromPoint(x, y) as HTMLElement | null;
    return e ? `${e.tagName.toLowerCase()}.${String(e.className ?? '').split(' ')[0]}` : 'none';
  };
  window.addEventListener('resize', () => changed('resize'));
  window.addEventListener('orientationchange', () => changed('turn'));
  document.addEventListener('visibilitychange', () => changed(document.hidden ? 'hidden' : 'shown'));
  window.addEventListener('pageshow', (e) => changed(e.persisted ? 'restored' : 'pageshow'));
  // drawing lost (the 3D orb, a terminal): the event doesn't bubble, so it is caught on the way down
  document.addEventListener('webglcontextlost', () => tell('gl-lost', now()), true);
  document.addEventListener('webglcontextrestored', () => tell('gl-back', now()), true);
  window.addEventListener('error', (e) => tell('error', { m: String(e.message).slice(0, 200) }));
  window.addEventListener('unhandledrejection', (e) => tell('rejected', { m: String((e as PromiseRejectionEvent).reason).slice(0, 200) }));
}

// the left nav at the width you left it, on this device
applyNavWidth(savedNavWidth());

// quick capture's own window (Ctrl+Alt+N): just the box, no socket
const capture = new URLSearchParams(location.search).has('capture');
// Cora's Slack banner, recorded out of sight by the desktop app (components/SlackBanner): just the picture, no socket
const banner = new URLSearchParams(location.search).has('banner');
// a debrief video's slides, drawn out of sight by the desktop app (components/VideoSlides): no socket either
const slides = new URLSearchParams(location.search).has('slides');

/** Cora in use on another device: only the cover, from the first paint (nothing of Cora drawn behind it, ever). */
function Root() {
  const elsewhere = useSeat((s) => s.elsewhere);
  return elsewhere ? <SeatCover /> : <App />;
}

// where Cora is in use, asked before anything is drawn (signed out, or the server away: Cora's own screens handle it)
async function start(): Promise<void> {
  if (!capture && !banner && !slides) {
    // a guest in a share (or you, live): who this screen is, before anything is drawn
    await loadLive();
    const r = await fetch('/api/seat').catch(() => null);
    const j = r?.ok ? ((await r.json().catch(() => null)) as { here?: boolean; name?: string; pc?: boolean } | null) : null;
    if (j && j.here === false) useSeat.setState({ elsewhere: j.name ?? 'another device' });
    // in use here: your Cora's look (from your PC, or wherever you last changed it), before anything is drawn
    else if (j && useLive.getState().role !== 'guest') {
      if ((await pullSynced(!!j.pc)) && restartWithSynced()) return;
      syncedSettled();
    }
    // a guest in a share: the host's look (read only), so they see Cora as the host does
    if (useLive.getState().role === 'guest') {
      beMirror();
      // the host's look, now (read once more by the parts that already have)
      await pullSynced(false, true);
      useBrain.getState().reloadPrefs();
    }
  }
  createRoot(document.getElementById('root')!).render(<Boundary name="app">{banner ? <SlackBanner /> : slides ? <VideoSlides /> : capture ? <Capture /> : <Root />}</Boundary>);
}
void start();

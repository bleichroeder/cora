/**
 * The app's name, and what it was called before (agent-brain). Old names stay accepted wherever data or running
 * sessions still carry them: hooks already in ~/.claude/settings.json, hosted sessions started before the rename,
 * and explains recorded under the old tool name.
 */
export const APP_NAME = 'Cora';
/** Cora's colour, yours to pick (its eye, its cards, the app's icon): indigo unless you choose another. */
export const CORA_COLORS: ReadonlyArray<readonly [string, string]> = [
  ['#f472b6', 'Pink'],
  ['#fb7185', 'Rose'],
  ['#f87171', 'Coral'],
  ['#fb923c', 'Orange'],
  ['#fbbf24', 'Amber'],
  ['#facc15', 'Gold'],
  ['#a3e635', 'Lime'],
  ['#4ade80', 'Green'],
  ['#34d399', 'Mint'],
  ['#2dd4bf', 'Teal'],
  ['#22d3ee', 'Cyan'],
  ['#38bdf8', 'Sky'],
  ['#60a5fa', 'Blue'],
  ['#818cf8', 'Indigo'],
  ['#a78bfa', 'Violet'],
  ['#c084fc', 'Purple'],
  ['#e879f9', 'Fuchsia'],
  ['#e2e8f0', 'Silver'],
];
/**
 * A scheme: the family of surfaces everything sits on (the design language's page, nav and two raised surfaces).
 * `id` is what design.css keys on (`:root[data-scheme]`); the four colours are its preview in Settings, darkest first.
 * `pairs`: the Cora colour it was drawn with, offered as a one-click pairing.
 */
export const SCHEMES: ReadonlyArray<{ id: string; name: string; note: string; surfaces: readonly [string, string, string, string]; pairs: string }> = [
  { id: 'graphite', name: 'Graphite', note: 'Neutral greys, no tint. The default.', surfaces: ['#09090b', '#0f0f12', '#16161a', '#1d1d22'], pairs: '#818cf8' },
  { id: 'midnight', name: 'Midnight', note: 'Blue-black, the first look.', surfaces: ['#06090f', '#0b0e14', '#11151d', '#161b25'], pairs: '#f472b6' },
  { id: 'black', name: 'Black', note: 'True black, for an OLED screen.', surfaces: ['#000000', '#050506', '#0c0c0f', '#131317'], pairs: '#e2e8f0' },
  { id: 'slate', name: 'Slate', note: 'A step lighter, softer contrast.', surfaces: ['#0f131a', '#141922', '#1a202b', '#212835'], pairs: '#2dd4bf' },
  { id: 'plum', name: 'Plum', note: 'A violet cast.', surfaces: ['#0a0710', '#100c18', '#171122', '#1e172b'], pairs: '#c084fc' },
  { id: 'forest', name: 'Forest', note: 'A green cast.', surfaces: ['#060b09', '#0a110e', '#101915', '#15211b'], pairs: '#34d399' },
  { id: 'ember', name: 'Ember', note: 'A warm cast.', surfaces: ['#0c0806', '#120d0a', '#1a1410', '#221a15'], pairs: '#fb923c' },
];
export const DEFAULT_SCHEME = 'graphite';
export const isScheme = (s: unknown): s is string => typeof s === 'string' && SCHEMES.some((x) => x.id === s);
/** Cora's own colour (its brand: the icon, the installer, the README); each person can pick another in Settings. */
export const DEFAULT_CORA_COLOR = '#818cf8';
export const isCoraColor = (c: unknown): c is string => typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c);
/** Header carrying the hook token (hooks, the MCP endpoint, the desktop app's local calls). */
export const TOKEN_HEADER = 'x-cora-token';
export const LEGACY_TOKEN_HEADER = 'x-agent-brain-token';
/** Cora's own agent proves it's Cora with this (its own key, only in its own MCP config) */
export const AGENT_HEADER = 'x-cora-agent';
/** The MCP server sessions launched here get, and its `present` tool (explains). */
export const MCP_SERVER = 'cora';
export const PRESENT_TOOL = 'mcp__cora__present';
/** A session's live explain (a page and a data file it keeps current). */
export const LIVE_EXPLAIN_TOOL = 'mcp__cora__live_explain';
/** A live dashboard from data alone (the kit's page is Cora's): */
export const DASHBOARD_TOOL = 'mcp__cora__dashboard';
export const LEGACY_PRESENT_TOOL = 'mcp__agent-brain__present';
export const PRESENT_TOOLS = [PRESENT_TOOL, LEGACY_PRESENT_TOOL] as const;
export const isPresentTool = (name?: string | null) => name === PRESENT_TOOL || name === LEGACY_PRESENT_TOOL;
/** Opens a web page for the user in this session's tabs of Cora's browser. */
export const OPEN_TAB_TOOL = 'mcp__cora__open_tab';
/** Asks Cora to show something in the Spotlight of the user's live board. */
export const SPOTLIGHT_TOOL = 'mcp__cora__spotlight';
/** A session points at something on the page it drew for the user. */
export const POINT_TOOL = 'mcp__cora__point';
/** a session adds to its journal (a milestone, its wrap-up) */
export const JOURNAL_TOOL = 'mcp__cora__journal';
export const JOURNAL_SEARCH_TOOL = 'mcp__cora__journal_search';
/** A session telling Cora something (the user asked it to, or it answers Cora). */
export const TELL_CORA_TOOL = 'mcp__cora__tell_cora';
/** What Cora's messages to a session start with, so the session knows they're Cora's (and can answer with tell_cora). */
export const FROM_CORA = '(Cora, for the user:)';
/** a session walks the user through its work (Debrief): the script, checked and kept by Cora */
export const DEBRIEF_TOOL = 'mcp__cora__debrief';
/** Cora Secrets: the names a session may use, and running a command with them (values never shown to it) */
export const SECRETS_TOOLS = ['mcp__cora__secrets', 'mcp__cora__secret_run'] as const;
/** Says a short spoken summary to the user (voice "summaries" reading mode). */
export const SPEAK_TOOL = 'mcp__cora__speak';
/** Which of the user's environments (their VPNs) is reachable right now: read-only, for every session. */
export const ENV_TOOL = 'mcp__cora__environment';
/** a session's meme or GIF for the board's Meme panel */
export const MEME_TOOL = 'mcp__cora__meme';
/** Where Cora's releases are published (its updater reads them; Settings shows the latest). */
export const CORA_RELEASES = { owner: 'bleichroeder', repo: 'cora' };

/** What Cora answers to /api/hello?n=<nonce>: proof it holds Cora's key, without sending it (audit S17). */
export const HELLO_PREFIX = 'cora-hello:';

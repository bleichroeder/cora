import { EVENT_ICON, PRESENT_TOOL } from '@cora/shared';
import type { PendingManager } from './pending';
import type { Pipeline } from './pipeline';

/**
 * A quiet scene for the docs' screenshots (`CORA_SIM_SCENE=docs` with `--sim`): four sessions with everyday work, each
 * played once and then left as it is, so a picture shows one readable moment and comes out the same every time. One is
 * waiting for a reply, one has a page on its Flux, two are working. Everything in it is made up.
 */
export const SCENE = process.env.CORA_SIM_SCENE === 'docs';

type Step = { say: string } | { tool: string; input: Record<string, unknown>; response?: Record<string, unknown>; /** left running */ open?: boolean };
type Part = { id: string; name: string; cwd: string; prompt: string; steps: Step[]; /** its last words, ending its turn */ done?: string };

const PAGE = `<!doctype html><html><head><meta charset="utf-8"><title>Search response time</title><style>
  body { margin: 0; padding: 32px; background: var(--bg); color: var(--ink); font: 15px/1.5 system-ui, sans-serif; }
  h1 { margin: 0 0 4px; font-size: 22px; } p { margin: 0; color: var(--ink2); }
  .big { display: flex; gap: 48px; margin: 28px 0 32px; } .v { font-size: 38px; font-weight: 650; line-height: 1.2; } .v small { font-size: 16px; color: var(--ink3); font-weight: 400; }
  .k { color: var(--ink3); font-size: 13px; } .now { color: var(--ok); }
  .row { display: grid; grid-template-columns: 110px 1fr 70px; gap: 14px; align-items: center; margin: 14px 0; color: var(--ink2); }
  .b { height: 9px; border-radius: 5px; background: var(--hair); margin: 4px 0; } .b.n { background: var(--ok); }
  .t { font-size: 13px; color: var(--ink3); text-align: right; line-height: 17px; } h2 { font-size: 15px; margin: 32px 0 8px; }
</style></head><body>
<h1>Search response time</h1><p>The query scanned every order. It now uses an index on customer and date.</p>
<div class="big"><div><div class="k">Before</div><div class="v">1,840 <small>ms</small></div></div><div><div class="k">After</div><div class="v now">210 <small>ms</small></div></div></div>
<h2>By number of orders</h2>
${([['1,000', 140, 90], ['10,000', 620, 130], ['100,000', 1840, 210]] as Array<[string, number, number]>).map(([k, a, b]) => `<div class="row"><span>${k}</span><span><div class="b" style="width:${(a / 18.4).toFixed(0)}%"></div><div class="b n" style="width:${(b / 18.4).toFixed(0)}%"></div></span><span class="t">${a.toLocaleString('en-US')} ms<br>${b} ms</span></div>`).join('')}
</body></html>`;

/** A file edit, from its diff's lines, with the patch Claude Code sends (what the changes view draws). */
function edit(file: string, lines: string[]): Step {
  const side = (drop: string) => lines.filter((l) => l[0] !== drop).map((l) => l.slice(1));
  const [before, after] = [side('+'), side('-')];
  const input = { file_path: file, old_string: before.join('\n'), new_string: after.join('\n') };
  return { tool: 'Edit', input, response: { filePath: file, oldString: input.old_string, newString: input.new_string, originalFile: `${input.old_string}\n`, structuredPatch: [{ oldStart: 1, oldLines: before.length, newStart: 1, newLines: after.length, lines }] } };
}

const PARTS: Part[] = [
  {
    id: 'sim-scene-export', name: 'Add CSV export', cwd: 'C:\\code\\storefront', prompt: 'Add a CSV export button to the orders page.',
    steps: [edit('C:\\code\\storefront\\src\\orders\\OrdersPage.tsx', ['-<Toolbar />', '+<Toolbar onExport={exportCsv} />'])],
    done: 'The export button is on the orders page and its tests pass. Should I open a merge request?',
  },
  {
    id: 'sim-scene-login', name: 'Fix login redirect', cwd: 'C:\\code\\storefront', prompt: 'After signing in, people land on the home page instead of the page they came from. Fix it.',
    steps: [
      { say: 'The return address is lost when the session is renewed. Fixing that, then running the tests.' },
      edit('C:\\code\\storefront\\src\\auth\\signIn.ts', [
        ' export async function finishSignIn(user: User) {',
        '+  // renewing clears the session, so read this first',
        "+  const from = session.returnTo ?? '/';",
        '   await renewSession(user);',
        "-  redirect('/');",
        '+  redirect(from);',
        ' }',
      ]),
      { tool: 'Bash', input: { command: 'npm test', description: 'Run the tests' }, open: true }],
  },
  {
    id: 'sim-scene-node', name: 'Upgrade to Node 24', cwd: 'C:\\code\\notifications', prompt: 'Upgrade this service to Node 24.',
    steps: [{ say: 'Two packages need newer versions first. Updating them.' }, { tool: 'Bash', input: { command: 'npm install', description: 'Install the updated packages' }, open: true }],
  },
  {
    id: 'sim-scene-search', name: 'Speed up search', cwd: 'C:\\code\\orders-api', prompt: 'Order search is slow for large customers. Find out why and fix it.',
    steps: [
      { tool: 'Read', input: { file_path: 'C:\\code\\orders-api\\src\\search.ts' }, response: { type: 'text', file: { filePath: 'C:\\code\\orders-api\\src\\search.ts', content: '', numLines: 88, startLine: 1, totalLines: 88 } } },
      { say: 'The query reads every order before it filters by customer. An index on customer and date should fix it.' },
      { tool: 'Write', input: { file_path: 'C:\\code\\orders-api\\migrations\\014_order_search_index.sql', content: 'create index order_search on orders (customer_id, created_at);\n' }, response: { type: 'create', filePath: 'C:\\code\\orders-api\\migrations\\014_order_search_index.sql' } },
      { tool: 'Bash', input: { command: 'npm run bench:search', description: 'Measure search again' }, response: { stdout: '100,000 orders: 210 ms\n', stderr: '' } },
      { tool: PRESENT_TOOL, input: { title: 'Search response time', format: 'html', content: PAGE }, response: { content: [{ type: 'text', text: 'Shown to the user as "Search response time".' }] } },
      { say: 'Search now takes about 210 ms for the largest customers, down from 1,840. The comparison is on the Flux. Running the full test suite before I finish.' },
      { tool: 'Bash', input: { command: 'npm test', description: 'Run the full test suite' }, open: true },
    ],
  },
];

const ASK = { command: 'git push origin fix/login-redirect', description: 'Push the branch' };

export function startScene(p: Pipeline, pending: PendingManager | undefined, o: { terminal?: (sessionId: string, cwd: string) => void; onSent?: (cb: (sessionId: string, text: string) => void) => void; name?: (sessionId: string, name: string) => void }): () => void {
  let stopped = false;
  let n = 0;
  const id = (x: string) => `${x}_scene${++n}`;
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const base = (s: Part) => ({ session_id: s.id, cwd: s.cwd, transcript_path: `C:\\Users\\dev\\.claude\\projects\\sim\\${s.id}.jsonl` });
  const hook = (s: Part, event: string, extra: object) => p.ingestHook(event, { ...base(s), hook_event_name: event, ...extra });
  const say = (s: Part, text: string) => p.ingestEvents([{ id: id('say'), sessionId: s.id, agentId: 'main', ts: Date.now(), kind: 'say', icon: EVENT_ICON.say, text, source: 'transcript' }]);
  const play = async (s: Part) => {
    hook(s, 'UserPromptSubmit', { prompt: s.prompt, prompt_id: id('prompt') });
    o.name?.(s.id, s.name);
    o.terminal?.(s.id, s.cwd);
    for (const step of s.steps) {
      await wait(400);
      if (stopped) return;
      if ('say' in step) {
        say(s, step.say);
        continue;
      }
      const call = { tool_name: step.tool, tool_input: step.input, tool_use_id: id('toolu') };
      hook(s, 'PreToolUse', call);
      if (step.open) return;
      await wait(300);
      hook(s, 'PostToolUse', { ...call, tool_response: step.response ?? {}, duration_ms: 300 });
    }
    if (s.done) {
      say(s, s.done);
      hook(s, 'Stop', { last_assistant_message: s.done, stop_hook_active: false });
      p.ingestEvents([{ id: id('turn'), sessionId: s.id, agentId: 'main', ts: Date.now(), kind: 'turn_end', icon: EVENT_ICON.turn_end, durationMs: 84_000, source: 'transcript' }]);
    }
  };
  void (async () => {
    for (const s of PARTS) {
      if (stopped) return;
      void play(s);
      await wait(600);
    }
  })();
  // `/allow`, sent to any of them, raises one permission prompt
  o.onSent?.((sid, text) => {
    const s = PARTS.find((x) => x.id === sid);
    if (!s || text.trim() !== '/allow' || !pending) return;
    const call = { tool_name: 'Bash', tool_input: ASK, tool_use_id: id('toolu') };
    hook(s, 'PreToolUse', call);
    void pending.request('permission', { ...base(s), ...call }).then(() => hook(s, 'PostToolUse', { ...call, tool_response: {}, duration_ms: 40 }));
  });
  return () => {
    stopped = true;
  };
}

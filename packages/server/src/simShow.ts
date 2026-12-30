import type { CiPipeline, CiStatus, ServerMsg, SlackMsg } from '@cora/shared';

/**
 * The simulator's integrations (`cora start --sim`): Slack with a draft waiting, what each environment runs, the
 * release's pipeline. Made up (fictional people, repos and clusters) and shown in place of the real ones, which the
 * simulator never connects; for trying the UI and for screenshots.
 */
const MIN = 60_000;
const P = { api: 'acme/orion-api', web: 'acme/aurora-web', cli: 'acme/nimbus-cli' };

export function simSlack(now = Date.now()): SlackMsg {
  return {
    t: 'slack',
    status: { connected: true, team: 'Acme', teamId: 'T0ACME', user: 'alex', userId: 'U0ALEX', url: 'https://acme.slack.com/', search: true, live: 'live', watching: 1 },
    drafts: [
      {
        id: 'sim-draft-1',
        sessionId: 'sim-web-0002',
        to: { kind: 'person', id: 'U0KIRA', label: 'Kira', detail: 'QA' },
        text: "2.4 is on staging :rocket: All 412 tests passed and the image is out. The login fix is in, so QA can start whenever you're ready.",
        createdAt: now - 2 * MIN,
        waiting: true,
      },
    ],
  };
}

const job = (id: number, name: string, stage: string, status: CiStatus, started: number | null, took: number) => ({ id, name, stage, status, startedAt: started, finishedAt: status === 'success' || status === 'failed' ? (started ?? 0) + took : null, url: `https://gitlab.com/${P.web}/-/jobs/${id}` });

export function simPipelines(now = Date.now(), tick = 0): ServerMsg {
  // the release's pipeline, a stage further each tick, round and round
  const stages = ['build', 'test', 'image', 'deploy'];
  const at = tick % (stages.length + 2);
  const started = now - 9 * MIN;
  const st = (i: number): CiStatus => (i < at ? 'success' : i === at ? 'running' : 'created');
  const release: CiPipeline = {
    key: `${P.web}#48231`,
    project: P.web,
    id: 48231,
    ref: 'release/2.4',
    sha: '9f3c2ab',
    status: at >= stages.length ? 'success' : 'running',
    source: 'push',
    url: `https://gitlab.com/${P.web}/-/pipelines/48231`,
    createdAt: started,
    startedAt: started,
    finishedAt: at >= stages.length ? now : null,
    duration: Math.round((now - started) / 1000),
    stages: stages.map((name, i) => ({ name, status: st(i), jobs: [job(90100 + i * 2, name === 'test' ? 'unit' : name, name, st(i), i <= at ? started + i * 2 * MIN : null, 2 * MIN), ...(name === 'test' ? [job(90101 + i * 2, 'e2e', name, st(i), i <= at ? started + i * 2 * MIN : null, 3 * MIN)] : [])] })),
  };
  const main: CiPipeline = { key: `${P.api}#48190`, project: P.api, id: 48190, ref: 'main', sha: '41d0e7c', status: 'success', source: 'push', url: `https://gitlab.com/${P.api}/-/pipelines/48190`, createdAt: now - 70 * MIN, startedAt: now - 70 * MIN, finishedAt: now - 58 * MIN, duration: 720, stages: [{ name: 'test', status: 'success', jobs: [job(90001, 'unit', 'test', 'success', now - 70 * MIN, 9 * MIN)] }] };
  return {
    t: 'ci',
    full: true,
    pipelines: [release, main],
    links: [
      { sessionId: 'sim-web-0002', repo: { project: P.web, branch: 'release/2.4', defaultBranch: 'main' }, pipelines: [{ key: release.key, why: 'push', at: started }] },
      { sessionId: 'sim-api-0004', repo: { project: P.api, branch: 'main', defaultBranch: 'main' }, pipelines: [{ key: main.key, why: 'branch', at: now - 70 * MIN }] },
    ],
    health: { state: 'ok' },
  };
}

/** Show them (and keep the pipeline moving) until stopped. */
export function startSimShow(show: (m: ServerMsg) => void, stopped: () => boolean): void {
  show(simSlack());
  let tick = 0;
  show(simPipelines(Date.now(), tick));
  const t = setInterval(() => {
    if (stopped()) return clearInterval(t);
    show(simPipelines(Date.now(), ++tick));
  }, 20_000);
}

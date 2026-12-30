# Development

How Cora is put together, how to run it from source, and how to test, package and release it. Read [Contributing](../CONTRIBUTING.md) first if you plan to send a change.

## The repo

Cora is an npm workspace with four packages.

| Package | What it is |
|---|---|
| `packages/shared` | Types and pure logic used by the other three. No I/O. Consumed as TypeScript source |
| `packages/server` | The server: Fastify on `127.0.0.1:4317`, SQLite through `node:sqlite`, Claude Code's hooks and transcripts, the MCP server sessions use, Cora's agent, and the integrations. Also the command line (`src/cli.ts`) and the terminal host (`src/ptyhost`) |
| `packages/client` | The dashboard: React, zustand and xterm.js, built with Vite. The orb is a shader on a small three.js canvas (`@react-three/fiber`). The lock page (`lock.html`) is a separate entry |
| `packages/desktop` | The Electron app: window, tray, splash, built-in browser, updates, and what needs the desktop (notifications, global hotkeys, 1Password) |

Other folders:

| Path | What it holds |
|---|---|
| `scripts/` | Packaging, the throwaway test Cora (`e2e/`), design checks (`design/`), and fixture tools |
| `packaging/` | The electron-builder config and the installer's icon |
| `docs/guide/` | The user guide |
| `docs/design-language.md` | The design language |

Design tokens live in `packages/client/src/design.css`. Use them in place of literal colours, radii and type sizes. `packages/client/src/touch.css` holds the touch paths for controls that otherwise show on hover.

## How the pieces talk

| From, to | How |
|---|---|
| Claude Code to the server | HTTP hooks in `~/.claude/settings.json` post each event to `/hook/<Event>`. The server also tails transcripts in `~/.claude/projects`, so sessions started anywhere show up |
| Hosted sessions to the server | Each gets the MCP server at `/mcp` for Cora's tools. Cora's agent proves itself with a key of its own |
| Terminals | Sessions started in Cora run in the terminal host, a separate process reached over a named pipe, so they outlive the server and the app |
| Dashboard and server | HTTP and one WebSocket, signed in with a cookie. Anything that acts must also come from Cora's own origin |
| Desktop app and server | The app starts the server, or reuses one that proves it holds Cora's key, and loads the dashboard from it |

## Run from source

You need Node.js 22 or newer, and Windows. The terminal host and several integrations are Windows-first.

```bash
npm install
npm run build        # client, server, desktop
npm run desktop      # build, then launch the Electron app
```

To run the server alone and open the dashboard in a browser:

```bash
npm run cora -- start
```

`start` prints a sign-in link and opens it. The flags are in the guide's [Reference](guide/reference.md). `npm run dev:server` runs the same server with `tsx watch`.

A source checkout uses the same data folder as an installed Cora, `%USERPROFILE%\.cora`, and the same port. Set `CORA_HOME` to another folder and pass `--port` to keep them apart.

## The simulator

`--sim` starts the server with simulated sessions and an in-memory database. It reads nothing from your own Claude Code setup. Use it for UI work.

```bash
npm run cora -- start --sim --no-open --port 4318 --dev-origin http://localhost:5173
CORA_URL=http://127.0.0.1:4318 npm run dev:client
```

Then open `http://localhost:5173/auth?key=<key>`, with the key from the `ui-token` file in the data folder. Vite serves the client with hot reload and proxies to the server named in `CORA_URL`.

| Option | What it does |
|---|---|
| `--sim-repo <checkout>` | Gives a simulated session a real git checkout |
| `--tail`, `--host` | Also read transcripts, or run terminals in the terminal host |
| `CORA_SIM_LITE=1` | A light simulation, for checking how something looks without loading the PC |
| `CORA_SIM_SCENE=docs` | A quiet one for screenshots: four sessions that play once and hold still |
| `CORA_SIM_SCENE=demo`, `deploy` | The scenes behind the website's clips, recorded with `site/record-demo.cjs` |
| `CORA_SIM_WILD=1` | A busy one, with sessions fanning out wide and deep |

Each simulated session has a stand-in terminal, so the composer, the permission mode and Stop work against it. Nothing
runs in one. What you send a simulated session becomes its next prompt. Three commands raise a prompt on demand, to
look at its card:

| Send | Raises |
|---|---|
| `/allow` | A command asking permission, with a rule Claude Code suggests |
| `/edit` | A file edit asking permission, shown as a diff |
| `/ask` | Two questions with options, one of them pick-any |
| `/cora` | Cora's own cards: three things it wants your OK for, a session it is talking with, two follow-ups. Again clears them |

Each simulated session also writes four journal entries in its first seconds (a finding, a decision, something done with a ticket and a merge request, and a wrap-up), so the Journal tab has something to show. They are kept under the scratch home, never in `Documents\Cora\Journal`.

New sessions and shell tabs opened in a simulation are stand-ins too. `--host` uses real terminals instead.

## The throwaway test Cora

`scripts/e2e/serve.mts` starts a second Cora with its own home folder and port, for trying a change in a real running Cora without touching your own. Its sessions are real Claude Code sessions, started without your settings so their hooks reach only this Cora.

```bash
npm run build -w packages/client
ROOT="$TEMP/cora-e2e-$(date +%s)"
npx tsx scripts/e2e/serve.mts "$ROOT" 4399
```

- Open `http://127.0.0.1:4399/` and sign in with the token `e2e` (the cookie `ab_session=e2e`).
- It serves your built client and runs the server from source through `tsx`. Restart it to pick up server changes.
- Add `--tail` to read its own sessions' transcripts. That needs a root inside the temp folder.

Stop it and delete `$ROOT` when you are done. `scripts/e2e/README.md` has the full procedure, including cleanup of the test sessions' transcripts.

## Tests

```bash
npm test             # vitest, every packages/*/test/**/*.test.ts
npm run test:watch
npm run typecheck    # tsc over all four packages
npx vitest run packages/server/test/<file>.test.ts
```

Tests run in Node. Server tests use captured hook payloads as fixtures. Client tests cover pure logic in `src/lib` and `src/state`, not rendering. For a UI change, drive the simulator or the throwaway Cora with a headless browser.

## Packaging and releases

```bash
node scripts/package.mjs                    # build, then the installer in release/dist
node scripts/package.mjs --no-build         # package what is already built
node scripts/package.mjs --version 0.1.2    # a test version, without changing package.json
node scripts/package.mjs --publish          # also create the GitHub release, with gh
```

The script stages the app in `release/app`, downloads a standalone Node for the terminal host (checked against nodejs.org's checksums), and runs electron-builder with `packaging/electron-builder.yml`. The result is a per-user NSIS installer, `Cora-Setup-<version>.exe`. It is not code-signed.

`--publish` creates release `v<version>` on GitHub with the installer and `latest.yml`, and takes its notes from `CHANGELOG.md`. Installed copies find updates there through electron-updater, checking shortly after start and every 6 hours.

`scripts/try-fresh.ps1` starts a built or installed Cora with an empty home folder on its own port, to see the first run as a new user does:

```powershell
powershell -ExecutionPolicy Bypass -File scripts\try-fresh.ps1
```

## Data and keys

The data folder is `%USERPROFILE%\.cora`, or `CORA_HOME`. The guide's [Reference](guide/reference.md) lists its files, and [Security and privacy](guide/security-and-privacy.md) describes the keys. In server code, write files with `writeFileAtomic` (`fsx.ts`) and anything secret with `writeSecret` (`secrets.ts`).

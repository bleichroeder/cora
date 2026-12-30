# Reference

Keyboard shortcuts, every Settings section, the command line, where Cora keeps its files, and what to check when something is wrong.

## Keyboard shortcuts

### Anywhere in Windows

These work while the desktop app is running, whatever window is in front.

| Keys | What it does |
|---|---|
| `Ctrl+Alt+B` | Show or hide Cora |
| `Ctrl+Alt+N` | Quick capture: a small window that saves a note to Scratch |
| `Ctrl+Alt+Space` | Bring Cora up and talk to it |
| `Ctrl+Alt+Backspace` | Stand Cora down |

### In Cora

| Keys | What it does |
|---|---|
| `Ctrl+K` | Open or close the command palette |
| `G` | Open or close Cora's board (all sessions). `Esc` closes it |
| `F`, `B`, `W` | In a session, when not typing: its Flux, its Board, its Browser |
| `[`, `]` | On its Flux, when not typing: an earlier or later version of the page |
| `Ctrl+Tab`, `Ctrl+Shift+Tab` | Session switcher, forward and back. Release `Ctrl` to switch |
| `Alt+←`, `Alt+→` | Session switcher, back and forward |
| `Ctrl+1` to `Ctrl+9` | Open or close the Tool in that place |
| `Ctrl+Shift+N` | Notes |
| `Ctrl+Shift+B` | Browser (desktop app) |
| `` Ctrl+Shift+` `` | A new shell tab beside the session |
| `Ctrl+Shift+Space` (hold) | Push to talk to the session in front |
| `Ctrl+Space` (hold) | Push to talk to Cora |
| `Ctrl+Shift+Enter` | Cora's command mode |
| `Ctrl+F` | In Settings: **Find a setting**. In the Tools drawer: find in the page |
| `Ctrl+Alt+L` | Lock Cora (desktop app) |
| `F11` | Full screen (desktop app) |
| `Ctrl+R` or `F5` | Reload the window. `Ctrl+Shift+R` reloads without the cache (desktop app) |

### Composer and terminal

| Keys | What it does |
|---|---|
| `Enter` or `Ctrl+Enter` | Send. You choose which in **Settings › Terminal** |
| `↑`, `↓` | Step through your earlier prompts, from an empty composer |
| `Esc` | Stop Claude. What you have written stays |
| `Ctrl+V` | Terminal: paste. An image on the clipboard is handed to Claude Code |
| `Ctrl+C` | Terminal: copy when text is selected, otherwise interrupt |
| `Ctrl+Shift+C` | Terminal: always copy |

### Built-in browser

| Keys | What it does |
|---|---|
| `Ctrl+T`, `Ctrl+W` | New tab, close tab. In a Tool's page, `Ctrl+W` closes the drawer |
| `Ctrl+Shift+T` | Reopen the tab you closed last in that browser |
| `Ctrl+Tab`, `Ctrl+Shift+Tab` | Next tab, previous tab |
| `Ctrl+1` to `Ctrl+8`, `Ctrl+9` | That tab in the strip, the last tab |
| `Ctrl+R` or `F5`, `Ctrl+Shift+R` | Reload the page, reload it ignoring the cache. Outside a browser these reload Cora |
| `Ctrl+=`, `Ctrl+-`, `Ctrl+0` | Zoom the page in, out, back to 100% |
| `Alt+Left`, `Alt+Right` | Back, forward |
| `Ctrl+L` | Focus the address bar |
| `Ctrl+F` | Find in the page |
| `Ctrl+\` | 1Password's menu for the page |
| Mouse back and forward buttons | Step the active tab's history |

## Settings

`Ctrl+F` in Settings searches every page. Sections marked "desktop" appear only in the desktop app.

| Group | Section | What is in it |
|---|---|---|
| Cora | **Setup** | The first-run checklist: what is required, what each optional feature needs, and what is left |
| Cora | **Cora Orchestrator** | **Turn on Cora**, its colour, model, instructions and memory, **Folders** (your repos), **Events and briefs** and **Work tools** |
| Cora | **Voice** | The ElevenLabs key, voices, pace and style, pronunciations, reading aloud, "Hey Cora", and spoken announcements |
| Sessions | **Sessions** | **Name new sessions**, **Board** pages, **Journal**, **Journal recall**, **Big context**, **Debrief** and debrief videos, **Worktrees**, **Vibes**, and **Clear ended** |
| Sessions | **Explains** | **Off**, **Markdown** or **Markdown + HTML**, how often, and what the terminal reply says |
| Sessions | **Terminal** | **Write prompts** in the composer or the terminal, which key sends, and the shell for **New shell tabs** |
| Sessions | **Secrets** | Tokens, keys and logins your sessions use by name without seeing the values |
| Sessions | **Notifications** (desktop) | Windows notifications: a permission decision, a finished turn, a new explain, a finished pipeline |
| Connected | **Jira** (desktop) | Your site and login, how ticket sessions start, and **Watch Jira for me** |
| Connected | **GitLab** | The `glab` connection, your site, your to-dos, and what happens when an issue is assigned to you |
| Connected | **Slack** | Cora's Slack app, **Live events**, channels you follow, **Sign Cora's messages**, and **Cora's own bot** with its away rules |
| Connected | **Gmail** | Your Google app and account, what Cora watches for, emails being waited for, trusted sender domains, and drafts |
| Connected | **Calendar** | Your Google calendar (read only), and what happens before a call |
| Connected | **1Password** (desktop) | Filling logins in Cora's browser and in Tools, suggestions at the field, and one-time codes |
| Connected | **Tools** | Your web apps with tint, tag and folder, **Cora's browser** options, and **Notes templates** |
| This machine | **Devices** | **Reach Cora from my devices**, pairing, paired devices, and on another device **This device**: **Auto**, **Tablet** or **Desktop** |
| This machine | **Environments** | Clusters this PC can reach, their labels and sign-in, **Update** and **Add a kubeconfig**, **Check now**, and VPN profiles when OpenVPN Connect is installed |
| This machine | **Appearance** | See below |
| This machine | **Lockdown** | The PIN, **Lock when Windows locks or sleeps**, and **Lock now** |
| This machine | **Updates & security** | Your version, the latest release and its notes, **Restart to update**, and the Electron and Node.js versions |
| This machine | **Data** | **Keep history for** 3, 7, 14 or 30 days |

### Appearance

| Setting | What it does |
|---|---|
| **Scheme** | The surfaces everything sits on. Seven families: Midnight, Graphite, Black, Slate, Plum, Forest, Ember |
| **Cora's colour** | The accent: Cora's eye, what is selected or switched on, the main button, and the app's icon. 18 named colours, plus any colour of your own |
| **Cora's card** | **Compact** or **Full**, in the nav. Kept per device |
| **A session's card** | **Compact** or **Full**, above the transcript. Kept per device |
| **Cora's eye as an orb** | An animated orb in place of the lens on Cora's card |

## The command line

The command line is available in a source checkout, not in the installed app. Run it as `npm run cora -- <command>`.

| Command | What it does |
|---|---|
| `start` | Start the server and open the dashboard. The desktop app does this for you |
| `start --sim` | Start with simulated sessions and an in-memory database |
| `install` | Add Cora's hooks to `~/.claude/settings.json`. Shows the change and keeps a backup |
| `uninstall` | Remove only Cora's hooks |
| `replay <session.jsonl>` | Play a transcript back into a temporary Cora |

| Flag | What it does |
|---|---|
| `--port <n>` | Use another port (default 4317) |
| `--no-open` | Do not open the browser (`start`, `replay`) |
| `--no-tail`, `--no-ci`, `--no-host` | `start` without reading transcripts, following pipelines, or the terminal host |
| `--tail`, `--host`, `--sim-repo <checkout>` | With `--sim`: read transcripts, use the terminal host, or give a simulated session a real repo |
| `--yes`, `--env-token` | `install`: do not ask first, or write hooks that read the key from `CORA_TOKEN` |
| `--speed <n>` | `replay` speed (default 4) |

## Where files live

Cora's data folder is `%USERPROFILE%\.cora`. Set `CORA_HOME` to use another folder.

| Path | What it holds |
|---|---|
| `brain.db` | Sessions and their events, kept 7 days by default (**Settings › Data**) |
| `config.json` | Your settings |
| `token`, `ui-token`, `view-token`, `agent-token`, `host-token` | Cora's own keys: the hooks, the dashboard, a view-only dashboard key, Cora's agent, and the terminal host |
| `secrets.key` | The key that encrypts your sign-ins, itself protected by Windows for your user |
| `slack.json`, `slack-app.json`, `slack-bot.json`, `gmail.json`, `google-client.json`, `elevenlabs.json`, `giphy.key` | Your sign-ins, encrypted |
| `secrets.json`, `devices.json` | Cora Secrets and your paired devices, encrypted |
| `lock.json` | The lock's state and a hash of your PIN |
| `notes\`, `boards\` | Your notes and whiteboards |
| `explains\`, `debriefs\`, `videos\` | What your sessions made |
| `inbox.json` | Cora's Inbox, kept 14 days |
| `attachments\` | Files you pasted or dropped into prompts, kept 14 days |
| `orchestrator\` | Cora's agent: its memory and settings |
| `server.log`, `desktop.log`, `ptyhost.log` | Logs. Each rolls over to `<name>.1` past a size limit |
| `audit.log` | Every permission decision. Tool inputs are stored as hashes only |

Outside that folder:

| Path | What it holds |
|---|---|
| `~/.claude/settings.json` | Cora's hooks, added with a backup beside the file |
| `~/.claude/projects` | Claude Code's transcripts. Cora reads them and never changes them |
| `Documents\Cora\Journal` | Each session's journal, when **Journal** is on |

## Troubleshooting

| Symptom | What to do |
|---|---|
| Tool calls show late, and permission prompts stay in the terminal | The hooks are missing or point at another copy of Cora. **Settings › Setup** says which, and **Install** fixes it |
| "Something else is answering on port 4317" | Another program, or a Cora you started yourself from a terminal, holds the port. Close it and start Cora again |
| Claude Code is not found | **Settings › Sessions** shows what Cora found. Install Claude Code, then restart Cora |
| Slack, Gmail or voice asks you to connect again | Sign-ins are encrypted for your Windows user on this PC. A new PC or Windows profile cannot open them. Connect again in Settings |
| **Reach Cora from my devices** says **Not available** | The row says why: Tailscale is not installed, not running, not on a tailnet, or HTTPS certificates are off in your Tailscale admin |
| A device shows "Cora is in use elsewhere" | Cora is used on one device at a time. Enter your PIN there to use it on that device |
| You forgot your PIN | Quit Cora from the tray, delete `lock.json` in the data folder, and open Cora again. Your sessions keep running meanwhile |
| Startup is slow or fails on the splash | **Open log** opens the server's log. After a failure, **Retry**, or **Start without hosted terminals** to start Cora without the terminal host |
| Anything else | Read the logs in the data folder: `desktop.log` for the app, `server.log` for the server, `ptyhost.log` for the terminal host |

For what Cora stores and sends, see [Security and privacy](security-and-privacy.md).

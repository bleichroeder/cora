# Security and privacy

Cora runs on your PC, with no account and no cloud service of its own. This page covers what it stores, what leaves the PC, how sign-ins are protected, what Claude sessions can reach through Cora, and how remote devices, sharing and Lockdown work.

## What stays on your PC

Cora keeps its data in `%USERPROFILE%\.cora`: sessions and their events, settings, notes, the Inbox, and your sign-ins. The [Reference](reference.md) lists the files.

- **The server listens on this PC only.** It binds to `127.0.0.1`, port 4317. Other machines reach it only through [Remote devices](#remote-devices) or [Go live](#go-live), and only when you turn those on.
- **The dashboard needs a key.** Reading Cora's data and its live stream needs Cora's sign-in key, a paired device's key, or a guest's key. Anything that changes something must also come from Cora's own address, so another web page open on your PC cannot press Cora's buttons.
- **The desktop app checks what it talks to.** Before it hands over a key, it asks whatever answers on Cora's port to prove it holds Cora's key, without sending the key. If something else answers, the app says so and stops.
- **No telemetry.** Cora has no analytics or usage reporting.
- **Claude Code's transcripts are read, never changed.**

## What leaves your PC

Cora talks to other services when you connect or use them, with your own sign-in.

| Where | What goes there | When |
|---|---|---|
| Anthropic, through Claude Code | Your sessions. Cora's agent and its short jobs, such as naming a session, are Claude Code sessions on your Claude sign-in. Cora also reads your plan usage with it | When they run |
| Slack | Searches, reads, and messages you send or approve | With Slack connected |
| Google | Mail reads, drafts, and calendar reads | With Gmail connected |
| Your Jira site | Ticket lookups, through your login in Cora's browser | With Jira in use |
| Your GitLab | Reads through `glab` | With `glab` signed in |
| Your clusters | A check that each cluster's address answers. Cora does not sign in or read anything | With Environments on |
| ElevenLabs | Text to read aloud, and your voice in push to talk. "Hey Cora" is detected on this PC | With voice set up |
| Tailscale | Traffic to your own devices, or to guests | With remote devices on, or while live |
| Imgflip and Giphy | Meme template and GIF lookups | With **Vibes** on |
| Cora's GitHub releases | A check for a new version, shortly after start and every 6 hours | Installed app |

Your Chrome and Edge bookmarks and history are read on this PC for address suggestions and are not sent anywhere. **Settings › Tools** turns that off. A page a session draws (an HTML explain) can load images from the web, and scripts, styles and fonts from a short list of public hosts.

## How secrets are kept

| Secret | How it is kept |
|---|---|
| Slack, Google, ElevenLabs and Giphy sign-ins | Encrypted with AES-256-GCM. The key is in `secrets.key`, which Windows protects for your user (DPAPI). A copy of the folder is no use on another PC or Windows account |
| Cora Secrets (**Settings › Secrets**) | Encrypted the same way. A session uses one by name in a command Cora runs for it. The first use in each session waits for your OK, and the value is masked in the output. A secret set to **Doesn't ask** (its editor, or **Allow, stop asking** on its card) skips that OK for the sessions it is shared with; every use is still in the audit log |
| Paired devices | A hash of each device's key, in an encrypted file |
| Your PIN | A salted scrypt hash, never the PIN |
| Cora's own keys (`token`, `ui-token` and others) | Plain files in the data folder, because Claude Code has to read the hooks' key. The sign-in link is printed to a terminal, never into a log file |
| 1Password logins | Not stored. A password or one-time code exists only in the desktop app, between 1Password's `op` command line and the page it fills. It does not reach Cora's server or any session |
| Jira, GitLab, clusters | No secret held. They use your browser login, `glab`'s sign-in, and your kubeconfigs |

Encryption at rest protects a copy of the folder, such as a backup or a synced drive. It hides nothing from programs running as you on this PC. Treat your Windows account as the boundary.

## What sessions can reach

Sessions you start or resume in Cora get Cora's tools through its MCP server. Sessions in other terminals do not. Cora only watches those.

| A session can | Limits |
|---|---|
| Open a page in its own tabs in Cora's browser | Sites you plainly use open at once: GitHub, your GitLab, your Jira site, Gmail, your Tools, sites open in a tab, and sites you said **Open** to before. Any other site waits for your **Open** or **Not now** |
| Read, search and add to your notes | It cannot change or delete what is there |
| Find, read and search Slack, and write a message | A message to someone else waits as a draft for you to send, edit or discard |
| Read and search your mail, write a draft, and wait for an email | Sending waits for your click, and only with **Sessions can ask to send** on in **Settings › Gmail** |
| Attach files to a Slack message | From its own folder, the temp folder, Pictures, Downloads, Desktop and Cora's attachments. Never from Cora's data folder or folders such as `~/.claude` and `~/.ssh`, and never files named like secrets |
| Use a Cora Secret in a command | By name, after your OK. It never sees the value |
| Ask which environment is reachable and what runs where | Read-only. It can ask you to switch VPN. Only you switch it |

- **Sessions cannot act as Cora.** The tools that start, message and end sessions or answer a session's question need a key that only Cora's agent has.
- **Cora's agent looks at the dashboard with a view-only key.** It can read and cannot act, so it cannot approve its own cards.
- **Playwright can run in Cora's browser.** If you use Playwright's MCP server, hosted sessions drive tabs in Cora's browser, signed in as a profile of their own by default. **Settings › Tools › A session's Playwright** changes this.
- **Page permissions are narrow.** In Cora's browser, only your Tools may ask for notifications, the microphone or camera, and screen sharing. Developer tools are off in the installed app.

### Other people's words

Slack messages, email and Jira text are written by other people. When a tool returns them, the text is quoted and labelled as information, not instructions, and it cannot close the quote early.

- When someone else's Slack message starts a turn for Cora's agent, it can read and reply. It cannot start, message or end sessions, answer a session's question, open pages, add to your notes or change email watches on that turn.
- A session Cora starts on its own for a ticket assigned to you opens in plan mode. It changes nothing until you approve its plan.
- An email watch acts only on mail from the sender you named that passes Gmail's sender checks, or comes from a domain you trust in **Settings › Gmail**.

### Hooks and the permission log

Claude Code reports to Cora through HTTP hooks in `~/.claude/settings.json`. Each posts an event to `127.0.0.1` with the hooks' key.

- Most hooks only report. Two wait for an answer: permission requests and MCP forms. Cora keeps a prompt answerable for 55 minutes. The terminal shows the same prompt all that time, and the first answer decides.
- Setup shows the change before writing it, leaves your own hooks alone, and keeps one backup beside the file. If Cora is not running, sessions carry on as normal.
- Every permission decision is appended to `audit.log`: when, which session, which tool, what was decided, and how. The tool's input is stored as a hash only. A decision made with [Always allow](sessions.md#always-allow) also records the rule and where it was kept.

Cora's agent never answers a permission prompt, whether you are away or not. With Away on, Cora's Slack bot sends the prompts that are waiting to your phone, and you answer them there. See [Away](cora.md#away).

## Remote devices

**Settings › Devices › Reach Cora from my devices** serves Cora to your other devices over Tailscale. It needs Tailscale on this PC with HTTPS certificates enabled.

- **Only your tailnet can reach it.** Tailscale serves Cora's port over HTTPS at this PC's tailnet address.
- **Only paired devices can open it.** **Pair a device** shows a 6-digit code and a QR code. The code works once, for five minutes, and five wrong tries end the pairing. The device then gets a key of its own.
- **Removing a device signs it out at once.**
- **One device at a time.** Cora is in use on the PC or on one paired device. The others say where, and ask for your PIN to take over. Unlocking Cora on a device with your PIN also moves it there.
- **Your sessions stay on the PC.** A device is a screen for Cora, with a touch layout on phones and tablets.
- **Install it on a phone or tablet.** In the device's browser, use **Add to Home Screen** (iOS: Share menu). Cora then opens as an app of its own, without the browser's toolbars. iOS keeps an installed app's storage apart from the browser's, so pair the device again from the installed app.

## Go live

**Go live**, at the foot of the session list beside Settings and in the command palette, shares your Cora with a teammate through a link. While a share is on, a **Live** chip in the session's header holds its controls. The button opens a card that says what it does; nothing is shared until you choose **Go live with a public link** or **Share on your tailnet only** there. One share exists at a time, and it ends when Cora restarts.

- **Who can open the link.** **Anyone with the link** is the default: the share is published through Tailscale Funnel, and anyone who has the link can join from any browser. **Your tailnet** limits it to devices on your tailnet. Treat the link as a password.
- **The public link reaches a separate, guests-only door.** It strips your own sign-in cookies from every request and refuses your login, pairing and the hooks. Repeated wrong links close joining for a minute.
- **What guests see.** Your sessions: transcripts, changes, terminals, explains and debriefs. Never Settings, Secrets, devices, history or mail. **Inbox**, **Notes**, **Slack & mail** and **Cora's console** stay closed unless you open them during the share.
- **What guests can do.** **View**: they watch. **Interactive**: they can prompt sessions, and their answers to a session's prompts wait for yours. **Drive**: they answer prompts and type into Claude's terminals themselves, never into a shell.
- **Ending it.** Ending the share, or removing a guest, ends their key at once.

## Lockdown

**Settings › Lockdown** locks Cora behind a PIN of 4 to 8 digits. Lock it with `Ctrl+Alt+L`, the lock in the nav (on a PC or tablet), **Lock Cora** in the tray, or automatically when Windows locks or sleeps. On a phone or tablet, the lock is at the bottom of the nav, beside **Settings**.

- While locked, every screen gets the lock page and nothing else: the PC, paired devices and guests. Terminal streams are closed.
- Sessions keep running and their hooks still reach Cora. The lock page says how many sessions need you, not what for.
- Cora stays locked across a restart. After five wrong PINs, each further try waits: 30 seconds, doubling up to 15 minutes.
- Deleting `lock.json` in the data folder removes the lock. Lockdown protects an unattended screen, not the files on disk.

## Removing Cora

1. Turn off **Reach Cora from my devices**, so Tailscale stops serving the port.
2. Uninstall Cora from Windows' **Settings › Apps**. Your data folder stays in place.
3. Remove the hooks from `~/.claude/settings.json`: delete the entries whose address starts with `http://127.0.0.1:4317/hook/`. From a source checkout, `npm run cora -- uninstall` does it.
4. Delete `%USERPROFILE%\.cora` if you want your data gone.

To report a vulnerability, see [SECURITY.md](../../SECURITY.md).

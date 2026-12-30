# Cora

Cora is an agentic development environment (ADE) for Claude Code on Windows. It runs many sessions at once, shows which
ones need you, and lets you answer them from your desktop or phone. Each session also gets a canvas of its own, where it
can build pages to show you its work.

[Website](https://bleichroeder.github.io/cora/) · [Download for Windows](https://github.com/bleichroeder/cora/releases/latest) · [Getting started](docs/guide/getting-started.md) · [Guide](docs/guide/) · [Security and privacy](docs/guide/security-and-privacy.md)

![Cora with four example sessions. On the left, one has finished and asks whether to open a merge request, with a Yes button; three are working. In the middle, a page the open session made, comparing search times before and after its fix. On the right, that session's transcript.](docs/images/sessions.png)

## Why it exists

One Claude Code session is easy to follow in a terminal. With five or ten, in different repositories and worktrees, most
of the effort goes into keeping track: which are still working, which stopped on a permission prompt ten minutes ago,
which finished and asked a question, and which have work that was never committed.

Cora keeps track of that, so you can go from one session that needs you to the next.

## What sets it apart

**It is built around answering.** Starting ten agents is easy; keeping up with them is the work. Prompts, questions and
finished turns from every session come to one place, and you can reply there without switching sessions.

**Sessions coordinate with each other.** Sessions in the same [project](docs/guide/projects.md) can message each other.
If two of them are on different features and both need the dev environment, they can work out who deploys first and tell
each other when it is free. You can read the conversation and join in.

**Every session has its own canvas, called Flux.** A session is not limited to text in a terminal. It can write a real
page in HTML and JavaScript and keep it updated as it works: a plan that ticks itself off, test results, a chart, a
diagram, a working prototype. Pages run in a sandboxed frame that cannot read your files or call network APIs. They can
load images from the web, and scripts, styles and fonts from a short list of public hosts.

**It includes the sessions you start elsewhere.** Run `claude` in your own terminal and it appears in Cora beside the
rest, with its transcript and its prompts.

**An agent can watch the others.** Cora's optional agent sees every session, so you can ask it what happened, or have it
start and message sessions for you. It cannot approve a permission prompt.

## Following many sessions

**One list.** Every session on the PC is in it, whether it was started in Cora or in another terminal. Each row shows
whether the session is working, idle or stopped on a prompt.

**Waiting on you.** Sessions that have finished their turn are listed at the top, longest wait first, with how their
last reply began. If the reply ended in a question, the question is shown with a **Yes** button.

**Answer from anywhere in the app.** A permission prompt or question can be answered without opening its session. You can
allow it, edit the command first, deny it with a reason, or keep a rule so Claude Code stops asking. The terminal shows
the same prompt, and the first answer counts.

<img src="docs/images/prompt.png" alt="A permission prompt from one session, shown beside the session list while another session is open: git push, with Allow, Deny and More" width="620">

**Where the work stands.** An idle session's row says what is uncommitted, what is unpushed, and whether its work has
reached the main branch. When you come back to a session after a few minutes, it lists what happened while you were gone.

**Two at a time.** A second session can stay open beside the one you are in, with its own message box.

**From a phone or tablet.** A paired device gets the same sessions and prompts in a touch layout, over your own
Tailscale network. The sessions keep running on the PC.

<img src="docs/images/phone-sessions.png" alt="The session list on a phone: one session needs an answer to a prompt, one asked a question, two are working" width="280">

## Letting Cora's agent help

Cora has an optional agent, which is a Claude Code session with a view of all the others. You can ask it what a session
is doing or why a pipeline failed, have it start, message or end sessions, or get a summary of what happened while you
were out.

- When you ask for something, it does it. When it wants to act on its own initiative, it shows you a card and waits.
- It never answers a permission prompt. Those are always yours.
- It does not edit files or run commands itself. That happens in sessions, where you can see it.

It is off until you turn it on, and it counts toward your Claude usage like any other session. See
[Cora, the assistant](docs/guide/cora.md).

## Inside a session

- **Transcript and terminal.** Steps grouped by agent and subagent, with the real Claude Code terminal underneath.
- **Changes.** Every file the session touched, as diffs you can review.
- **Board.** Panels you arrange for agents, files, tasks, tests, the pipeline and the ticket. One of them, the Spotlight,
  follows whatever is happening now.
- **Journal.** A record of what was done and decided, searchable across sessions.

Sessions working on the same thing can be grouped into a [project](docs/guide/projects.md), where they share a brief,
decisions, a message thread and a task list.

Cora also connects to Jira, Slack, Gmail and GitLab, and has a built-in browser, voice input and a store for secrets that
sessions can use without seeing. All of these are optional. See [Integrations](docs/guide/integrations.md) and
[Voice](docs/guide/voice.md).

## How it works

```mermaid
flowchart LR
  CC[Claude Code sessions] -- hooks and transcripts --> S[Cora server<br/>127.0.0.1:4317]
  S -- MCP tools --> CC
  S <--> P[Terminal host]
  S <--> UI[Desktop app, phone, tablet]
```

Cora adds hooks to Claude Code's settings and reads its transcripts. It does not modify Claude Code, and sessions carry
on as normal when Cora is closed.

| Session started in | You can |
|---|---|
| Cora | Do everything here. Its terminal runs in a separate process, so it survives Cora restarting or updating |
| Another terminal | Follow it, read its transcript and answer its prompts. To write to it from Cora, resume it there |

## Security

- The server listens on `127.0.0.1` only, and data stays in `%USERPROFILE%\.cora`. There is no Cora account and no
  telemetry.
- Other devices connect only after you turn that on and pair them.
- Saved sign-ins and secrets are encrypted for your Windows user. That protects a copy of the files, not against other
  programs running as you.
- A Slack message or email written by a session waits for you to send it.
- Text from Slack, email and Jira is passed to sessions as quoted information, not as instructions.

[Security and privacy](docs/guide/security-and-privacy.md) lists what leaves the PC and when. To report a problem, see
[SECURITY.md](SECURITY.md).

## Install

You need Windows 10 or 11 and [Claude Code](https://claude.com/claude-code) installed on Windows, not inside WSL.

1. Download and run the latest [`Cora-Setup-<version>.exe`](https://github.com/bleichroeder/cora/releases/latest). It
   needs no admin rights. The installer is not code-signed yet, so Windows may warn you: choose **More info**, then
   **Run anyway**.
2. Setup checks for Claude Code and asks before adding its hooks. Your settings are backed up and your own hooks are
   left alone.
3. Start a session in Cora, or carry on in your own terminal. Both appear in the list.

Cora is free, and sessions use your own Claude plan. There is no macOS or Linux version.

## Development

Cora is written in TypeScript: an Electron app, a Fastify server and a React client. [Development](docs/development.md)
covers building from source, the simulator and tests. See [CONTRIBUTING.md](CONTRIBUTING.md) to contribute.

[MIT licensed](LICENSE). Cora is an independent project, not affiliated with or endorsed by Anthropic. Claude and Claude
Code are trademarks of Anthropic.

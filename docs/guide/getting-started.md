# Getting started

This page takes you from the installer to your first session. It covers what Cora needs, what Setup does, how updates
arrive, and how the window and tray behave.

## What you need

- **Windows 10 or 11.** Cora follows the Claude Code installed on Windows, not one inside WSL.
- **Claude Code**, installed and signed in. If it is missing, Setup tells you how to get it.

Everything else is optional.

## Install

1. Download and run `Cora-Setup-<version>.exe`. It installs for your Windows user only and needs no admin rights.
2. The installer is not code-signed yet, so Windows may warn you. Choose **More info**, then **Run anyway**.

While Cora starts, a splash screen shows each stage. If a stage is slow it offers **Open log**, and if one fails it
offers **Retry**.

## Setup

The first time Cora starts it opens **Let's set Cora up**, a checklist with a status for each item. Two items are
required.

| Required | What it is | How it gets done |
|---|---|---|
| **Claude Code** | Claude Code installed and signed in | Cora finds it. Signing in opens Claude Code in a window. |
| **Cora's hooks in Claude Code** | Entries in `~/.claude/settings.json` that tell Cora about tool calls and permission prompts as they happen | One click, with your OK. Your settings are backed up first and your own hooks stay as they are. |

Without the hooks Cora still shows your sessions from their transcripts, but it gets no live tool or permission events.

The rest are features you can set up now or later: [Cora's agent](cora.md), [Voice](voice.md), and the
[integrations](integrations.md) (pipelines, environments, Jira, Slack, Gmail, 1Password). Each item lists
its steps and who does each one: Cora by itself, Cora with your OK (a command that runs in a window you can watch), or
you, with steps to follow.

When the required items are ready, choose **Open Cora**. To skip them, choose **Open Cora without them**. The same
checklist is always in **Settings › Setup**.

## Your first session

1. Choose **New session** in the left nav.
2. Pick the folder you want Claude to work in, from **Recent** or **Browse**.
3. Optionally set **Model**, **Effort** and **Permissions**, then choose **Start in \<folder\>**.

Claude Code starts in a terminal hosted by Cora. Type your first prompt in the composer, the box at the bottom right.

![Cora with four sessions: the list on the left, the open session's Flux in the middle, its transcript and the composer on the right](../images/sessions.png)

- **Left:** your sessions. Those waiting for your reply are at the top.
- **Middle:** the session's **Flux**, where it can show you pages it makes. It is empty until the session draws something.
- **Right:** the transcript, and the composer under it.

Sessions you start in your own terminals appear in the list too.

## When a session needs you

Start a second session and leave the first one working. When either needs you, you can answer without opening it:

- **A permission prompt** turns the session red in the list and opens a card beside its row, with **Allow** and
  **Deny…**.
- **A finished turn** puts the session under **Waiting on you**. If its reply ended with a question in a paragraph of its
  own, the question is shown with a **Yes** button.

See [Working with sessions](sessions.md) for answering, resuming and ending sessions, and
[Seeing the work](seeing-the-work.md) for what a session shows.

## Appearance

**Settings › Appearance** changes how Cora looks. **Scheme** sets the surfaces everything sits on, and **Cora's
colour** sets the accent. **Cora's card** and **A session's card** can each be **Compact** or **Full** on this device.

## Updates

New versions download in the background. When one is ready, **Restart to update** appears at the bottom of the left
nav and in the tray menu. Cora restarts on the new version and your sessions keep running. **Settings › Updates &
security** shows the version you are on and the latest release.

## The window and the tray

- Closing the window hides Cora to the tray, where it keeps working. `Ctrl+Alt+B` shows or hides it from anywhere.
- The tray menu has **New session…**, **Start at login** and **Quit**. Quitting with sessions running asks whether
  to **Keep running** in the background or **End and quit**.
- The tray icon turns red and the taskbar icon gets a badge while a session needs you.

## Good to know

- Cora listens only on your own PC (`127.0.0.1`) and keeps its data in `%USERPROFILE%\.cora`. See
  [Security and privacy](security-and-privacy.md).
- If Cora's hooks point at another copy of Cora (a test install, for example), this one gets no live events until you
  install its hooks again from **Settings › Setup**.
- Uninstalling Cora leaves `%USERPROFILE%\.cora` in place.

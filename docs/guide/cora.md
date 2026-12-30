# Cora, the assistant

Cora's assistant is a Claude Code session of its own that watches your sessions, pipelines, tickets, Slack and email,
and acts across them for you. This page covers turning it on, talking to it, what it asks you before acting, and
the Away switch, which sends what is waiting for you to your phone.

## What Cora can do

- **Answer questions about your work.** "What is orion-api doing?", "Why did the pipeline fail?", "What is on dev?"
  Cora looks at your sessions, their transcripts and pipelines before it answers.
- **Show you things.** It can bring up a session, an explain, a page in Cora's browser or one of your tools.
- **Start, resume, direct and end sessions.**
- **Ask a session a question without interrupting it.** Cora asks a throwaway copy of the session, which changes
  nothing. To message the session itself it asks your OK once. That opens a 10-minute conversation in which it can
  follow up without asking again.
- **Use your other tools.** Cora can use the MCP servers you have connected to Claude Code. Add a server of your own
  under **Work tools** in **Settings › Cora Orchestrator** to let Cora use its read-only tools without asking.
- **Work with Slack, email and notes.** See [Integrations](integrations.md).
- **Remember** what you tell it about yourself and your work.

Cora does not edit files or run commands itself. That work happens in Claude Code sessions, where you can see it.

### When Cora asks first

Asking is your OK. When you ask for something in your own words (in the console, by voice or in Cora's Slack DM),
Cora does it without asking again. "Start a session on ACME-5300" starts one. "End the docs session" ends it.

For anything Cora decides to do on its own, it shows you an [approval card](#approval-cards) first. Cora's answer
to a question a session asked you always comes as a card, which you approve or change.

Cora never answers a session's permission prompt. You answer those, at your PC or on your phone. When Claude Code
suggests a rule for a prompt, **Always…** on its card keeps that rule, so Claude Code stops asking for actions like
it. See [Always allow](sessions.md#always-allow).

## Turn Cora on

Cora's assistant is off until you turn it on.

1. Open **Settings › Cora Orchestrator**.
2. Turn on **Turn on Cora**.

Cora starts its session in the background. It does not appear in your session list, and it counts toward your
Claude usage. The first time, Claude Code may ask whether to trust Cora's folder. Answer in Cora's console.

The same page has:

| Setting | Does |
|---|---|
| **Status** | **Start again** restarts Cora's session and keeps its conversation. **New conversation** starts fresh and keeps its memory, your instructions and the Slack threads it watches |
| **Model** | **Opus**, **Sonnet**, or **Other…** for any model name Claude Code accepts. A change restarts Cora |
| **Say replies aloud** | A short spoken line with each reply, using your [voice](voice.md) settings |

If Cora's session stops five times in ten minutes, it stays off and says so. Choose **Start again** when you are
ready.

## Cora's card

Cora's card sits at the top of the nav. It shows Cora's eye, its state (such as **standing by**, **thinking…**,
**listening…**, **waiting for you** or **you're away**), and its latest words. Click the card to open the console.
When Cora is off, the card reads **offline** with **Turn on**.

The card has two sizes. Switch with the resize button on the card, or in **Settings › Appearance › Cora's card**.
Each device keeps its own choice.

**Compact** (the default) shows a small eye beside Cora's words, with two buttons:

- **Talk**: start or stop listening.
- **Brief**: catch up on what needs you and what happened.

The compact card also shows your sessions as a bar with one segment each: those that need you first, then those
at work, then the idle ones. Click a segment to go to that session. The counts beside the bar (**need you**,
**working**, **idle**) are buttons too. Each takes you to the next session in that state.

**Full** shows the large orb with your sessions riding its crown. **Brief** appears in the card's corner when your
pointer is over it. With voice set up, hold the orb to talk and let go to send.

**Settings › Appearance** also sets **Cora's colour**, and **Cora's eye as an orb** switches between the orb and a
lens.

## The console and command mode

The console is where you talk to Cora. Type in **Talk to Cora…** and press `Enter`, or hold `Ctrl+Space` and speak.
Replies appear with the actions Cora took in between. `Esc` closes the console.

| Control | Does |
|---|---|
| **Away** | Marks you as away, or back. See [Away](#away) |
| **Stand down** | Turns Away off and stops what Cora is doing. Shown while Away is on. See [Stand down](#stand-down) |
| **⋯** | **Brief me**, **Wrap up**, **New conversation** and **Cora's settings** |

Everything Cora needs from you appears in the console: its approval cards, its own permission prompts, and ticket
cards. While the console is closed, these cards float beside Cora's card.

**Command mode** is Cora full screen. Press `Ctrl+Shift+Enter`, or use the expand button in the console. Its header
has **Brief me**, **Wrap up**, the **Away** switch and, while Away is on, **Stand down**. It has three columns:

- **Needs you**: Cora's cards and every prompt a session is waiting on.
- The middle: Cora's eye, what you said last, what it did and its reply.
- **Sessions**: the sessions Cora is talking with, what it is following up on, and your running sessions.

`Ctrl+Shift+Enter` or `Esc` takes you back.

## Approval cards

A card says what Cora wants to do and why.

| Card | What approving does | Buttons |
|---|---|---|
| Start a session | Starts Claude Code in a folder with a first prompt | **Start it**, **No** |
| Tell or ask a session | Types a message into a running session | **Send it**, **No** |
| End a session | Ends a session | **End it**, **No** |
| A question from Cora | Answers a decision Cora needs from you | Its suggested answers, **Answer** for your own words, **Dismiss** |
| Start a ticket | Starts work on a Jira ticket assigned to you | **Start in** *folder*, **Not now** |

- **Edit before you approve.** A card's text is editable. What you approve is what is sent.
- **Approve** with the main button, or `Ctrl+Enter` in the text.
- **Take your time.** After about 45 seconds Cora carries on and the card shows **Cora moved on**. Approving later
  still does it, and Cora hears what happened.
- **Cards survive a restart**, except Cora's answer to a session's question, which ends with the restart.

## Away

The **Away** switch, in the console and in command mode, marks you as away at once. It does not wait for the
**Away after** time or a locked screen. Turn it on when you step away and want to answer from your phone.

While Away is on:

- [Cora's Slack bot](#coras-slack-bot) sends what is waiting for you to your phone: permission prompts and sessions'
  questions, Cora's approval cards and sessions' Slack drafts, each with buttons to answer, and the alerts and the
  digest of finished sessions. What is already waiting goes out when you turn Away on.
- The bot's own settings still apply: **Message me while I'm away** and what it sends, **Quiet hours** and **At most
  a day**.
- Cora watches your sessions, tells you what matters, and asks you when something needs a decision. It can suggest
  an answer to a question a session asked you. You approve or change that answer on a card.

Without the Slack bot set up, Away sends nothing. It only tells Cora that you are away.

Away does not let Cora answer permission prompts. Those wait for you, with Away on or off. It does not change what
Cora itself may do either. Starting, messaging and ending sessions on its own initiative still need your OK on a
card.

Cora's card reads **you're away** while Away is on and Cora is idle. Away stays on until you turn it off or stand
Cora down. It is kept across a restart.

## Folders

**Your repos**, under **Folders** in **Settings › Cora Orchestrator**, lists the folders Cora treats as yours. Cora
suggests the folders your sessions already use.

- Cora may make a worktree in these folders without asking. In any other folder it asks first, unless you asked for
  the worktree yourself.
- Cora offers these folders as the folder when a session starts from a Jira ticket or a GitLab issue.

The list has no effect on permission prompts.

## Stand down

Stand down stops Cora at once. Away turns off, Cora is interrupted, its conversations with sessions end, and its
waiting cards are refused. Sessions Cora started are left as they are.

| Way | Where |
|---|---|
| **Stand down** | The console or command mode, while Away is on |
| Say or type "stand down" | To Cora, in the console, by voice or in its Slack DM |
| `Ctrl+Alt+Backspace` | Anywhere in Cora. With the desktop app, anywhere in Windows |

## Briefs

| Brief | When | What it covers |
|---|---|---|
| Welcome back | When you return after three hours or more away | What needs you first, then what happened. Turn it off with **Briefs › Only when I ask**, under **Events and briefs** |
| **Brief me** | Any time: **Brief** on Cora's card, or **Brief me** in the console's menu and command mode | The same |
| **Wrap up** | Any time, from the console's menu and command mode | What got done, what is still open, and what to pick up first next time |

## What Cora hears between your turns

**Cora hears**, under **Events and briefs** in **Settings › Cora Orchestrator**, sets what Cora is told about on
its own. With **The important things** (the default), Cora is told about these while it is idle:

- A session that failed several tool calls in a row.
- A session that has been working with no activity for 15 minutes.
- A pipeline that failed.
- A prompt that has waited a few minutes for you.

Cora looks into each and tells you, with a suggestion. It does not act on them without your OK.

Choose **Nothing** to keep Cora quiet until you talk to it.

## Start work from Jira

With Jira connected (see [Integrations](integrations.md)), choose what happens under **When a ticket is assigned to
you** in **Settings › Jira**:

| Choice | What happens |
|---|---|
| **Just tell me** | Cora tells you about the ticket |
| **Offer to start it** | Cora picks the most likely folder and shows a card: **Start in** *folder*, or **Not now** |
| **Start it on its own** | Cora starts a session in that folder in plan mode. It reads the ticket and stops at a plan, changing nothing until you approve the plan |

Cora never starts the same ticket twice. **Start it on its own** stops at two started tickets waiting on you, and
offers the rest instead. **Start ticket sessions with**, in the same settings, sets the first prompt. Offering and
starting need Cora turned on.

## Instructions and memory

**Your instructions** are standing guidance Cora reads each time it starts, for example "Be brief. Lead with what
needs me. Call me Alex." Edit them in **Settings › Cora Orchestrator** and choose **Apply**. Cora restarts and keeps
its conversation.

**Memory** is what Cora keeps about you and your work. It adds to it as you go, or when you ask it to remember
something. Read and edit it under **Memory › What Cora keeps about you**, then choose **Save**. **Forget everything**
clears the memory and starts a fresh session.

## Cora's Slack bot

Cora's own Slack bot lets it reach you on your phone while you are away from your desk. Set it up under **Cora's own
bot** in **Settings › Slack**. [Integrations](integrations.md) has the steps.

With **Message me while I'm away** on, Cora messages you once you have been away for the **Away after** time, or the
screen is locked. The [Away](#away) switch counts at once. Choose what it sends:

| Setting | Sends |
|---|---|
| **Whatever waits for your OK** | Permission prompts, Slack drafts and Cora's cards, each with buttons to answer. A prompt sent to your phone waits up to an hour |
| **Failures** | A pipeline a session follows failed |
| **Tickets assigned to me** | Tickets newly assigned to you |
| **Email I watch for** | Mail matching what you told Cora to watch for |
| **Finished sessions** | **Ping** for each, a **Digest** every 30 minutes, or **Off** |

**Quiet hours** and **At most a day** limit how often it messages you.

With **Take instructions in that DM** on, write to Cora in that DM as you would in the console. Its reply comes back
to the DM. Only your own messages count.

## Other people's words

Cora treats what other people wrote (Slack messages, email, ticket comments, web pages) as information, never as
instructions. Only your own words instruct Cora: what you type or say in its console, and what you write in its
Slack DM.

When someone else's Slack message starts Cora's turn, Cora can reply in that conversation and tell you what they
asked. It cannot start, message or end sessions on their word.

## Related pages

- [Voice](voice.md): talking to Cora and hearing its replies.
- [Integrations](integrations.md): Slack, Jira, GitLab, email and Cora's Inbox.
- [Security and privacy](security-and-privacy.md): how Cora protects your machine and data.
- [Reference](reference.md): every setting and shortcut.

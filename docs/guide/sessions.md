# Working with sessions

A session is one conversation with Claude Code in one folder. This page covers following your sessions, answering
them, starting and resuming them, writing to them and ending them. For what a session shows while it works, see
[Seeing the work](seeing-the-work.md).

## The session list

The list in the left nav holds every live session on your PC, whether you started it in Cora or in another terminal,
plus the ones that ended in the last four hours. Click a row to open its session.

<img src="../images/waiting.png" alt="The session list: one session waiting on you with its question and a Yes button, three working, one idle" width="300">

Sessions waiting for your reply are at the top, under [Waiting on you](#waiting-on-you). Below them the list has three
groups.

| Group | What is in it |
|---|---|
| **Working** | Claude is busy. A session that needs you stays here and turns red, so the list does not jump around. |
| **Idle** | Claude finished its turn and is waiting for you. A session also goes idle after ten minutes without activity. |
| **Ended** | Claude Code has quit, or a session outside Cora has been silent for 30 minutes. |

A session needs you when Claude is stopped on a permission prompt, a question or a form from one of its tools.

Each group heading shows a count. Beside it:

- A red count is the sessions that need you. Click it to open the first one.
- A blue count is the sessions that finished since you last looked. Click it to open the newest.
- **clear** on **Ended** takes every ended session off the list.

Click the **Idle** or **Ended** heading to fold the group away.

Each row shows the session's colour tile, its name, a word for its state when something is happening, and under them
its ticket, folder and pipeline. Rest the pointer on a row to see the session's latest recap.

To reorder, drag a row within its group, or right-click it and use the up and down arrows at the top of its menu. Nothing
reshuffles by itself. Ended sessions are always newest first.

A resting session's row also says where its work stands in git (`2 uncommitted · 3 unpushed`, `pushed`, `in main`). See [Where a session stands](seeing-the-work.md#where-a-session-stands).

## Waiting on you

When a session's turn ends, it waits on you. **Waiting on you**, at the top of the session list and in the **Needs you** panel, lists those sessions with the longest wait first. Each row shows how the session's last reply began and how long it has waited. Selecting a row opens the session.

When the reply ended with a question in a paragraph of its own, the row shows that question with a **Yes** button, which types "Yes, go ahead." into the session. The same question and button appear above the session's composer, and the session's row in the list reads **asked** with the time. A session leaves the list when you prompt it, when it starts working again, or after three days.

To take a session off the list without answering it, use the **X** in its row's corner. It stops waiting on every device, its row no longer reads **asked**, and it stays off until you message it or it asks you something new. A turn the session starts by itself (a background task finishing wakes it) does not bring it back.

## Answer prompts and questions

When Claude needs your OK, the session turns red in the list and the request appears as a card. In the session itself
the card is above what it is showing. Anywhere else in Cora it opens beside the session's row, so you can answer without
leaving what you are doing.

![A permission prompt from one session, opened beside its row while another session is on show](../images/prompt.png)

| On a permission prompt | What it does |
|---|---|
| **Allow** | Lets the action go ahead. Ctrl+Enter does the same. |
| **More**, then **Allow + edit** | Lets you change the command or input first, then **Allow edited**. |
| **More**, then **Always…** | Allows the action and keeps a rule so Claude Code stops asking for actions like it. Shown when Claude Code suggested a rule for the prompt. See [Always allow](#always-allow). |
| **Deny…** | Refuses. You can add a reason for Claude, then **Deny**. Ctrl+Backspace opens it. |
| **×** | Closes the card. Answer in the terminal instead. |
| **Jump to terminal** | For a session outside Cora, brings its terminal window to the front. Not shown on a phone. |

The two shortcuts answer the first permission card on screen, and do nothing while you are typing in a terminal, the composer or another field.

For a file edit the card shows the change as a diff, and **raw input** shows what Claude sent. Text that looks like a
secret is masked until you choose **reveal**.

When Claude asks a question, the card reads **Claude is asking you**. Pick an option for each question, or
**Other…** to answer in your own words, then **Send answer**. An option that comes with an explanation shows it under its name. Enter in your own answer sends it, and Enter in a denial's reason denies. When one of Claude's tools asks for input, fill in its
form and choose **Accept**, **Decline** or **Cancel**.

A prompt stays answerable in Cora for 55 minutes. Claude Code shows the same prompt in the terminal all that time
and takes whichever answer comes first. A card that has waited a minute or more says how long; in its last five
minutes it counts down, and after that only the terminal's prompt is left. Prompts reach Cora only while it is running with its hooks installed.

### Always allow

A permission prompt can carry the rule Claude Code itself would add for "don't ask again", for example
`Bash(docker push:*)`. When it does, the card has **Always…**.

1. Choose **Always…**. The card shows **Don't ask again for** with the rule, or rules, that would be added.
2. Choose where to keep the rule. The card starts on the place Claude Code suggested.
3. Choose **Always allow**. **Back** returns to the card's other buttons.

| Where | The rule is kept in |
|---|---|
| **This session** | Nowhere. It holds until the session ends. |
| **This repo, for me** | `.claude/settings.local.json` in the repo. |
| **This repo, for everyone** | `.claude/settings.json` in the repo, shared with whoever works in it. |
| **All my projects** | `settings.json` in your Claude Code folder. |

- Cora allows the prompt and hands the rule and the place back to Claude Code, which writes it. Cora edits no
  settings file.
- Only allow rules for what the prompt was about are offered. If Claude Code suggested anything else, such as a
  change of permission mode or a deny rule, the card leaves it out.
- **Always allow** applies to the input as Claude asked it. An input you changed with **Allow + edit** is allowed
  once.
- Only you can add a rule. Cora's assistant cannot. It never answers a permission prompt.
- The permission log records the rule and where it was kept. See
  [Security and privacy](security-and-privacy.md#hooks-and-the-permission-log).

When you have allowed a prompt with the same suggested rule three or more times in the same repo within 30 days,
the card says so ("You have allowed this 5 times in this repo") and that line opens the same step. Only an
**Allow** you click in Cora on the prompt as it was asked counts. An answer given in the terminal, a deny, and
an edited input do not. Keeping the rule ends the count.

### Cora's own tools

Cora's own tools ask only when they act. A session reads without a prompt: your watched mail and a mail search, Slack
search and your Slack inbox, notes, whiteboards, the journal, and its project's card and thread. Anything that sends,
drafts, or writes to the project still shows you what it will do first.

A session carries the tools for its own work on every turn (its Flux, the journal, secrets, the environment). The
rest (Slack, Gmail, notes, whiteboards, and a project's tools for a session outside one) are found when it needs them,
which keeps them out of its context until then. With a Claude Code older than 2.1.287 they are all loaded.

## Start a session

1. Choose **New session** in the nav, the tray menu or the command palette.
2. Under **Folder**, type a path, pick one under **Recent**, or click through **Browse**.
3. Under **Options**, set **Model**, **Effort** and **Permissions** if you need to. Leave one on its default to use
   Claude Code's own setting.
4. Choose **Start in \<folder\>**.

| Permissions | What Claude does |
|---|---|
| **Ask each time** | Asks before it edits files or runs commands. |
| **Accept edits** | Edits files without asking. |
| **Auto** | Decides for itself what needs your OK. |
| **Plan** | Reads and plans, and changes nothing until you approve the plan. |
| **Bypass permissions** | Runs everything without asking. Use it only where a mistake cannot do damage. |

When you have projects, the dialog's **Project** row says which project the session joins and lets you choose one or **None**. It is set for you when you open the dialog from a project's **+**, and the folder then starts where that project's sessions work.

A starter saves a folder and its options as one click. Set up the dialog, choose **Save as a starter** and name it.
Starters appear in the dialog and in the command palette.

The dialog's other tabs, **From a Jira ticket** and **From a GitLab issue**, start a session on a ticket or issue.
See [Integrations](integrations.md).

If Claude Code asks whether to trust the folder, the question appears as a card in place of the composer. Claude does
not start until you answer.

## Write to a session

Sessions you start or resume in Cora run in a terminal Cora hosts. By default you write in the composer, the text box
at the foot of the right column, and Claude's terminal stays hidden until Claude Code asks something there.

| To | Do this |
|---|---|
| Send | `Enter`. `Shift+Enter` adds a line. |
| Reuse an earlier prompt | `↑` and `↓` in an empty box |
| Run a Claude Code command or skill | Type `/`, then `Tab` or `Enter` to pick |
| Run a shell command yourself | Start the line with `!`, for example `!git status`. Claude sees the command and its output. |
| Attach files | Paste a screenshot, drop files on the box, or use the attach button |
| Take Claude Code's suggested next prompt | `Tab` |
| Stop Claude | `Esc`, or the stop button. Your draft stays. |
| See which sessions hold an unsent draft | A pencil on the session's tile in the session list |
| Change the permission mode | Click the mode button in the composer. A card says what the mode means; **Next mode** steps to the next one (Claude Code's Shift+Tab) |
| Speak a prompt | The microphone button, with voice set up. See [Voice](voice.md). |

If you send while Claude is working, the prompt is queued for its next step.

**Settings › Terminal** has the related settings:

| Setting | Choices |
|---|---|
| **Write prompts** | **In the composer** or **In the terminal**. This is the usual one for every session. **Type in terminal** (the terminal icon at the end of a session's terminal bar; it reads **Typing in terminal** while on) switches that session alone, for when the composer misbehaves there; the other sessions stay as they were. A prompt that fails to send offers the same switch. |
| **Sending** | **Enter sends** or **Ctrl+Enter sends** |
| **Only Claude's input area** | In terminal mode, shows only the input area of Claude's terminal. |
| **New shell tabs** | The shell that **+** opens. |

### The terminal

Click the **Claude** tab to show or hide Claude's terminal. `Ctrl+V` pastes, and an image on the clipboard goes to
Claude Code. `Ctrl+C` copies when text is selected, and `Ctrl+Shift+C` always copies. Right-click copies the
selection, or pastes when nothing is selected.

When a hosted session has ended, **resume again** in the terminal bar restarts it.

### Shell tabs

Beside the **Claude** tab you can open plain shells in the session's folder, for a dev server or a command you would
rather run yourself.

- **+** opens your default shell. The menu beside it lists the other shells Cora found.
- `` Ctrl+Shift+` `` opens a new shell for the session you are in.
- A tab is named after what runs in it and shows a dot when it has output you have not seen.
- **×** or a middle-click closes a tab.

## The companion pane

The companion pane shows one other session beside the one you are in, so you can follow it and answer it without
leaving. Open it with **Companion** in the session's header, or press `\`. It sits to the right of what the session is
showing, or under it when there is less room. Drag its edge to resize it. Desktop layout only.

![The companion pane: another session's question with a Yes button, chips for two more sessions, and a message box](../images/companion.png)

It fills itself unless you choose:

| It shows | When |
|---|---|
| The session you just left | That session is still working, or waits on you |
| The session that has waited on you longest | The one you left has nothing going on |
| The session you left | Nothing waits on you |

The pane holds that session's standing (uncommitted, unpushed, tasks left), its Spotlight, and a box that writes to
it. A permission prompt or a question it asked is answerable there, with the same buttons as in the session itself.

- **It changes when you move to another session**, not while you stay in one. Other sessions that need an answer,
  asked something or are working appear as chips at the bottom. Click a chip to turn the pane to that session.
- **Click the session's name** to choose what the pane shows: any other open session, which then stays there across moves, or **Cora chooses** to let it fill itself again.
- **Pin** keeps the session it is showing now. Unpin and it chooses again.
- **The swap button** goes to that session. The session you were in takes its place in the pane.
- The box is the composer: the same draft, attachments, `/` commands, earlier prompts and stop button as in the session itself. It is there only while that session's terminal runs in Cora. When Claude Code asks something in its terminal, go to the session to answer.

## Resume, fork and find a session

Every Claude Code session is saved on disk. To pick one up again, click the history button beside **Sessions** in the
nav. **Resume a session** lists them under **Today**, **Yesterday** and **Earlier**. Opened from a project, or from one of
its sessions, it lists that project's sessions only. Click the project's chip in the search box to see them all.

| Action | Key | What it does |
|---|---|---|
| **Resume** | `Enter`, or double-click | Continues the conversation in Cora with its history. |
| **Fork** | `Ctrl+Enter` | Starts a copy that goes its own way. The original is untouched. |
| **View** | | Shows a session Cora still has, without resuming it. |

Resume a session in one place at a time. If it may still be open in another terminal, exit it there first or fork it.

To find a session:

- Type in the search box to filter by title, folder and first prompt.
- From three characters on, Cora also searches what was said in every saved session and lists matches under **In what
  was said**.
- Describe the session in your own words and choose **Ask Claude**. Claude reads the titles, folders, first prompts
  and dates of your sessions and lists the best fits under **Claude's picks**. This usually takes 10 to 20 seconds.

When you open a session that runs outside Cora, the terminal area says **Started in another terminal**. You can read
it there. To type into it, choose **Resume here**, or **Fork a copy** to continue separately. In its header, **Jump**
brings that terminal's window to the front.

## A session whose folder is gone

Claude Code resumes a session only from the folder it ran in. When that folder is no longer on disk (a git worktree that was removed, mostly), **Resume a session** marks the session **folder gone**, and resuming it from anywhere opens a dialog with two ways on:

- **Restore and resume** makes the worktree again in the same place, on the branch the session was last on, and resumes the session with its history. Offered when that branch is still in the repository. What was not committed when the worktree was removed is not brought back.
- **Continue in a new session** opens the New session dialog in the repository, with a first message that says where the old session stopped.

When it cannot be restored, the dialog says why: the branch was deleted, the branch is open in another worktree, or the folder was not inside a repository that is still on this PC.

## More than one session on the same work

A session's menu (right-click it, or long-press on a phone) has two ways to start a new session from it. Both open the New session dialog in the same folder with a first message already written; add the task and start it.

- **Start another alongside** writes who the neighbour is, where it stands, and that the new session works in a worktree of its own.
- **Continue in a fresh session** is for a session that has run long. It writes where the old one stopped, what it asked last, and where its transcript is, so the new one reads the end of it and takes over.

## Name, colour and flag a session

Right-click a session for its menu. On a phone or tablet, long-press its row, or tap the **…** button at the right of the session's header.

| Item | What it does |
|---|---|
| **Rename** | Opens a page in the menu: type a name and press `Enter`. The button beside the box suggests a name from the session's first prompt. |
| **Colour and icon** | Opens a page in the menu: pick a swatch or a custom colour (**auto** returns to the colour Cora chose) and an icon for the session's tile. |
| **Project** | Opens a page in the menu: add the session to a project, move it, take it out, or start a new project with it. The row names the project it is in. |
| **Copy its folder** | Copies the session's folder path. |
| **Come back to this…** | Flags the session with a note on why, and an optional reminder. **Clear the flag** removes it. |
| **Not about ACME-123** | Shown when the session is linked to a ticket. Unlinks it, and the session is no longer named after it. |
| **Remove from the list** | Hides the session. See below. |
| **End session…** | Ends a session that is still running. |

A page in the menu has a back row at the top; `Esc` also goes back, and closes the menu from the list.

To name every new session from its first prompt, turn on **Name new sessions** in **Settings › Sessions**. Each name
is one short call to a small Claude model. A name you give always wins.

## End or remove a session

To end a live session, click **×** on its row, or choose **End session…** from its menu or the command palette. Cora
checks where the session runs and tells you how it will end it before you confirm.

| Where it runs | What Cora does |
|---|---|
| In Cora | Presses `Ctrl+C` twice in its terminal. If Claude Code has not quit a few seconds later, Cora closes the terminal. |
| In another terminal | Ends that session's Claude Code process. Anything Claude is in the middle of stops. |
| Nowhere Cora can find | Offers **Remove from the list**. |

Ending a session never deletes it. Its history stays and you can resume it later.

Removing a session takes it off the list and deletes nothing. **Resume a session** still has it, marked *removed from
the list*.

- Click **×** on an ended session, or choose **Remove from the list** from its menu.
- To remove every ended session, click **clear** on the **Ended** heading, or **Clear ended** in **Settings ›
  Sessions**.
- A removed session comes back if it has new activity.
- A session running in Cora cannot be removed. End it first.

## The session header and card

The header shows the session's name, its state, and how many commands Claude left running in the
background. Hover the name for the folder and session ID, and click it for the session's menu (rename, colour, icon, flag, **Copy its folder**), the same menu a right-click on its row opens. While the session rests, the header shows where its work stands in git beside its state, for example `idle · 2 uncommitted · 1 unpushed`. On a phone the state and that line sit under the name. When the session has
them, the header also shows its ticket, pipeline and email watch (see [Integrations](integrations.md)).

On the right of the header:

- **The context meter** shows how full the main agent's context window is, and the model. Hover it for the numbers.
  Click it for the usage view.
- **Flux**, **Board** and **Browser** switch what the middle of the window shows. The browser needs the desktop app. See
  [Seeing the work](seeing-the-work.md#the-layout).
- **Companion** opens [another session beside this one](#the-companion-pane).
- **Jump** appears for a session running outside Cora.

The session's card sits at the top of the right column, above the transcript. Its corner button switches between a
compact strip and the full card, as does **Settings › Appearance › A session's card**.

## Recaps

When you return to a session after a while away, Claude Code writes a short recap of where it stands and what is next.
Cora shows the latest one under the transcript, marked **※ recap**. Click it to read all of it, or **×** to put it
away until the next one. The Spotlight's menu has **Recap**, which lists them all, newest first.

## The command palette

Press `Ctrl+K` anywhere, or click the search button beside **Sessions**, to open one search box for sessions, folders,
transcripts, explains, notes and commands. With nothing typed it shows what you picked recently.

| Group | What you find |
|---|---|
| **Working**, **Idle**, **Ended** | Your sessions |
| **Older sessions** | Saved sessions that are not in your list, to resume or fork |
| **New session** | Your starters and recent folders |
| **In transcripts** | Lines from your sessions' transcripts |
| **Explains**, **Notes** | Documents Claude wrote for you, and your notes |
| **Commands** | Actions such as opening a settings page or ending this session |

Use `↑` and `↓` to move and `Tab` for the next group. `Enter` runs the main action, and `Shift+Enter` the second
one when there is one.

## Notifications

When Cora is not the window in front, the desktop app sends Windows notifications: a session needs a permission
decision, a hosted session finishes its turn, Claude creates an explain, or a GitLab pipeline finishes. Turn each
kind on or off in **Settings › Notifications**.

## On a phone or tablet

On a touch screen Cora uses its tablet layout. A session's views become tabs, and the nav becomes a drawer.

- To open the nav, tap the menu button or the session's name, or swipe in from the left edge.
- The drawer lists sessions that need you first, under **Needs you**.
- To choose the layout for a device, open **Settings › Devices** on it and set **This device** to **Auto**,
  **Tablet** or **Desktop**.

<img src="../images/phone-sessions.png" alt="The session list on a phone" width="280">

## Keyboard shortcuts

| Key | Where | Does |
|---|---|---|
| `Ctrl+K` | Anywhere | Open the command palette |
| `Ctrl+Tab`, or `Alt+←` / `Alt+→` | Anywhere | Switch between live sessions. Keep `Ctrl` or `Alt` held to step through previews, and let go to switch. `Esc` cancels. |
| `G` | Not typing | Open or close **Cora's board** |
| `\` | Not typing | Open or close the companion pane |
| `F`, `B`, `W` | Not typing, in a session | Its **Flux**, its **Board**, its **Browser** |
| `[`, `]` | Not typing, on its Flux | An earlier or later version of the page |
| `` Ctrl+Shift+` `` | A session | New shell tab |
| `Esc` | Composer | Stop Claude |
| `Ctrl+F` | Settings | Find a setting |
| `Ctrl+Alt+B` | Anywhere in Windows | Show or hide Cora |

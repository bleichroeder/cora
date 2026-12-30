# Seeing the work

This page covers what a session shows while it works: the pages it draws for you, its transcript, the changes it made
and its board. It ends with Cora's board, which shows all your sessions at once. To start and answer sessions, see
[Working with sessions](sessions.md).

## The layout

![A session open in Cora: the session list on the left, the session's Flux in the middle, its transcript and message box on the right](../images/sessions.png)

- **Left:** your sessions.
- **Middle:** the open session, in one of three views that you switch in its header.
- **Right:** the session's card, then its **Transcript**, **Explains**, **Changes** and **Journal**, with the terminal and
  the composer under them.

| View | Key | Shows |
|---|---|---|
| **Flux** | `F` | Pages the session made for you |
| **Board** | `B` | The state of the work: agents, tests, files, the pipeline, in panels you arrange |
| **Browser** | `W` | The session's own browser (desktop app). See [the built-in browser](integrations.md#the-built-in-browser) |

A session opens on its Flux, and returns to the view you left it on. Documents and diffs open over the middle.

Drag the divider to resize the right column. **Widen the right column** in the command palette gives it most of the
window.

## Flux

Flux is a session's canvas. On it a session can show you a page in place of a long terminal answer: a plan, a
comparison, a chart, a live view of a test run, or a working prototype. Documents are Markdown and pages are HTML. Cora
calls each one an **explain**.

Pages come from sessions started or resumed in Cora. They run in a sandboxed frame that cannot reach Cora, your files or
network APIs.

### How pages are arranged

- A small page is a card, sized to its content. A page that needs the room, such as a dashboard, fills the view.
- A page with a new title is added beside the others. A page with the same title replaces the earlier version in place.
- When the cards need more room than the window has, drag the empty space to move around, or use the map in the corner.
- Close a card with its close button. The page stays in the **Explains** tab.
- Up to twelve pages are shown. Past that, the oldest leaves the Flux.
- The **…** button at the top right has copy, share, save, earlier versions and **Clear**.

If a session draws something while you are on another view, its **Flux** tab is marked.

### Live pages

For work that runs for minutes, such as a test run or a deploy, a session can write a page once and then send it new data
at each step. The page updates in place, and only what changed moves.

A session can also point at one thing on its page. The page scrolls to it, outlines it and shows a short note for a few
seconds.

### Ask about something on a page

- Select text and choose **Ask about this**.
- `Alt`+click a row, a card or a number.
- Choose **Pick**, then click the part you mean. `Esc` leaves Pick.

Each puts a quote of that part in the composer, with your cursor after it. Nothing is sent until you send it.

### Versions

Each time a session draws the same page again, Cora keeps the earlier one. `[` and `]` step back and forward. While you are
on an older version, a new one does not replace it; **Back to now** returns to the newest. New data on a live page is not
a new version.

### Find and open an explain

Explains are listed in the **Explains** tab (for **This session** or **All sessions**), in the board's **Explains** panel,
and by title in the command palette (`Ctrl+K`). Click one to open it in the viewer.

| Control | Does |
|---|---|
| `‹ 2/5 ›` | Steps through earlier versions |
| **Copy** | Copies the explain's source |
| **Share** | Publishes a copy as a claude.ai artifact |
| **Save** | Saves it as a file in `Documents\Cora\Explains` (desktop app) |
| Pop out | Opens it in a window of its own (desktop app) |
| Use the whole window | Spreads it over the whole session view |
| Close | Closes it. So does `Esc` |

**Sharing.** The explain's session publishes a private copy as a claude.ai artifact, and may ask you to allow this. Then
choose **Copy link**. Who else can open the link is set on claude.ai. The copy is a snapshot: to send a newer state, use
the update button beside **Copy link**. The session has to be running in Cora.

### Choose how much sessions use it

Set these in **Settings › Explains**. They apply to sessions started or resumed from Cora afterwards.

| Setting | Options |
|---|---|
| **Explains** | **Off**, **Markdown** or **Markdown + HTML** (the default). Markdown costs about 1.5 times the tokens of a terminal answer, HTML 4 times or more. Live pages need HTML |
| **How often** | **Sparingly**, **Normal** or **Liberally** |
| **In the terminal** | **One-line pointer** or **Short summary** |

## The transcript

The **Transcript** tab is the written record of the session, one turn per prompt.

- **Your prompt** heads each turn.
- **The work line** summarises the turn's steps. Click it to open them.
- **Tool calls** are grouped by kind. Click a row for its full input and result. Anything that looks like a secret is
  masked until you choose **reveal**. An edit has a **diff** button.
- **Subagents** have a row each. Open one for its steps.
- **The answer** of the newest turn is shown in full; a long answer of an earlier turn folds, with **show the whole answer**. Each has a copy button on hover. With [voice](voice.md) on, it also has a speaker.
- A turn that changed files ends with a **review** chip.

When the session has subagents, chips above the feed filter it: **All**, **main** or one subagent. The magnifier, or
`Ctrl+F`, finds in the transcript without hiding anything: the words are marked where they show, the count reads
`3 of 12`, `Enter` goes to the match before and `Shift+Enter` to the one after, and a turn whose match is inside its
steps opens. Words inside a folded group of tool calls are counted but not marked until you open the group.

What you open stays open as you scroll. Scroll up and the transcript stays where you are; **latest** returns to the
end, and reads **new activity** when there is some.

The foot of the tab shows what is happening now: what each agent is running, or what the session is waiting for,
then Claude Code's latest recap, Claude's task list with its progress, background commands, and messages you sent
mid-turn, marked **queued**.

The **Journal** tab lists what the session recorded as it went: milestones, decisions, findings, blockers and its
wrap-up.

A new session is told, on its first prompt, what earlier sessions recorded in the same repo over the last two weeks:
up to six entries, one line each, with blockers, decisions and wrap-ups ahead of the rest. Claude Code's recaps are
left out. The session can find more with its `journal_search` tool. Turn this off with **Journal recall** under
**Settings** › **Sessions**.

A very long session loads its newest activity first. **Load earlier**, at the top of its transcript, brings the part before that.

## Changes and diff review

The **Changes** tab lists what the session did to your code. Its count is the number of files changed.

- **Uncommitted**, first, in a git repository: everything uncommitted on the branch. Changes Claude's edit tools did
  not make are marked **other**. Its **Review** opens all of it file by file, and its heading folds it away.
- **Turns**, newest first: each prompt heads the files that turn changed, with lines added and removed.
- **Review**, at the top, opens the latest turn's changes file by file.
- **Debrief** asks the session to walk you through its work in the IDE panel. Choose **Quick** or **Teach me**.

Click a file to open its diff.

![A diff of one file: three lines added, one removed, with the session's prompt and the file list on the left](../images/review.png)

| Control | Does |
|---|---|
| Up and down arrows | The file before and the next one, with which file you are on. Shown when there is more than one |
| **Follow** | Jumps to whatever file Claude changes next |
| **Unified** / **Split** | One column, or old and new side by side |
| **Open** | Opens the change in the IDE panel, or in VS Code if there is none |
| **Copy patch** | Copies the change as a patch |
| Review | Shows the whole turn, or everything uncommitted, with its list of files on the left |
| **Net**, **1**, **2**… | For a file edited several times in a turn: the overall change, or each edit in order. Past twelve edits, arrows step through them |

Each block of changes has **open**, which goes to those lines in the IDE panel or VS Code, and **ask Claude about
this**, which puts a reference to those lines (such as `@src/app.ts:40-52`) into your message in the composer, or
into the prompt in the session's terminal when you type there. For a session that is not running in Cora, the
reference is copied instead.

Keys in review:

| Key | Does |
|---|---|
| `j` / `k` | Next / previous file |
| `n` / `p` | Next / previous block of changes |
| `s` | Switch between unified and split |
| `Esc` | Close |

## The board

The board shows the state of the work. The bar along its foot has the **Spotlight**, which follows the session by itself,
and then your pages of panels, kept as you left them on this device. A new session's board starts with one page of three
panels: **Agents**, **Touching** and **Tasks**.

### Spotlight

The Spotlight chooses what to show, so your pages stay as you arranged them. It never shows a page the session drew. That
is its [Flux](#flux).

While you are on one of the board's pages, a dot on the **Spotlight** tab says something there is worth going back
for. Hover it for what. The dot is in the attention colour when the session waits on you (an approval, or a
question); edits and background commands alone do not raise it.

- When Claude starts something worth watching (a pipeline, a test run), it can ask Cora to show that panel
  here. It stays until Claude asks for something else.
- An approval or question waiting on you shows in a band above what you are looking at. With nothing else to look at,
  it takes the whole Spotlight.
- When the session's turn ends on a question, the question shows in a band above what you are looking at, with how
  long it has waited and **Yes**.
- Otherwise it follows the session: failing or running tests, a workflow run or one that failed, the
  pipeline, a plan waiting for your OK, a dev server coming up, an agent finishing in its own worktree, a new journal
  entry, file edits, background commands. While the session edits, it shows **Now editing**: the file being changed,
  at its newest change.

Its bar says what it shows and why, and holds the controls:

- **Chips** name what else is live. Click one to turn the Spotlight to it.
- **Back** returns to what it showed before.
- **The menu** turns it to anything else by name: where the session stands, the run tree, the file being edited, changes, the preview, tests,
  the plan, tasks, asks, the terminal, the journal, recaps, context and videos. Recaps, context and debrief videos are shown here, not in board panels.
- **Follow** appears once you have turned it by hand or pinned it. Until you click Follow, it stays where you put it.

The Spotlight does not change while you are using what it shows. Scrolling, clicking or typing in it holds it for 25
seconds after your last touch. Its bar says so, and the chips keep showing what else came up.

### Where a session stands

Coming back to a session after three minutes or more away, the Spotlight opens with a strip above it that says where
the session's work stands and what it did since you left. Nothing is asked of the session: the strip is made of what
Cora already reads.

| It says | Read from |
|---|---|
| Files uncommitted, or committed | git status in the folder the session works in |
| Commits not pushed, or pushed | The branch against the remote branch it tracks |
| In `main`, or in another branch | Which branches hold its last commit: the repository's main branch, and branches other worktrees have checked out |
| Pipeline state | The pipeline the session follows |
| Tasks left | The session's task list |
| Plan waiting, question asked | Its newest plan and the question its last reply ended on |

Below the facts, one line lists what happened since you left: files changed, tests passed or failed, commits, a merge,
a push, agents run, turns finished. Away means another session was on show, or the window was hidden. The strip goes
when you close it or send the session a message. **Where it stands** in the Spotlight's menu shows the same facts at
any time, with the last commit, the open tasks and how the last reply began.

In the session list, a resting session's row carries the short form after its folder: `2 uncommitted · 3 unpushed`
in the warning colour while something is unfinished, otherwise how far the work got (`pushed`, `in main`). Rows are
read together every 30 seconds while the window is on show.

The folder is the one the session works in. A session started in a repository's main folder that works in one of its
worktrees by path (it goes there in its commands, or edits files there) is read in that worktree. A worktree counts in
full. A main folder is shared by other sessions and by you, so there a session answers only for the files it edited
itself with its edit tools: files left lying there by anyone else, or changed from a shell command, are not counted on
its row. **Where it stands** says how many more the folder has.

Git facts are local. Cora does not fetch, so "pushed" compares against the remote as git last saw it.

### Arrange panels

| To | Do this |
|---|---|
| Move a panel | Drag its header. Drop on the middle of another panel to swap, or near its edge to take that half. An outline shows where it will land. `Esc` cancels |
| Resize | Drag the line between two panels |
| Fill the board with one panel | Double-click its header. `Esc` brings the board back |
| Remove a panel | Use **×** in its header |
| Add a panel | Choose **Panel** in the bar at the foot of the board. Type to find one |

### Pages

The bar along the foot of the board holds its pages as tabs, up to nine.

- **＋** adds a page: **Blank page**, or one of the layouts you saved.
- Double-click a tab to rename it. Right-click it for **Save as a layout**, **Duplicate**, **Move left**, **Move
  right** and **Remove page**.
- Drag a panel onto a tab to send it to that page.

The **⋯** menu at the right of the bar has **Use this page for new sessions** and **Reset the Board**.

Sessions do not change your pages. They can ask the Spotlight to show something.

### Panels

| Group | Panel | Shows |
|---|---|---|
| | **Agents** | The run tree: every agent the session started (subagents, forks, teammates) and each workflow run with its phases. A row shows what the agent is doing now, how long it has run and its tokens, and says when it failed or was stopped. Tokens are those it processed anew (input, output and cache writes); cache reads are listed apart in its detail. Select an agent for its brief and report, and for one that worked in its own worktree, its commits and changed files with each file's diff |
| | **Touching** | Files, web pages, shell commands and tools of the last 10 minutes |
| | **Tasks** | Claude's task list |
| | **Plan** | The session's newest plan as it wrote it, whether you approved it, and how far its tasks have got |
| | **Asks** | Every question the session asked you and what you answered, newest first |
| | **Explains** | The session's explains, with previews. **Pop out** gives one a panel of its own |
| | **Journal** | The session's journal |
| | **Vibes** | Memes and GIFs the session posts, when turned on in **Settings › Sessions** |
| | **Project** | The brief and thread of the session's project |
| Code | **Changes** | Files changed this session, with their diffs |
| | **Git** | The branch, uncommitted files and commits made |
| | **Tests** | Test runs, with what passed and failed |
| | **Background** | Background commands, with their output |
| | **Preview** | The dev server the session started, as a page. **Reload** loads it again; **On edits** reloads it after each file change; **Open** puts it in the session's browser |
| Delivery | **Pipeline & MR** | The branch's pipeline by stage, and its merge request |
| | **Ticket** | The session's Jira ticket |
| Around you | **Needs you** | Approvals and questions, with their buttons |
| | **Mentions** | Inbox items about this session |
| | **Notes** | Scratch jots, with a line to add one |
| | **Usage** | On a session's board, how full its context window is and how fast it fills; then your plan's limits and extra usage |
| Tools | **Terminal** | Shells of its own, as tabs |
| | **Browser** | A browser with its own tabs and profiles |
| | **IDE** | Your VS Code, opened at the session's folder |

#### Preview

Preview finds the address from the output of a background command the session started, such as `npm run dev`. It
takes the address the server says it serves at (a line with Local, ready, listening or running), and opens
`0.0.0.0` as `localhost`. It shows nothing until a running background command has named a local address, and it
clears when that command ends. Away from the desktop app the dev server is out of the device's reach, so the panel
offers **Open**, which shows the page in the session's browser.

## Cora's board

Cora's board shows all your sessions at once. Open it with **Cora's board** in the nav, or press `G` when you are
not typing. Press `G` or `Esc` to go back.

It is a board like a session's, with the same pages and the same ways to arrange panels. It starts with
three panels:

- **Sessions**: up to 24 live sessions as cards, each with its agents, what it is doing or waiting for, and the last
  thing it said. Click a card to open the session.
- **Worktrees**: every worktree of your repos, who works in it and how far it has got. Finished ones can be cleaned
  up here.
- **Needs you**: every session's approvals and questions, with their buttons.

**Panel** also offers **Today** (your calls from Google Calendar), **Notes**, **Usage** and **Browser**.

### Token use

The strip at the top of Cora's board shows today's tokens, sessions and turns, a bar for each of the last seven
days, and the three sessions that used the most today.

## Related pages

- [Cora, the assistant](cora.md): Cora's card and console.
- [Reference](reference.md): every setting and shortcut.
- [Security and privacy](security-and-privacy.md): what Cora stores about your sessions.

# Projects

A project groups sessions that work on one thing and gives them shared state: a brief, decisions, a thread of posts
and a set of items. This page covers creating a project, what its members hear, the thread, items, the lead and how
posts wake idle sessions.

## What a project is

Use a project when two or more sessions need to know about each other, such as a backend and a frontend session on
one feature. A project holds:

- **A brief.** The goal, the repos, what not to touch.
- **Decisions.** Short statements the project keeps.
- **A thread.** Posts between the sessions and you.
- **Items.** Incidents, known issues and tasks, updated in place.
- **Members.** Its sessions, each with its own settings and an optional role, and optionally a lead.

A session is in at most one project. Adding it to another moves it. A fork of one of a project's sessions joins the same project.

With **Coordination** on (the default), each member gets a project card on its prompts: the brief, decisions, pinned
notes, approved known issues, who the other members are with their roles, and the lead. It gets the card again when
it changes, and otherwise only what is new. With **Coordination** off, the project only groups sessions in the nav
and spends no tokens.

Members work with the project through Cora's `project_*` tools. Only sessions that Cora hosts have them.

## Create a project and add sessions

1. In the nav, choose **New project**, or **+** beside **Projects**.
2. Type a name and press `Enter`. The project's board opens.
3. Add sessions in any of these ways:
   - Drag a session's row onto the project.
   - Right-click a session and choose **Add to \<project\>**, **Move to \<project\>** or **New project with this
     session…**.
   - Click **+** on the project's row, or **Session** in its header, to start a new session in it.

Click the project's row to open its board. Its header has these controls.

| Control | What it does |
|---|---|
| **…** (More) | Holds the coordination controls below and **Archive project**. Its icon takes the accent colour while coordination is on. |
| **Coordination** (in **…**) | Turns the shared card, thread and items on or off for its sessions. While it is off, the board does not offer the coordination panels (Thread, Brief, Loops, Work queue, Incidents, Known issues, Pinned notes) and a new project's page starts with Members and Repositories; panels already placed stay. |
| **Wake each other** (in **…**) | Lets a post to an idle member start its turn without asking you. Shown with **Coordination** on. |
| **Wake limit** (in **…**) | How many times an hour each session may be woken by the others before Cora asks you again: 3, 6, 12, 30 or no limit. The default is 6. Shown with **Wake each other** on. |
| **Cora may route** (in **…**) | Lets Cora's agent post to the project and open and assign its incidents without asking you each time. Off, it asks you with a card first. Shown with **Coordination** on. |
| **Session** | Starts a new session in the project. |
| **Resume all** | Resumes the project's ended sessions. Shown when it has any. |
| **Wrap up** | Ends its sessions and keeps a note of what each did. |
| **More › Archive project** | Takes the project out of the nav. **Resume a session** lists archived projects, where you bring one back or delete it. |

### The overview

A project's board opens on **Overview**, the first tab before its pages. It says where the whole project stands,
from what Cora already reads. No session is asked anything.

- **Four numbers:** sessions that need an answer, sessions working, branches not finished, branches settled.
- **Sessions**, in the order they need you: needing an answer, asked you something (longest wait first), working,
  resting with unfinished work, the rest, ended. Each row shows the question it asked or how its last reply began,
  and where its work stands in git. A session that asked something a yes answers has a **Yes** button. Click a row
  to go to the session.
- **Repositories**, one block per repository its sessions work in. Worktrees of one repository count as one. Each
  branch a session is on has a row: files uncommitted, commits not pushed, whether the main branch (or another
  checked-out branch) holds its work, which sessions are on it, and its last commit. Unfinished branches come first.

A branch is settled when nothing is uncommitted, nothing is unpushed, and its work is in the main branch or in
another checked-out branch. Git facts are local: Cora does not fetch. See
[Where a session stands](seeing-the-work.md#where-a-session-stands).

The pages after it hold the panels you arrange. A new project's board starts with four panels: **Crew**, **Work**, **Needs you** and **Conversation**. You can add
**Incidents**, **Known issues**, **Shared notes**, **Brief & decisions** and **Across repos**. See [Seeing the work](seeing-the-work.md) for how boards work.

## Members and roles

The **Crew** panel lists the project's sessions in one flat list. Each row shows the session's name, its role and a
**lead** chip when it has them, its state, and what it last said. Each row has two actions:

- **Reply** points the reply line at the bottom of the panel at that session.
- **Settings** opens what that session may do in the project.

| Setting | What it does |
|---|---|
| **Lead of the project** | Makes this session the lead, or removes it as lead. |
| **Hears** | **Nothing**, **Card** (the project card, not the thread) or **Everything** (the card, and what is new on each prompt). |
| **May post to the project** | Lets it post to the thread and change items. |
| **May be woken** | Lets a post addressed to it start its turn while it is idle. |
| **Role** | Free text, up to 40 characters, such as `triage` or `monitor`. Every member's card shows it. |
| **Take out of the project** | Removes the session from the project. The session carries on. |

A session added to a project with **Coordination** on starts with **Everything**, **May post to the project** and
**May be woken**. With **Coordination** off, the **Lead** line is hidden and **Settings** offers only **Take out of
the project**. A role is a label only. It gives the session no permissions and changes nothing about how it runs.

## The brief and decisions

Write the brief in the **Brief & decisions** panel. It holds up to 8,000 characters. Add a decision in the same
panel, or post one to the thread with the kind **Decision**. A change to either sends every member the card again.

## The thread

The **Conversation** panel shows the thread and lets you write to the project or to one session. Members use
`project_read`, `project_post` and `project_edit`.

| Kind | Use |
|---|---|
| `note` | A finding others may need. You can pin a note so it joins every member's card. |
| `change` | Something others depend on was altered. |
| `question` | Asked of a member or of you. Answer it with `re` set to its post ID. |
| `handoff` | One member's part is done and another's starts. |
| `decision` | Kept on the card under the decisions. |
| `report` | A steady stream, such as alerts, to the one member that handles them. It must name that member, and only that member hears it. |
| `direct` | A message to one member. |

A post is addressed with `to`: one or more members by session ID, or `user` for you. A post with no recipient is news
for every member on its next prompt. A writer changes or withdraws only its own posts. A withdrawn post stays in the
thread, struck through.

A handoff, question, report or direct message addressed to a member is delivered in full, in one of these ways:

- **The member is busy.** It gets the post when its turn ends. **Needs you** lists it under **Waiting for a busy
  session**.
- **The member is idle.** With **Wake each other** on, Cora starts its turn with the post. Otherwise you get a wake
  card: **Deliver now** or **Let it wait** in **Needs you**.
- **Cora cannot reach the member.** After ten minutes the sender is told the post was not delivered, and **Needs you**
  lists it under **Couldn't be delivered**. It stays waiting for the member's next prompt.

A note, change or decision never wakes a member. It reads them on its next prompt. A member with **May be woken** off
is never woken and reads every post on its next prompt. A post you write to a member is delivered as a turn from you,
with no wake card.

With **Wake each other** on, Cora goes back to asking you with a wake card when a session has reached the wake limit
for the hour, or when the same two sessions have woken each other four times in ten minutes. With **No wake limit**,
neither check applies.

## Items

Items are shared state. Members use `project_items`, `project_item`, `project_claim`, `project_annotate` and
`project_close`.

| Item | Fields | How it moves |
|---|---|---|
| Incident | Severity (`low`, `medium`, `high`, `critical`), owner, state (`open`, `working`, `waiting`), next step, link | A member claims it with `project_claim` only while nobody owns it, or the lead assigns it. Its owner updates its state and next step and closes it with a cause and a fix. |
| Known issue | Title, description, rule | A session proposes it. You approve it under **Proposed known issues** in **Needs you**, and it joins every member's card. Only you retire it. |
| Task | Rank, owner, state (`queued`, `building`, `review`, `testing`, `blocked`), description, next step, link | The queue runs in rank order, lowest first. The lead assigns it. A task is never claimed. Its owner moves its state, next step and link. The lead closes it as done with a one-line outcome. |

Anyone in the project can annotate an item. Its owner is told. A member that is assigned an item is told too.

The **Work** panel shows the task queue in rank order with each task's owner, state and link, and a **Done** view of
closed tasks with their outcomes. From it you open a task, move it up or down the queue, assign it and close it. The
**Incidents** panel lists open incidents, most urgent first. From it you open, assign, merge and close them, and read
the log of closed ones.

## The lead

Pick a lead in **Crew**, beside **Lead**, or with **Lead of the project** in a member's **Settings**. The lead is one
of the project's sessions. With a lead, only the lead and you open incidents and tasks, set an incident's severity,
owner and title, merge duplicate incidents, and rank, assign, describe and close tasks. With **No lead**, any member
opens an item and its opener runs it.

When the lead is taken out of the project, the project has no lead until you pick another.

## Needs you

The **Needs you** panel lists what waits on you, then what is only worth knowing.

| Group | What it holds |
|---|---|
| **Wakes** | Posts to an idle member that wait for **Deliver now** or **Let it wait**. |
| **Questions to you** | Open questions addressed to you, with a line to answer. |
| **Incidents nobody owns** | Open incidents without an owner, with **Assign to…**. |
| **Proposed known issues** | Known issues a session proposed, for you to approve. |
| **Couldn't be delivered** | Posts whose member Cora cannot reach. |
| **Waiting for a busy session** | Posts that are delivered when the member's turn ends. |
| **Open questions between them** | Questions between members that nobody has answered. |
| **Not heard yet** | Recent changes and decisions that some members have not heard. |

## Projects written by an older version

Earlier versions of Cora let a project carry a team: seats, groups, labels and routes. Teams are removed. A projects
file that an older version wrote loads whole, with its projects, posts and items:

- A post that a team's routes had refused shows as withdrawn.
- Work that had been offered to a group shows as a plain post with an item that nobody owns. The lead, or with no
  lead its opener, assigns it.
- Cora leaves the team folders under its data folder on disk: `team-plugins/`, `teams/` and `builder/`. It no longer
  loads them. You can delete them by hand.

## Limits and gotchas

- With **Coordination** off, members do not get the card and cannot post or change items.
- Wake counts are kept in memory. Restarting Cora resets them.
- The thread keeps its newest 500 posts. A post holds up to 4,000 characters, and a decision 400.
- A project keeps up to 1,000 items. Past that, the oldest closed items are dropped. An item keeps its newest 100
  notes.
- Tasks are not merged. Close a duplicate task with an outcome that says so.

## Related pages

- [Working with sessions](sessions.md)
- [Seeing the work](seeing-the-work.md)
- [Cora, the assistant](cora.md)
- [Integrations](integrations.md)
- [Reference](reference.md)

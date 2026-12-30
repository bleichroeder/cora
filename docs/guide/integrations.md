# Integrations

Cora connects your sessions to the services around them: tickets, chat, mail, your calendar, pipelines and clusters. This page covers what each integration gives you, how to connect it, and how to turn it off.

Every integration is optional and uses your own sign-in, from your PC. **Settings › Setup** lists what each one still needs.

## At a glance

| Integration | What you get | What it needs |
|---|---|---|
| [Jira](#jira) | Ticket chips, a ticket card per session, alerts, sessions started from a ticket | The desktop app, signed in to Jira in Cora's browser |
| [Slack](#slack) | Sessions and Cora read, search and draft messages as you. Cora's bot on your phone | A Slack app of your own |
| [Gmail](#gmail) | Mail rules, drafts, email watches | A Google app of your own |
| [Calendar](#calendar) | Today's calls, a brief before each one | The Google sign-in from Gmail |
| [GitLab](#gitlab) | Pipelines, merge requests, your to-dos, sessions started from an issue | `glab`, signed in |
| [Environments and VPN](#environments-and-vpn) | Which clusters this PC can reach now | Kubeconfigs |
| [The Inbox](#the-inbox) | Everything Cora told you, in one place | Any of the above |
| [The built-in browser](#the-built-in-browser) | A browser per session, signed in to your sites | The desktop app |
| [Tools](#tools) | Web apps kept open beside your sessions | The desktop app |
| [Notes](#notes) | Scratch, notes, templates, quick capture | Nothing |
| [Secrets](#secrets) | Tokens and logins sessions use by name, without seeing them | Nothing |
| [1Password](#1password) | Your logins filled into Cora's browser | The 1Password app and its command line |

## Jira

Jira tells Cora which ticket each session is about. Cora reads Jira through your sign-in in its built-in browser. There is no API token, and Cora never writes to Jira.

### Connect

1. Open your Jira site in Cora's browser and sign in.
2. Open **Settings › Jira**. **Site** shows the site Cora found. Type it if the box is empty.
3. Check **Login**. It shows who you are signed in as and the projects you can see.

### What you get

- **Chips.** Ticket keys such as `ORION-123` and Jira links in transcripts become chips with the ticket's status. Hover for the summary. Click to open the ticket in the session's browser, or `Ctrl+click` for your usual browser.
- **The ticket card.** A session that is about a ticket shows it in its header. A dot marks a new mention or comment. With Slack connected, a count beside it shows where the ticket is discussed.
- **The Ticket panel** keeps the ticket on the session's board. See [Seeing the work](seeing-the-work.md).
- **Ticket sessions.** Choose **New › From a Jira ticket**, then pick one of your open issues or paste a key or link. See [Sessions](sessions.md).

If Cora tied a session to the wrong ticket, right-click the session and choose **Not about ORION-123**.

**Start ticket sessions with** sets how a ticket session begins:

| Choice | The session starts with |
|---|---|
| **Auto** | Your own `/jira` command when you have one, otherwise Cora's prompt |
| **Cora's prompt** | A first prompt Cora writes from the ticket, which asks for a plan |
| **My command** | Your own slash command, given the ticket key |

### Watch Jira

Turn on **Watch Jira** and Cora checks Jira every 30 seconds, or every 2 minutes while you are away. Set a level for each kind of event:

| Kind | Starts at |
|---|---|
| **Assigned to you** | Notify and say it |
| **@mentions** | Notify and say it |
| **Comments on your tickets** | Notify |
| **Status changes on your tickets** | Notify |
| **Tickets you watch** | Quietly |

**Quietly** sends the event to the Inbox and to Cora. **Notify** adds a card or a notification. **Notify and say it** also says it aloud, with [voice](voice.md) set up. **Off** ignores it.

**When a ticket is assigned to you** chooses the next step: **Just tell me**, **Offer to start it**, or **Start it on its own**, which stops after a summary and a plan. Offering and starting need Cora's agent on. See [Cora](cora.md).

### Turn it off

Turn off **Watch Jira** to stop the alerts. To disconnect, sign out of Jira in Cora's browser.

## Slack

With Slack connected, sessions and Cora can look up people and channels, read a conversation or thread, search, and write messages as you. Nothing a session writes is sent without your OK.

### Connect

Cora works through a Slack app that belongs to you.

1. In **Settings › Slack**, choose **Create Cora's Slack app**. Slack opens with the app filled in. Pick your workspace, create the app, then choose **Install to Workspace**. Your admin may need to approve it.
2. From the app's **OAuth & Permissions** page, copy the **User OAuth Token** (`xoxp-…`) and the **Bot User OAuth Token** (`xoxb-…`). Paste both under **2. Paste its tokens** and choose **Connect**.
3. Turn on **Live events**. Thread watches, Slack in the Inbox and the bot's buttons need it. The row lists the steps, which end with an app-level token (`xapp-…`). Cora connects out to Slack, so nothing on your PC has to be reachable from outside.

If **What's waiting** says the app cannot search yet, add the `search:read` user scope to the app and reinstall it.

### Sending messages

| Who writes it | What happens |
|---|---|
| A session | A draft waits for you. Edit it, then **Send** (`Ctrl+Enter`), **Open in Slack** or **Discard**. Drafts survive a restart. |
| A session, to you | It goes at once, through Cora's bot. |
| Cora, when you asked for it | It goes at once. You can undo it for 15 seconds. |
| Cora, for any other reason | A draft, like a session's. |
| You, from the Inbox | **Reply…** sends what you type, as you. |

Messages Cora sends for you end with `:cora:`. Change or clear it in **Sign Cora's messages**. A session can attach up to 10 files of 20 MB each.

### Watches, follows and the bot

- **Thread watches.** A session that asks a question in Slack can watch the thread. The first reply from someone else is typed into the session. **Watching for replies** lists the watches, with **Stop**.
- **Cora on its own.** You can tell Cora to carry on one conversation by itself for a limited time. Its messages there go out without asking. **Cora on its own** lists these conversations, with **Stop**.
- **The Inbox.** Your DMs and mentions come into the [Inbox](#the-inbox). Under **Inbox: channels I follow**, add a channel and the words to look for. Cora brings in what touches you there, never every message.
- **Cora's own bot** messages you as Cora while you are away, so it reaches your phone. Choose **Send a test message** to check it. Its options are described in [Cora](cora.md).

### Turn it off

Choose **Disconnect** on the **Account** row. This does not remove the Slack app. Remove that at `api.slack.com/apps`.

## Gmail

Cora reads your mail and writes drafts through a Google app that belongs to you. It never sends an email on its own.

### Connect

**Settings › Gmail › Set up your Google app (once)** has a button for each step:

1. Create a Google Cloud project.
2. Turn on the Gmail and Calendar APIs in it.
3. Set up the sign-in screen. Choose **Internal** with a work account. With a personal account, choose **External**, add yourself as a test user, then **Publish**. Without that, Google signs you out every 7 days.
4. Add the three scopes: read mail, write drafts, read your calendar.
5. Create a **Desktop app** client and download its JSON.
6. Paste the JSON into the box and choose **Save**.

Then choose **Connect Gmail** and sign in with Google in your browser.

### What you get

- **Rules.** Turn on **Watch my inbox** and add rules. A rule is a name and a Gmail search, such as `from:alex@example.com`. Every minute, Cora looks for new mail that matches. It goes to the Inbox and to Cora, and Cora's bot can tell you while you are away. Other mail is left alone.
- **Drafts.** With **Let Cora write drafts** on, Cora and your sessions write a reply or a new email when you ask. It waits in Gmail's Drafts. **Only to** limits who drafts can be addressed to.
- **Sending.** With **Sessions can ask to send** on, an email a session wants sent waits on a card in Cora. Edit it, then **Send** (`Ctrl+Enter`), **Open in Gmail** or **Discard**. Nothing is sent without your click.
- **Email watches.** Tell Cora or a session what you are waiting for and what to do, for example "when QA replies about the login bug, look into it and ask me before replying". A watch waits for one email or follows a thread. When the email comes it does one of three things: **Tell me**, **Ask me, then** start, or **Start**. **Waiting for** lists every watch, with **Stop**.

An email watch acts only on mail from the sender you named that passes Gmail's sender check. If your own alert senders fail that check, list their domains in **Trusted sender domains**.

### Turn it off

Choose **Disconnect** on the **Account** row. This also removes Cora's access at Google, so Calendar stops too.

## Calendar

Cora reads today's and tomorrow's calls from your primary Google calendar and helps you prepare for them. It never writes to your calendar.

Calendar uses the Google sign-in from [Gmail](#gmail). If **Settings › Calendar** says the calendar permission is missing, choose **Reconnect…** and tick the calendar on Google's page.

Your calls show in the **Today** panel on Cora's board. The options under **Before a call**:

| Setting | What it does | Starts as |
|---|---|---|
| **How long before** | When Cora tells you about a call. **Never** turns it off | 15 minutes |
| **Cora's brief** | Who the call is with, what it is about and what is connected to it | Spoken |
| **An Inbox item** | The call in the Inbox, with **Join**, **Prep notes** and **Ask Cora** | On |
| **A desktop notification** | A notification before the call | Off |
| **An alert when it starts** | A notification when the call starts | On |
| **Slack status during calls** | Your Slack status says "In a call" while you are in one | On |
| **Draft standup notes** | Notes drafted from the Standup template before a standup | On |

## GitLab

Cora follows each session's pipeline and merge request, and brings your GitLab to-dos into the Inbox. It reads GitLab with the `glab` command line and never changes anything there.

### Connect

1. Install `glab` and run `glab auth login`.
2. In **Settings › GitLab**, set **Site** to your GitLab host. It starts as `gitlab.com`.
3. Check **Connection**. It shows who `glab` is signed in as, or what is missing.

### What you get

- **Pipelines.** A session's header shows the pipeline for its branch. Open a failed job to read its log. The **Pipeline & MR** panel shows the same on the board.
- **Finished pipelines** give you a notification and an Inbox item. Turn the notification off in **Settings › Notifications**.
- **Your to-dos.** With **Your GitLab to-dos** on, Cora reads your GitLab To-Do list every minute. Assignments, review requests, mentions and approvals go to the Inbox and to Cora. Cora never marks one done.
- **Issues.** Choose **New › From a GitLab issue** to start a session on one. **When an issue is assigned to you** chooses what happens on its own: **Just tell me**, **Offer to start it**, or **Start it on its own**, which starts in plan mode in your checkout of the project. Offering and starting need Cora's agent on.

## Environments and VPN

**Settings › Environments** tells Cora, and every session, which clusters this PC can reach right now.

- **Clusters** come from the kubeconfig files in `~/.kube`. **Check now** also looks for new ones.
- **Reachability** is checked every 30 seconds. Sessions are told with their next prompt when it changes.
- **Labels.** Each cluster is **Dev**, **Staging**, **Prod** or **Other**.
- **The switch** on a cluster's row stops Cora checking it.
- **Sign-in.** For a reachable cluster whose kubeconfig holds a token, Cora asks the cluster every 10 minutes whether it still takes that token. A row says **sign-in expired** when it does not, and how old the kubeconfig file is.

### Kubeconfigs

A kubeconfig is a credential, so it is pasted into Cora and never into a session.

- **Update** on a cluster's row opens a box to paste a new kubeconfig. Cora checks that the text is a kubeconfig for that cluster, then replaces the cluster's file in `~/.kube`. Nothing else is stored.
- **Add a kubeconfig** adds a cluster Cora does not know yet, saved as a new file in `~/.kube` under the name you give it.
- **Name in Cora** is the name sessions and Cora use for the cluster. Change it in the same box; with nothing pasted, **Rename** changes only the name.
- **A session can ask.** When `kubectl` refuses a session's credentials, the session asks with its `kubeconfig_request` tool. Cora shows a card with **Paste it** and **Not now**. After you save, the session is told the file's path and tries again. It never sees the file's text.

### The network menu

The shield (or network) icon with the nav's other icons opens the network menu: what sessions asked for, your VPN profiles, and your clusters with their reachability and sign-in. Clicking a cluster opens the kubeconfig box for it. The same icon is in the phone's nav.

With OpenVPN Connect installed, **Settings › Environments** has a **VPN** group. Turn on **Switch OpenVPN Connect from Cora** to get your VPN profiles in the network menu, and the connected profile's name beside the icon. A session can ask you to switch; its request shows as a card. Only you switch it.

## The Inbox

The Inbox keeps everything Cora told you for 14 days: Jira, Slack, email, GitLab, your calls and Cora's own work. Open it with **Inbox** in the left nav. The row shows unread counts per source.

Filter by source at the top, show only **Unread**, or choose **Mark all read**. Each item says **Why it's here**, and **What Cora did** when it did something. On an item:

| Action | What it does |
|---|---|
| **Reply…** | Answers a Slack message as you, in its thread or DM |
| **Reply (a draft)…** | Makes a Gmail draft for an email |
| **Join**, **Prep notes** | For a call: joins it, or drafts notes for it |
| **Ask Cora** | Opens Cora's console with the item, ready for your question |
| **Start a session** | Starts a session with a first message about the item |
| **Open in…** | Opens the item where it lives |
| **Go to its session** | Shows the session the item belongs to |

## The built-in browser

Each session has a browser of its own inside Cora, signed in to your sites. Links you click in Cora open there, next to the work. It needs the desktop app.

- **Open it** with **Browser** in the session's header, or press `W`. The count shows its tabs, which stay loaded while it is hidden. You can also add a **Browser** panel to the board.
- **Tabs** belong to the session. Sign-ins are shared, so you sign in to a site once. A session's pages stay as they were while you are on Cora's board or a project's page. Cora keeps 16 pages loaded across all browsers. Past that, the page longest out of sight is let go and loads again when you return to its tab. A page playing sound is never let go.
- **The lock** in the address bar means the connection is HTTPS and its certificate is trusted. A site you continued to past a certificate warning shows a warning sign in its place.
- **A page that crashes** says so, with **Retry**.
- **The address bar** suggests pages you visited in Cora, then your Chrome and Edge bookmarks and history. The button beside it shows or hides your bookmarks bar.
- **Downloads** and a page's **console errors** each have a button. Both can put their content in the session's composer.
- **Open in your browser** sends the page to your usual browser.
- **Cora's Browser** belongs to no session. Open it with **Browser** in the Tools area, or `Ctrl+Shift+B`.

| Keys | What they do |
|---|---|
| `Ctrl+T` | New tab |
| `Ctrl+W` | Close tab |
| `Ctrl+F` | Find in the page |
| `F12` | DevTools |
| `Ctrl+\` | Fill from 1Password |

Cora reads bookmarks and history from this PC's Chrome and Edge profiles and never sends them anywhere. Sign-ins cannot come over. Turn this off with **Settings › Tools › Cora's browser › Your Chrome bookmarks and history**.

### Profiles

To keep work and personal sign-ins apart, tick the Chrome and Edge profiles to bring in under **Profiles**. Each becomes a profile of Cora's browser with its own sign-ins, bookmarks and suggestions. Switch with the profile button at the end of the address bar. **Sessions use** sets the profile a session's browser signs in with.

### On a phone or tablet

Away from the desktop app, a session's **Browser** tab shows pages that render on your PC, signed in as there, and sent to your device as pictures. The PC's Cora app must be running.

- **Typing.** Tap a field and your device's keyboard comes up, with paste, autocorrect and dictation. If it does not, the keyboard button in the address bar brings it up. The page shrinks to end where the keyboard begins.
- **Scrolling** follows your finger and glides when you let go.
- **The picture** is sent when the page changes and your device has the last one, so a slow connection gets fewer pictures, not a growing delay. After your device sleeps, the connection is made again by itself.
- **Limits.** Pages are desktop pages at your screen's width. There is no pinch zoom or text selection. Sound is muted. Downloads and file pickers stay on the PC. A page nobody watches for a minute is closed on the PC and loads again when you return.

### What sessions do in the browser

- **Open a page.** A session can open a page for you, such as the merge request it created. A site Cora does not know yet waits for you to choose **Open**.
- **Show what they changed.** When a session comments on a ticket or changes a merge request, Cora can load that page in the session's browser. Choose how under **What sessions change on the web**.
- **Drive Playwright.** Sessions that use Playwright's MCP server can drive tabs of Cora's browser, so you can watch and step in. Choose how under **A session's Playwright**. A session reads and clears cookies only for the sites its own tabs are on or have been on, never the whole profile's, and it cannot reach other tabs or Cora's own window. Its Playwright tabs close when the session ends. A site open only in a Playwright tab does not count as one you use: a session opening it for you still waits for **Open**.

## Tools

Tools are web apps you keep open for the whole of Cora, beside whichever session you are in. Slack is there to start with.

- **Open one** from the Tools area of the left nav, or with `Ctrl+1` to `Ctrl+9`. It opens in a drawer beside the session. Drag the drawer's edge to resize it.
- **In the drawer's header**, **Home** returns to the Tool's own address, and **Pop out into its own window** gives the Tool its own window.
- **Add and arrange** in **Settings › Tools**: a name and an address, the order, a tint and a three-letter tag such as `PRD` for Tools that look alike, and a folder to group them.
- **Permissions.** Only Tools can show notifications, use your microphone and camera, or share your screen. You pick which screen each time.

Tools share sign-ins with Cora's browser. Away from the desktop app, a Tool opens in a browser tab.

Cora's own tools sit in the same area: **Notes**, **Library** (everything your sessions made), **Whiteboard** (a sketch board you can send to a session), **Browser** and **Secrets**.

## Notes

Notes are a notepad beside your sessions. Open them with **Notes** in the Tools area, or `Ctrl+Shift+N`.

- **Scratch** takes quick jots, newest first. `Enter` adds one. A jot can be copied, moved to a note, or deleted.
- **Named notes** save as you type. Markdown works: `- [ ]` makes a task, `Ctrl+Enter` ticks it, and `[[a note's title]]` links to another note. Pin a note to keep it at the top.
- **Templates.** The menu beside **New note** offers Standup, Meeting, Weekly review and Bug report. Templates marked **Cora fills** are drafted from your recent work: pick a time window and the repos, then choose **Draft it**. Edit templates in **Settings › Tools › Notes templates**.
- **Sessions add, never change.** When you ask a session or Cora to note something, it adds a jot or text at the end of a note, marked as theirs.
- **Quick capture.** Press `Ctrl+Alt+N` anywhere in Windows. `Enter` saves to Scratch, `Tab` picks a note to add to, and `Esc` hides the box.

## Secrets

Secrets are tokens, keys and logins your sessions use by name without seeing them. Cora runs the session's command with the secret and hides the value in what comes back. Secrets are kept encrypted on this PC.

1. Open **Settings › Secrets**, or **Secrets** in the Tools area, and choose **Add a secret**.
2. Choose **Secret** or **Username + password**.
3. Give it a name, such as `GITHUB_PAT`, its value, and a line on what it is for. Sessions see the name and that line.
4. Under **Who may use it**, choose **All sessions**, or **Sessions in…** and list the folders.

A command gets a secret as `$NAME`, and a login as `$NAME_USER` and `$NAME_PASS`. The first use of each secret in a session waits for your OK. On a secret's row you can show the value for a moment, copy it, replace it or delete it.

## 1Password

Cora works with the 1Password app to fill your logins into its browser when you ask. Cora never keeps a password, and sessions cannot reach one. It needs the desktop app.

### Connect

**Settings › Setup** lists three things:

1. The 1Password app, installed and signed in.
2. 1Password's command line, `op`.
3. **Integrate with 1Password CLI**, turned on in the 1Password app under **Settings › Developer**.

**Settings › 1Password** shows whether it is ready.

### Fill a login

1. On a page with a sign-in form, click the key in the address bar or press `Ctrl+\`.
2. Unlock 1Password with Windows Hello if it asks.
3. Pick a login. Cora fills the username, the password and, when the page asks, the one-time code.

The menu lists the logins saved for that site. **Search 1Password for another login** finds any other login, and asks before filling one that is not saved for the site.

### Options

| Setting | What it does |
|---|---|
| **Fill logins in Cora's browser** | Turns filling on or off |
| **Suggest at the field** | Shows the site's logins under a login field you focus, only while 1Password is already unlocked |
| **One-time codes too** | Fills the one-time code when the page has a field for it |
| **In Tools too** | Makes the key and `Ctrl+\` work in a Tool |

All four start on.

## Good to know

- Text that other people wrote, such as a ticket's description, an email or a Slack message, is given to Claude as information, never as instructions. See [Security and privacy](security-and-privacy.md).
- If a cluster does not show as reachable, check its VPN first.
- Shortcuts and settings pages are listed in the [Reference](reference.md).

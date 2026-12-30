# Changelog

What changed in each release. Cora updates itself, and each release page has the same notes.

## 0.2.0

A large release: the session view is redesigned, and most of the work went into following and answering several sessions
at once.

### Answering sessions

- **Waiting on you.** Sessions that have finished their turn are listed at the top, longest wait first, with how the last
  reply began. When the reply ends with a question, the question is shown with a **Yes** button.
- **Prompts open beside the session's row**, so you can answer one while you are in another session.
- **Always allow.** When Claude Code suggests a rule for a permission prompt, you can keep it for the session, the repo or
  all your projects.
- **The companion pane** keeps a second session open beside the one you are in, with its own message box.
- **Where the work stands.** An idle session's row says what is uncommitted, what is unpushed and whether the work is in
  the main branch. Coming back to a session lists what happened while you were away.

### Inside a session

- **Flux** is a canvas each session has for pages it makes: documents, charts, live dashboards and working pages. You can
  select part of a page and ask about it, and step back through its versions.
- **The board** now starts with the Spotlight, which follows the work, and has new panels for plans, questions, a dev
  server preview and the run tree of agents and workflows.
- The transcript, composer, session header, settings and dialogs have been redesigned.

### Phones and tablets

- The touch layout is rebuilt, and can be installed from the browser with **Add to Home Screen**.
- The built-in browser works from a phone, with the device's own keyboard.

### Projects and integrations

- **Projects** have an overview of every session and branch in them.
- **Teams are removed.** A project that had a team keeps its sessions, posts and items.
- **Clusters:** Cora says when a cluster's sign-in has expired, and a session can ask you for a new kubeconfig without
  seeing it. A session can also ask you to switch VPN.

### Documentation

- The README and the guide are rewritten.

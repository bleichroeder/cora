# Cora's design language

The rules the UI follows, and the tokens that carry them. The tokens live in `packages/client/src/design.css`, which
loads first. `styles.css` and `touch.css` load next, then each component's own CSS.

## Principles

- **Calm.** Colour means something or it is not there. One signal per fact: a session's state shows in one place, not
  as a dot and a border and a badge.
- **The board is the stage.** The session's board takes the middle. The transcript, terminal and cards sit beside it.
- **Rows, not cards.** Lists are rows of one height with no box. Boxes are for things you act on.
- **Nothing moves on its own.** Order is yours. State shows in place.
- **Less, findable.** Show what you look at. The rest is a hover, a tap or the detail view away.
- **Every hover has a touch path.** What appears on hover is also reachable by tap and by keyboard focus.

## Surfaces and ink

| Token | Graphite value | Use |
|---|---|---|
| `--bg` | `#09090b` | the page, and the board behind its panels |
| `--nav` | `#0f0f12` | the nav, panels, bars |
| `--raise` | `#16161a` | buttons, cards, inputs |
| `--raise2` | `#1d1d22` | a control's fill, and the selected item |
| `--raise3` | `--raise2` with 7% ink | a control under the pointer |
| `--hair`, `--hair2` | white at 6% and 9.5% | dividers, and the outline of what you type in or that floats |
| `--ink` to `--ink4` | `#e6ebf2` `#a4afbf` `#8b96a8` `#788396` | text: primary, secondary, tertiary, labels |

Use the tokens, never a literal dark hex. A scheme changes all of them at once.

## Schemes

A scheme replaces the surfaces and hairlines and nothing else. Graphite is the default and sets no attribute. The
others set `data-scheme` on the root: Midnight, Black, Slate, Plum, Forest and Ember. Their names and descriptions are
in `packages/shared/src/brand.ts`, and `applyScheme` in `lib/coraColor.ts` applies the choice. Ink, the colours that
carry meaning and the accent stay the same in every scheme.

## Colours that mean something

| Token | Value | Means |
|---|---|---|
| `--work` | `#3fb950` | working, passed |
| `--need` | `#f85149` | needs you, failed |
| `--think` | `#d29922` | thinking, a warning |
| `--run` | `#60a5fa` | running, in progress |

Each has a light shade for words on its own tint (`--work-hi`, `--need-hi`, `--think-hi`, `--run-hi`), and there are
two quiet greys for dots and solid edges (`--mute`, `--edge`). A part does not write its own tint.

These four are for state only. A button is never green because it is the main one.

## The accent

`--cora` is the colour the user picks for Cora (18 presets or a custom one). It is the accent everywhere:

| Token | Use |
|---|---|
| `--accent` | the colour itself: Cora's eye, a pane's tab underline |
| `--accent-solid` | the fill of the one main button a surface has, with white words |
| `--accent-bg` | the fill of what is switched on |
| `--accent-ring` | the focus ring |

Two rules keep it from spreading:

- **Selected among siblings is neutral.** A segment, a row or a page tab that is the chosen one takes
  `background: var(--raise2)` and no outline.
- **The accent is for what is on, and for the one main action.** A toggle that is on, a `.btn.on`, and the primary
  button (`.btn.allow`).

## Shape, space, type and motion

| Tokens | Values |
|---|---|
| `--r-1` to `--r-4`, `--r-pill` | 4, 6, 8, 10px, and 999px for pills |
| `--sp-1` to `--sp-6` | 4, 8, 12, 16, 24, 32px |
| `--fs-meta`, `--fs-label`, `--fs-ui`, `--fs-read`, `--fs-title`, `--fs-page` | 11, 12, 13, 14, 16, 20px |
| `--dur-1` to `--dur-3` | 120, 200, 320ms |

- **Inter** (`--ui`) for words, labels, states, times and counts. **JetBrains Mono** (`--code`) only for what is
  code: paths, commands, keys, diffs, branch names, addresses and secrets' names. Both are bundled.
- Numbers are tabular everywhere, so a count or a time that updates does not shift its row.
- Three weights: 400 for text, 500 for labels and controls, 600 for titles. Text at 12px or smaller is never 600.
- No text is smaller than 11px.
- **Fill, not outline.** A button, chip, tile, key hint or chosen row is a fill with no line around it. A tinted box
  has no tinted line as well. A filled card has no hairline. An outline is for what you type in (inputs, a segmented
  control's track) and for what floats over the page (dialogs, menus, popovers).
- Surfaces are flat: no coloured glow and no decorative gradient. Light belongs to Cora's orb and the
  lock screen. A pulse that asks for you is the one glow that moves, and it is in its animation only.
- Section labels are in the UI face, sentence case, in `--ink3`. No uppercase tracking, and Cora's name is set as a
  word like any other.

## Components

- **Button.** `--r-2`, a `--raise2` fill, `--raise3` under the pointer. Ghost buttons have no fill until then. One
  solid primary per surface.
- **Row.** A leading tile in the item's colour, a name and a line of context, meta aligned right. State sits on the
  tile's corner.
- **Panel.** `--nav`, `--r-4`, no outline: one flat surface with `--raise` cards on it. A header row of one height
  with its actions on the right.
- **Close on a phone.** At the top left of anything that takes the screen. The top right belongs to the system on
  some phones.
- **What is out of sight in a list.** A chip in a strip of its own on the list's edge. It never floats over a row.
- **Card that asks.** A `--need` outline, the question, then its actions with the primary first.
- **Select.** The app's own chevron and the UI face. Never the system's.
- **Status glyphs.** One per fact: a spinning ring for running, a filled dot for passed or failed.

## Touch

On a device with no hover, `touch.css` shows what a hover would reveal. It is generated: `scripts/design/touch.py`
reads every hover rule in the client's CSS and fails its check if one has no decided touch path. Run
`python scripts/design/touch.py --write --check` after adding a hover rule.

## Adding UI

1. Use the tokens. If a value is missing, add a token before adding a literal.
2. Follow the selection rule and the accent rule above.
3. Give every hover a touch path and a keyboard path.
4. Check it in two schemes and at phone width.

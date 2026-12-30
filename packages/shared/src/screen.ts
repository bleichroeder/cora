// (the box's top rule may carry a label near its end: the session's name, "──── cora-99c0 ─")
const RULE = /^[─━]{8,}(?: \S.*? [─━]+)?$/;
// (a dialog may be drawn in a box: its side border comes first)
const OPTION = /^[\s│┃|]*[❯›]\s*\d+\.\s+\S/u;
// a dialog whose options have no numbers ("❯ No, exit" / "  Yes, I trust this folder"), told by its footer
const PLAIN_OPTION = /^[\s│┃|]*[❯›]\s+\S/u;
// "Adding a new directory": "To add it, press ↓ to Yes, then Enter … · esc to exit"
const CONFIRM_FOOTER = /Enter to confirm|Esc to cancel|[Ee]sc to exit/;

/**
 * Answers drawn without numbers, one of them marked ("    Yes, publish" / "  > No"): the block of lines ending at row
 * `end` whose words all start in the same column, exactly one of them behind a marker (❯, ›, or a plain > where the
 * terminal has no better). Two to six of them: fewer isn't a choice, more is prose.
 */
type PlainBlock = { start: number; end: number; on: number; labels: string[] };
const PLAIN_LINE = /^([\s│┃|]*)(?:([❯›>])(\s+))?(\S.*?)\s*[│┃|]?\s*$/u;
function plainBlock(lines: string[], end: number): PlainBlock | null {
  const read = (i: number) => {
    const m = PLAIN_LINE.exec(lines[i] ?? '');
    return m ? { col: m[1].length + (m[2] ? 1 + m[3].length : 0), marked: !!m[2], label: m[4] } : null;
  };
  const last = read(end);
  if (!last) return null;
  const rows = [last];
  let start = end;
  while (start > 0 && rows.length < 7) {
    const r = read(start - 1);
    if (!r || r.col !== last.col || RULE.test((lines[start - 1] ?? '').trim())) break;
    rows.unshift(r);
    start--;
  }
  if (rows.length < 2 || rows.length > 6 || rows.filter((r) => r.marked).length !== 1) return null;
  // (the prompt line of the input box, right under a rule, is your text)
  if (start > 0 && rows[0].marked && RULE.test(lines[start - 1].trim())) return null;
  return { start, end, on: rows.findIndex((r) => r.marked), labels: rows.map((r) => r.label.slice(0, 160)) };
}
/**
 * A choice whose answers have no numbers, if one is up: with a confirm footer, the answers above it; with none (a
 * tool's own confirmation, "Publish … to …?"), the answers at the very bottom of a screen that has no input box.
 */
function plainChoice(lines: string[]): PlainBlock | null {
  let end = lines.length - 1;
  while (end >= 0 && !lines[end].trim()) end--;
  if (end < 1) return null;
  if (CONFIRM_FOOTER.test(lines[end])) {
    let e = end - 1;
    while (e >= 0 && !lines[e].trim()) e--;
    return e >= 1 ? plainBlock(lines, e) : null;
  }
  return inputBox(lines) ? null : plainBlock(lines, end);
}

/** Where a choice would be drawn: from the second-to-last full-width rule down, or the last rows when there are none. */
function choiceRegion(lines: string[]): { start: number; end: number } | null {
  let end = lines.length - 1;
  while (end >= 0 && !lines[end].trim()) end--;
  if (end < 0) return null;
  const rules: number[] = [];
  for (let i = 0; i <= end; i++) if (RULE.test(lines[i].trim())) rules.push(i);
  return { start: rules.length >= 2 ? rules[rules.length - 2] : Math.max(0, end - 11), end };
}

/**
 * Is Claude Code showing a choice (a permission prompt, a question, a picker such as /model)? Its highlighted option
 * ("❯ 1. Yes") is then in the input area at the bottom: from the second-to-last full-width rule down, or the last
 * rows when there are no rules. Text typed there would pick options and its Enter would confirm one, so the
 * dashboard doesn't send prompts then. The prompt line itself (right under a rule) is your text, even "❯ 1. fix it".
 */
export function choiceOpen(lines: string[]): boolean {
  const r = choiceRegion(lines);
  if (!r) return false;
  const { start, end } = r;
  const footer = lines.slice(start, end + 1).some((l) => CONFIRM_FOOTER.test(l));
  for (let i = start; i <= end; i++) {
    if (i > 0 && RULE.test(lines[i - 1].trim())) continue;
    if (OPTION.test(lines[i]) || (footer && PLAIN_OPTION.test(lines[i]))) return true;
  }
  return !!plainChoice(lines);
}

/**
 * A choice on screen, as Cora shows it when nothing else told her of it: what it says, and its answers. An answer with
 * a number (`n`) is picked by that key; one without (`n` 0) by moving the mark to it and confirming. `on`: the one
 * marked now.
 */
export type ScreenChoice = { text: string[]; options: Array<{ n: number; label: string; on?: true }> };
const NUMBERED = /^[\s│┃|]*([❯›])?\s*(\d)\.\s+(\S.*?)\s*[│┃|]?\s*$/u;
const unboxed = (l: string) => l.replace(/^[\s│┃|╭╰┌└]+/u, '').replace(/[\s│┃|╮╯┐┘]+$/u, '');
/** The most of what it asks that's kept (a long one keeps its end: the question is last). */
const ASK_LINES = 28;

/**
 * The choice Claude Code is showing (see `choiceOpen`), read off the screen: the lines above its answers (what it
 * asks: the tool, the command, the question) and its answers, numbered or not.
 */
export function choiceShown(lines: string[]): ScreenChoice | null {
  const r = choiceOpen(lines) ? choiceRegion(lines) : null;
  if (!r) return null;
  let options: ScreenChoice['options'] = [];
  let first = -1;
  for (let i = r.start; i <= r.end; i++) {
    if (i > 0 && RULE.test(lines[i - 1].trim())) continue;
    const m = NUMBERED.exec(lines[i]);
    if (!m || options.some((o) => o.n === Number(m[2]))) continue;
    if (first < 0) first = i;
    options.push({ n: Number(m[2]), label: m[3].slice(0, 160), ...(m[1] ? { on: true as const } : {}) });
  }
  if (first < 0) {
    const plain = plainChoice(lines);
    if (plain) {
      first = plain.start;
      options = plain.labels.map((label, i) => ({ n: 0, label, ...(i === plain.on ? { on: true as const } : {}) }));
    }
  }
  const until = first < 0 ? r.end + 1 : first;
  // what it asks: under the nearest rule (or box edge) above the answers, wherever on the screen that is
  let from = Math.max(0, until - ASK_LINES);
  for (let i = from; i < until; i++) if (RULE.test(lines[i].trim()) || /^[\s]*[╭┌][─━]+/u.test(lines[i])) from = i + 1;
  const text = lines
    .slice(from, until)
    .map(unboxed)
    .filter((l, i, a) => l || (i > 0 && a[i - 1]))
    .slice(-ASK_LINES)
    .map((l) => l.slice(0, 240));
  while (text.length && !text[text.length - 1]) text.pop();
  return { text, options };
}

/**
 * Claude Code's "do you trust this folder?" question (its first start in a new folder or repo), or its "Adding a new
 * directory" one (an --add-dir folder not trusted yet). Its highlighted answer is "No, exit" ("No, start without it"),
 * so anything typed with an Enter would end the session (or drop the folder).
 */
export function trustQuestion(lines: string[]): boolean {
  return choiceOpen(lines) && lines.some((l) => /Is this a project you created or one you trust|Is this a directory you created or one you trust|Do you trust the files in this folder|Yes, I trust this folder|Yes, add it|Yes, proceed/i.test(l));
}

/** The option highlighted in a choice on screen (its text, without the marker or number), if any. */
export function highlightedOption(lines: string[]): string | null {
  for (let i = lines.length - 1; i >= 0; i--) {
    const m = /^[\s│┃|]*[❯›]\s*(?:\d+\.\s+)?(.+?)\s*[│┃|]?\s*$/u.exec(lines[i]);
    if (m && !(i > 0 && RULE.test(lines[i - 1].trim()))) return m[1];
  }
  return null;
}

/** The most lines an input box (a draft of several lines) spans between its two rules. */
const BOX_MAX = 12;

/**
 * Claude Code's input box, if it's on screen: a line starting with ❯ or > right under a full-width rule, with the box's
 * closing rule a few lines below. Any such box counts, not only the one under the second-to-last rule (a band of its
 * own below the box, another pair of rules, once hid it). Rows are screen rows (top = the first rule's).
 */
export function inputBox(lines: string[]): { top: number; bottom: number } | null {
  const rules: number[] = [];
  lines.forEach((l, i) => RULE.test(l.trim()) && rules.push(i));
  for (let k = 0; k + 1 < rules.length; k++) {
    const [top, bottom] = [rules[k], rules[k + 1]];
    if (bottom - top >= 2 && bottom - top <= BOX_MAX + 1 && /^\s*[❯>]/u.test(lines[top + 1] ?? '')) return { top, bottom };
  }
  return null;
}

/**
 * What's written in Claude Code's input box (its draft), or null when no box is on screen: the box's lines without the
 * prompt mark and the indent that continues it, one row a line (a draft wider than the screen wraps onto rows of its
 * own, so compare it with its spacing ignored); empty is ''.
 */
export function inputBoxText(lines: string[]): string | null {
  const box = inputBox(lines);
  if (!box) return null;
  const rows = lines.slice(box.top + 1, box.bottom).map((l, i) => (i === 0 ? l.replace(/^\s*[❯>]\s?/u, '') : l.replace(/^\s{0,2}/, '')).trimEnd());
  return rows.join('\n').trim();
}

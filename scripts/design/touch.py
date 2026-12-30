"""Design v2, rule 6: nothing hover-only is the only path.

Finds every CSS rule that shows a child only while something is hovered, and checks that packages/client/src/touch.css
gives it a touch path (shown at rest where there is no hover) and a keyboard path (shown while focus is inside).

    python scripts/design/touch.py           list the hover-revealed controls and say which have no line in touch.css
    python scripts/design/touch.py --check   the same, exit 1 if any is missing (for a stage's checks)
    python scripts/design/touch.py --write   rewrite touch.css's two generated parts from the hover rules as they are

Cards that open on hover (the pipeline's, the deploy's, the header's meter and name) are not shown at rest: each has
its own tap path in its component, and is listed in CARDS.

A hover that swaps one thing for another (the row's time gives way to its star) is not a plain reveal: showing the
control at rest would draw it over what it replaces. Each is decided by hand in SWAPS: 'beside' (both fit, both
show; touch.css's hand-written part makes the room where needed) or 'menu' (the control stays hidden at rest: its
action is in the row's own menu). A swap the script has not been told about fails the check.

Controls hidden with :not(:hover) are found too (NOT_HOVER says what showing them takes; TAPS names those with a tap path of
their own; GAPS lists what has no touch path yet, so it stays visible in every run).
"""
import glob, re, sys

SRC = 'packages/client/src'
CARDS = {'.pl-head:hover .pl-card', '.dp-head:hover .dp-card', '.fh-meter:hover .fh-card', '.fh-name:hover .fh-card'}
DECOR = {'.live-board .bd-grid:hover .bd-meet::after'}
SWAPS = {
    '.ses:hover .ses-x': 'menu',  # its state word stays; ending or removing a session is in its menu (long-press)
    '.ses:hover .ses-fl': 'beside',  # the flag has its own place in the row
    '.ses.dismissed:hover .ses-word': 'beside',  # the word itself, shown again
    '.lib-r:hover .lib-star': 'beside',  # the time moves over for it (touch.css, by hand)
    '.wt-row:hover .wt-acts': 'beside',  # its state chip and its actions both, in the row's flow
    '.em-row:hover .em-show': 'beside',
}
# hidden unless hovered: the declaration that shows it at rest
NOT_HOVER = {'.td-hero:not(:hover) .td-hov': 'visibility: visible;'}
GAPS = {}  # nothing known to be without a touch path
# hidden unless hovered, with a tap path of its own in its component
TAPS = {'.td-row:not(:hover):not(.open) .td-hov': "a call's row in Today: a tap on the row opens its actions (TodayPanel.tsx)"}


def rules():
    for f in sorted(glob.glob(f'{SRC}/**/*.css', recursive=True)):
        if f.replace('\\', '/').endswith('/touch.css'):
            continue
        s = re.sub(r'/\*.*?\*/', '', open(f, encoding='utf-8').read(), flags=re.S)
        for m in re.finditer(r'([^{}@;]+)\{([^{}]*)\}', s):
            for part in ' '.join(m.group(1).split()).split(','):
                yield f.replace('\\', '/'), part.strip(), ' '.join(m.group(2).split())


HIDES = re.compile(r'(?:^|;|\s)(?:display\s*:\s*none|visibility\s*:\s*hidden|opacity\s*:\s*0)\s*(?:;|$)')


def swaps():
    # hovered things under which something is hidden while something else is shown
    hid = {re.match(r'(.*?:hover(?::not\([^)]*\))*)', sel).group(1) for _, sel, body in rules() if re.search(r':hover[^ >+~]*[ >+~]+\S', sel) and HIDES.search(body)}
    return {sel for _, sel, _ in reveals() if re.match(r'(.*?:hover(?::not\([^)]*\))*)', sel).group(1) in hid}


def not_hover():
    return [(f, sel) for f, sel, body in rules() if re.search(r':not\(:hover\)[^ >+~]*[ >+~]+\S', sel) and HIDES.search(body)]


def reveals():
    for f in sorted(glob.glob(f'{SRC}/**/*.css', recursive=True)):
        if f.replace('\\', '/').endswith('/touch.css'):
            continue
        s = re.sub(r'/\*.*?\*/', '', open(f, encoding='utf-8').read(), flags=re.S)
        for m in re.finditer(r'([^{}@;]+)\{([^{}]*)\}', s):
            d = re.search(r'(opacity|display|visibility)\s*:\s*([^;]+)', m.group(2))
            if not d or d.group(2).strip() in ('0', 'none', 'hidden'):
                continue
            for part in ' '.join(m.group(1).split()).split(','):
                part = part.strip()
                if re.search(r':hover[^ >+~]*[ >+~]+\S', part):
                    yield f.replace('\\', '/'), part, ' '.join(m.group(2).split())


def parts(sel):
    return re.match(r'(.*?):hover((?::not\([^)]*\))*)(.*)$', sel).groups()


def at_rest(sel):
    pre, chain, rest = parts(sel)
    # (:root: one step more specific than the control's own rule, wherever its stylesheet lands in the page: a
    # lazily loaded panel's comes after this one)
    return f':root {pre}{chain}{rest}'


if '--write' in sys.argv:
    # the whole of each hover rule (a control may also widen or move as it appears), at rest and under keyboard focus
    old = open(f'{SRC}/touch.css', encoding='utf-8').read()
    head, tail = old[: old.index('@media (hover: none) {')], old[old.index('  /* the pipeline'):]
    tail = tail[: tail.index('\n}\n') + 3]
    # (not the hover's own colours: a control shown at rest is quiet until it is touched)
    quiet = lambda body: ' '.join(d.strip() + ';' for d in body.split(';') if d.strip() and not re.match(r'(color|background)', d.strip()))
    rows = [(sel, quiet(body)) for _, sel, body in reveals() if sel not in CARDS]
    rest = [(sel, body) for sel, body in rows if sel not in DECOR and SWAPS.get(sel) != 'menu']
    touch = [f'  {at_rest(sel)} {{ {body} }}' for sel, body in rest] + [f"  :root {sel.replace(':not(:hover)', '')} {{ {decl} }}" for sel, decl in NOT_HOVER.items()]
    # (the row itself may be what holds the focus, or something inside it)
    kb = [':root {0}{1}:focus-visible{2}, :root {0}{1}:has(:focus-visible){2} {{ {3} }}'.format(*parts(sel), body) for sel, body in rows if '::' not in parts(sel)[2]]
    kb += [':root {0}:focus-within{1} {{ {2} }}'.format(*sel.split(':not(:hover)'), 'visibility: visible; display: flex;') for sel in list(NOT_HOVER) + list(GAPS) + [t.replace(':not(.open)', '') for t in TAPS]]
    open(f'{SRC}/touch.css', 'w', encoding='utf-8', newline='\n').write(head + '@media (hover: none) {\n' + '\n'.join(touch) + '\n' + tail + '\n' + '\n'.join(kb) + '\n')


touch = open(f'{SRC}/touch.css', encoding='utf-8').read()
missing = 0
sw = swaps()
for f, sel, _ in reveals():
    if sel in sw and sel not in SWAPS:
        kind = 'MISSING'  # a swap nobody decided
    else:
        kind = 'card' if sel in CARDS else 'decor' if sel in DECOR else 'menu' if SWAPS.get(sel) == 'menu' else 'ok' if f'  {at_rest(sel)} {{' in touch else 'MISSING'
    missing += kind == 'MISSING'
    print(f'{kind:8}{sel}   ({f[len(SRC) + 1:]})')
for f, sel in not_hover():
    kind = 'ok' if sel in NOT_HOVER else 'tap' if sel in TAPS else 'gap' if sel in GAPS else 'ok' if 'pointer-events' in sel or sel.endswith('.cb-corner') else 'MISSING'
    missing += kind == 'MISSING'
    print(f'{kind:8}{sel}   ({f[len(SRC) + 1:]}){"   " + GAPS[sel] if sel in GAPS else ""}')
print(f'{missing} without a touch path')
sys.exit(1 if missing and '--check' in sys.argv else 0)

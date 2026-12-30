"""Design language v2, stage 2: type you can read. Rewrites packages/client/src/**/*.css in three passes, each run on
its own so each is its own commit:

  ink     text in the first generation's slate greys takes the ink scale (only `color:`; borders and fills stay)
  floor   no type under 11px
  labels  the small spaced capitals (mono, 9 to 11px, uppercase, tracked) become sentence-case labels: 12px semibold
          in the UI face, no tracking. Only where one rule holds the whole pattern.

  python scripts/design/stage2.py ink|floor|labels [--dry]

Left alone: comments, strings, url(), custom property definitions, the lock page's and the meme panel's own type.
"""
import glob, re, sys

SRC = 'packages/client/src'
SKIP = {'components/board/memes.css'}
INK = {'#e2e8f0': 'ink', '#f1f5f9': 'ink', '#94a3b8': 'ink2', '#64748b': 'ink3', '#475569': 'ink4', '#334155': 'ink4'}
FLOOR, LABEL = 11.0, '600 12px var(--ui)'
SIZE = re.compile(r'(?<![\w.-])(\d+(?:\.\d+)?)px')


def protected(css):
    spans = [m.span() for m in re.finditer(r'/\*.*?\*/|"(?:\\.|[^"\\])*"|\'(?:\\.|[^\'\\])*\'|url\([^)]*\)', css, re.S)]
    return spans + [m.span() for m in re.finditer(r'--[\w-]+\s*:[^;{}]*', css)]


def decls(css):
    """Each declaration of a font or colour property outside the protected spans: (start, end, property, value)."""
    spans = protected(css)
    for m in re.finditer(r'(?<![\w-])(font|font-size|color|letter-spacing|text-transform)\s*:\s*([^;{}]+)', css):
        if not any(a <= m.start() < b for a, b in spans):
            yield m


def ink(css):
    n = 0
    def sub(m):
        nonlocal n
        if m.group(1) != 'color':
            return m.group(0)
        v = m.group(2).strip().lower()
        name = INK.get(v) or ('ink3' if v == 'var(--dim)' else 'ink' if v == 'var(--bright)' else None)
        if not name:
            return m.group(0)
        n += 1
        return f'color: var(--{name})'
    return edit(css, sub), n


def floor_size(value):
    """The first length of a font value is its size (font shorthand: [style] [weight] size[/line-height] family)."""
    m = SIZE.search(value)
    if not m or float(m.group(1)) >= FLOOR or value[:m.start()].rstrip().endswith('/'):
        return value, False
    return value[:m.start()] + '11px' + value[m.end():], True


def floor(css):
    n = 0
    def sub(m):
        nonlocal n
        if m.group(1) not in ('font', 'font-size') or 'clamp(' in m.group(2) or 'var(' in m.group(2).split('px')[0]:
            return m.group(0)
        v, did = floor_size(m.group(2))
        n += did
        return f'{m.group(1)}: {v}' if did else m.group(0)
    return edit(css, sub), n


def edit(css, sub):
    out, at = [], 0
    for m in decls(css):
        out += [css[at:m.start()], sub(m)]
        at = m.end()
    return ''.join(out + [css[at:]])


def labels(css):
    """A rule that is a small spaced capital label all by itself: font ... <=11px mono, tracked >= .08em, uppercase."""
    n = 0
    def block(b):
        nonlocal n
        body = b.group(0)
        f = re.search(r'(?<![\w-])font:\s*(?:\d{3}\s+)?(\d+(?:\.\d+)?)px(?:/[\w.]+)?\s+var\(--(?:code|mono)\)', body)
        t = re.search(r'letter-spacing:\s*(0?\.\d+)em', body)
        u = re.search(r'text-transform:\s*uppercase', body)
        if not (f and t and u) or float(f.group(1)) > 11 or float(t.group(1)) < .08:
            return body
        n += 1
        lh = re.search(r'px(/[\w.]+)\s', f.group(0))
        body = body.replace(f.group(0), f'font: 600 12px{lh.group(1) if lh else ""} var(--ui)')
        body = re.sub(r'\s*letter-spacing:\s*0?\.\d+em;?', '', body, count=1)
        return re.sub(r'\s*text-transform:\s*uppercase;?', '', body, count=1)
    return re.sub(r'\{[^{}]*\}', block, css), n


def main():
    what = sys.argv[1]
    fn = {'ink': ink, 'floor': floor, 'labels': labels}[what]
    files = total = 0
    for path in sorted(glob.glob(f'{SRC}/**/*.css', recursive=True)):
        rel = path.replace('\\', '/')[len(SRC) + 1:]
        if rel in SKIP or rel == 'design.css' or (rel.startswith('lock/') and what != 'ink'):
            continue
        css = open(path, encoding='utf-8', newline='').read()
        new, n = fn(css)
        if n and new != css:
            files, total = files + 1, total + n
            if '--dry' not in sys.argv:
                open(path, 'w', encoding='utf-8', newline='').write(new)
    print(f'{what}: {total} changes in {files} files')


main()

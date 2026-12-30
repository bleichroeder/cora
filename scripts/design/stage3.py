"""Design language v2, stage 3: the scales, everywhere. Rewrites packages/client/src/**/*.css, one pass per commit:

  radius  corners take the scale: 5-7px -> --r-1 (6), 8-9 -> --r-2 (8), 10-13 -> --r-3 (10), 14-16 -> --r-4 (14),
          99/999px -> --r-pill. 4px and under (bars, dots, marks) and circles stay.
  type    sizes take the scale: 11 --fs-meta, 12 --fs-label (11.5), 13 --fs-ui (12.5), 14 --fs-read (13.5, 14.5),
          16 --fs-title (15, 15.5, 17), 20 --fs-page. Larger display sizes stay.
  motion  transitions take three speeds: up to 160ms -> --dur-1, to 250ms -> --dur-2, to 420ms -> --dur-3.
          Animations (their keyframes are timed to them) stay.

  python scripts/design/stage3.py radius|type|motion [--dry]

Left alone: comments, strings, url(), custom property definitions, clamp()/calc() values, the lock page, memes.
"""
import glob, re, sys

SRC = 'packages/client/src'
SKIP = ('components/board/memes.css', 'design.css')
RADIUS = {5: 'r-1', 6: 'r-1', 7: 'r-1', 8: 'r-2', 9: 'r-2', 10: 'r-3', 11: 'r-3', 12: 'r-3', 13: 'r-3', 14: 'r-4', 16: 'r-4', 99: 'r-pill', 999: 'r-pill'}
TYPE = {11: 'fs-meta', 11.5: 'fs-label', 12: 'fs-label', 12.5: 'fs-ui', 13: 'fs-ui', 13.5: 'fs-read', 14: 'fs-read', 14.5: 'fs-read', 15: 'fs-title', 15.5: 'fs-title', 16: 'fs-title', 17: 'fs-title', 20: 'fs-page'}
PX = re.compile(r'(?<![\w.-])(\d+(?:\.\d+)?)px')
TIME = re.compile(r'(?<![\w.-])(\d*\.?\d+)(ms|s)\b')


def protected(css):
    spans = [m.span() for m in re.finditer(r'/\*.*?\*/|"(?:\\.|[^"\\])*"|\'(?:\\.|[^\'\\])*\'|url\([^)]*\)', css, re.S)]
    return spans + [m.span() for m in re.finditer(r'--[\w-]+\s*:[^;{}]*', css)]


def edit(css, props, value):
    spans, out, at, n = protected(css), [], 0, 0
    for m in re.finditer(r'(?<![\w-])(%s)\s*:\s*([^;{}]+)' % props, css):
        if any(a <= m.start() < b for a, b in spans) or re.search(r'clamp\(|calc\(|min\(|max\(', m.group(2)):
            continue
        new = value(m.group(1), m.group(2))
        if new != m.group(2):
            n += 1
            out += [css[at:m.start(2)], new]
            at = m.end()
    return ''.join(out + [css[at:]]), n


def radius(prop, v):
    def sub(m):
        f = float(m.group(1))
        return f'var(--{RADIUS[int(f)]})' if f == int(f) and int(f) in RADIUS else m.group(0)
    return PX.sub(sub, v)


def type_(prop, v):
    m = PX.search(v)
    if not m or float(m.group(1)) not in TYPE or v[:m.start()].rstrip().endswith('/'):
        return v
    return v[:m.start()] + f'var(--{TYPE[float(m.group(1))]})' + v[m.end():]


def motion(prop, v):
    def sub(m):
        ms = float(m.group(1)) * (1000 if m.group(2) == 's' else 1)
        return 'var(--dur-1)' if 90 <= ms <= 160 else 'var(--dur-2)' if 160 < ms <= 250 else 'var(--dur-3)' if 250 < ms <= 420 else m.group(0)
    return TIME.sub(sub, v)


PASSES = {'radius': (r'border-radius|border-(?:top|bottom)-(?:left|right)-radius', radius), 'type': ('font|font-size', type_), 'motion': ('transition|transition-duration', motion)}


def main():
    what = sys.argv[1]
    props, fn = PASSES[what]
    files = total = 0
    for path in sorted(glob.glob(f'{SRC}/**/*.css', recursive=True)):
        rel = path.replace('\\', '/')[len(SRC) + 1:]
        if rel in SKIP or rel.startswith('lock/'):
            continue
        css = open(path, encoding='utf-8', newline='').read()
        new, n = edit(css, props, fn)
        if n:
            files, total = files + 1, total + n
            if '--dry' not in sys.argv:
                open(path, 'w', encoding='utf-8', newline='').write(new)
    print(f'{what}: {total} declarations in {files} files')


main()

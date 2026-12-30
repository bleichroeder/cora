"""Design language v2, stage 1: hard-coded colours that are exactly a token's value become that token.

No pixel changes: a colour is only replaced by the token that holds the very same value, and --check proves it by
putting the values back and comparing with what git has. Left alone: a token's own definition, anything inside a
string or url() (var() isn't read there), Cora's colour (it's the user's to change: a literal pink stays pink),
and builder.css (it gives --red a value of its own).

  python scripts/design/tokenise.py          rewrite packages/client/src/**/*.css
  python scripts/design/tokenise.py --check  prove the rewritten files resolve to the committed ones
"""
import glob, re, subprocess, sys

SRC = 'packages/client/src'
TOKENS = ['nav', 'raise', 'raise2', 'ink', 'ink2', 'ink3', 'ink4', 'work', 'need', 'think', 'run', 'bg', 'panel', 'panel2', 'line', 'text', 'bright', 'dim', 'amber', 'red', 'blue']
SKIP_FILES = {'components/builder/builder.css'}
HEX = re.compile(r'#[0-9a-fA-F]{6}\b')


def values():
    css = open(f'{SRC}/design.css', encoding='utf-8').read()
    out = {}
    for name in TOKENS:
        m = re.search(r'--%s:\s*(#[0-9a-fA-F]{6})\s*;' % re.escape(name), css)
        assert m, f'--{name} is not defined in design.css'
        assert m.group(1).lower() not in out, f'two tokens share {m.group(1)}'
        out[m.group(1).lower()] = name
    return out


def protected(css):
    """Spans a colour must not be replaced in: comments, strings, url(), and custom property definitions."""
    spans = [m.span() for m in re.finditer(r'/\*.*?\*/|"(?:\\.|[^"\\])*"|\'(?:\\.|[^\'\\])*\'|url\([^)]*\)', css, re.S)]
    spans += [m.span() for m in re.finditer(r'--[\w-]+\s*:[^;{}]*', css)]
    return spans


def rewrite(css, by_value):
    spans = protected(css)
    def sub(m):
        if any(a <= m.start() < b for a, b in spans):
            return m.group(0)
        name = by_value.get(m.group(0).lower())
        return f'var(--{name})' if name else m.group(0)
    return HEX.sub(sub, css)


def resolve(css, by_name):
    return re.sub(r'var\(--([\w-]+)\)', lambda m: by_name.get(m.group(1), m.group(0)), css)


def main():
    by_value = values()
    by_name = {n: v for v, n in by_value.items()}
    check = '--check' in sys.argv
    changed = uses = 0
    for path in sorted(glob.glob(f'{SRC}/**/*.css', recursive=True)):
        rel = path.replace('\\', '/')[len(SRC) + 1:]
        if rel in SKIP_FILES or rel == 'design.css':
            continue
        now = open(path, encoding='utf-8', newline='').read()
        if check:
            was = subprocess.run(['git', 'show', f'HEAD:{SRC}/{rel}'], capture_output=True).stdout.decode('utf-8')
            # the committed file with its own tokens resolved too, so a file that already used one compares equal
            a, b = resolve(was, by_name).lower().replace('\r\n', '\n'), resolve(now, by_name).lower().replace('\r\n', '\n')
            if a != b:
                print(f'DIFFERS: {rel}')
                changed += 1
            continue
        new = rewrite(now, by_value)
        if new != now:
            uses += len(re.findall(r'var\(--', new)) - len(re.findall(r'var\(--', now))
            open(path, 'w', encoding='utf-8', newline='').write(new)
            changed += 1
    print(f'{changed} files differ' if check else f'{changed} files rewritten, {uses} colours now tokens')
    sys.exit(1 if check and changed else 0)


main()

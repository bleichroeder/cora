import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

/** every source file under a folder */
function files(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? files(p) : /\.tsx?$/.test(n) ? [p] : [];
  });
}

/**
 * A hook behind `&&`, `||` or `? :` runs on some renders and not others, which changes the component's hooks and
 * takes the whole app down ("Something in Cora broke"). One did: a session row read a second store only once the
 * session had a draft. The repo has no lint rule for it, so this looks for the shape.
 */
describe('hooks are called on every render', () => {
  it('none is behind a condition on its line', () => {
    const src = join(__dirname, '..', 'src');
    const found: string[] = [];
    for (const f of files(src)) {
      readFileSync(f, 'utf8')
        .split('\n')
        .forEach((line, i) => {
          if (/^\s*(\/\/|\*|\/\*)/.test(line)) return;
          if (/(&&|\|\||\?|:)\s*use[A-Z][A-Za-z]*\(/.test(line)) found.push(`${f.slice(src.length + 1)}:${i + 1}`);
        });
    }
    expect(found).toEqual([]);
  });
});

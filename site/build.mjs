// Builds Cora's website: the landing page (index.html here) and the guide (docs/guide/*.md), as static files.
//   node site/build.mjs [outDir]      (default site/dist)
// Every link is relative, so it works under any path. The guide has one source: the Markdown in docs/guide.
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Marked } from 'marked';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '..');
const OUT = resolve(process.argv[2] ?? join(HERE, 'dist'));
const REPO = 'https://github.com/bleichroeder/cora';
const SITE = 'https://bleichroeder.github.io/cora/';
const DOWNLOAD = `${REPO}/releases/latest`;
/** The guide's pages, in reading order. */
const GUIDE = ['README', 'getting-started', 'sessions', 'seeing-the-work', 'projects', 'cora', 'integrations', 'voice', 'security-and-privacy', 'reference'];

const read = (...p) => readFileSync(join(...p), 'utf8');
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
const fileOf = (name) => (name === 'README' ? 'index.html' : `${name}.html`);
/** A heading's id, as GitHub makes it, so links written for GitHub work here too. */
const slug = (s) => s.toLowerCase().replace(/<[^>]+>|&[a-z#0-9]+;/g, '').replace(/[^\p{L}\p{N}\s_-]/gu, '').trim().replace(/\s/g, '-');

function page({ title, description, body, up = '', path = '', guide = false }) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
<meta name="theme-color" content="#09090b">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:type" content="website">
<meta property="og:url" content="${SITE}${path}">
<meta property="og:image" content="${SITE}img/app.webp">
<link rel="canonical" href="${SITE}${path}">
<link rel="icon" href="${up}img/icon.png">
<link rel="stylesheet" href="${up}style.css">
</head>
<body>
<a class="skip" href="#main">Skip to content</a>
<header class="top"><div class="wrap">
<a class="brand" href="${up}index.html"><i></i>Cora</a>
<nav aria-label="Site"><a href="${up}guide/index.html"${guide ? ' aria-current="true"' : ''}>Guide</a><a href="${REPO}/blob/main/CHANGELOG.md" class="wide">Changelog</a><a href="${REPO}">GitHub</a><a class="btn small" href="${DOWNLOAD}">Download</a></nav>
</div></header>
${body}
<footer><div class="wrap">
<p>MIT licensed. Cora is an independent project, not affiliated with or endorsed by Anthropic. Claude and Claude Code are trademarks of Anthropic.</p>
<nav aria-label="More"><a href="${up}guide/index.html">Guide</a><a href="${up}guide/security-and-privacy.html">Security and privacy</a><a href="${REPO}/issues">Issues</a><a href="${REPO}/releases">Releases</a></nav>
</div></footer>
</body>
</html>
`;
}

function guidePage(name, titles) {
  const md = read(ROOT, 'docs', 'guide', `${name}.md`);
  const seen = new Map();
  const toc = [];
  const renderer = {
    heading({ tokens, depth }) {
      const html = this.parser.parseInline(tokens);
      const base = slug(html);
      const n = seen.get(base) ?? 0;
      seen.set(base, n + 1);
      const id = n ? `${base}-${n}` : base;
      if (depth === 2) toc.push([id, html]);
      return `<h${depth} id="${id}">${html}</h${depth}>\n`;
    },
    link({ href, tokens }) {
      return `<a href="${esc(linkTo(href))}">${this.parser.parseInline(tokens)}</a>`;
    },
  };
  let html = new Marked({ gfm: true, renderer }).parse(md);
  html = html.replace(/(src=")\.\.\/images\//g, '$1../images/').replace(/<table>/g, '<div class="tw"><table>').replace(/<\/table>/g, '</table></div>');
  const at = GUIDE.indexOf(name);
  const near = (i, word) => (GUIDE[i] ? `<a href="${fileOf(GUIDE[i])}"><span>${word}</span>${titles[GUIDE[i]]}</a>` : '<span></span>');
  const links = GUIDE.map((g) => `<a href="${fileOf(g)}"${g === name ? ' aria-current="page"' : ''}>${titles[g]}</a>`).join('');
  const description = (md.split(/\r?\n\r?\n/).find((p) => /^[A-Z]/.test(p)) ?? titles[name]).replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').replace(/[*`]/g, '').replace(/\s+/g, ' ');
  const body = `<div class="wrap docs">
<details class="pages"><summary>${titles[name]}</summary><nav aria-label="Guide">${links}</nav></details>
<nav class="side" aria-label="Guide">${links}</nav>
<main id="main" class="prose">${html}<div class="near">${near(at - 1, 'Previous')}${near(at + 1, 'Next')}</div></main>
<nav class="toc" aria-label="On this page">${toc.length > 1 ? `<b>On this page</b>${toc.map(([id, t]) => `<a href="#${id}">${t}</a>`).join('')}` : ''}</nav>
</div>`;
  return page({ title: name === 'README' ? 'Cora guide' : `${titles[name]} · Cora`, description, body, up: '../', path: `guide/${name === 'README' ? '' : fileOf(name)}`, guide: true });
}

/** A link in the guide's Markdown, as it is on the site: a guide page here, any other file on GitHub. */
function linkTo(href) {
  if (/^(https?:|mailto:|#)/.test(href)) return href;
  const [file, hash] = href.split('#');
  const tail = hash ? `#${hash}` : '';
  const m = /^(?:\.\/)?([\w-]+)\.md$/.exec(file);
  if (m && GUIDE.includes(m[1])) return fileOf(m[1]) + tail;
  return new URL(file, `${REPO}/blob/main/docs/guide/`).href + tail;
}

/** Every relative link and image goes to a file that is there, and every #part to an id. */
function check() {
  const bad = [];
  const pages = ['index.html', ...GUIDE.map((g) => `guide/${fileOf(g)}`)];
  for (const p of pages) {
    for (const [, href] of read(OUT, p).matchAll(/(?:href|src)="([^"]+)"/g)) {
      if (/^(https?:|mailto:)/.test(href)) continue;
      const [file, hash] = href.split('#');
      const to = file ? join(OUT, dirname(p), file) : join(OUT, p);
      if (!existsSync(to)) bad.push(`${p}: ${href}`);
      else if (hash && !read(to).includes(`id="${hash}"`)) bad.push(`${p}: ${href} (no such part)`);
    }
  }
  if (bad.length) {
    console.error(`Broken links:\n  ${bad.join('\n  ')}`);
    process.exit(1);
  }
  return pages.length;
}

const missing = readdirSync(join(ROOT, 'docs', 'guide')).filter((f) => f.endsWith('.md') && !GUIDE.includes(f.slice(0, -3)));
if (missing.length) {
  console.error(`Not in the guide's order (GUIDE in site/build.mjs): ${missing.join(', ')}`);
  process.exit(1);
}
rmSync(OUT, { recursive: true, force: true });
mkdirSync(join(OUT, 'guide'), { recursive: true });
for (const d of ['img', 'fonts', 'style.css']) cpSync(join(HERE, d), join(OUT, d), { recursive: true });
cpSync(join(ROOT, 'docs', 'images'), join(OUT, 'images'), { recursive: true, filter: (f) => !/banner\./.test(f) });
writeFileSync(join(OUT, '.nojekyll'), '');
writeFileSync(join(OUT, 'index.html'), page({
  title: 'Cora: an agentic development environment for Claude Code',
  description: 'Run many Claude Code sessions at once on Windows, see which ones need you, and answer them from your desktop or phone.',
  body: read(HERE, 'index.html').replaceAll('{{download}}', DOWNLOAD).replaceAll('{{repo}}', REPO),
}));
const titles = Object.fromEntries(GUIDE.map((g) => [g, g === 'README' ? 'Overview' : esc(/^# (.+)$/m.exec(read(ROOT, 'docs', 'guide', `${g}.md`))[1])]));
for (const g of GUIDE) writeFileSync(join(OUT, 'guide', fileOf(g)), guidePage(g, titles));
console.log(`${check()} pages, links checked: ${OUT}`);

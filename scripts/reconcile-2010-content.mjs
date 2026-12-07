import { readFile, writeFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { DOMParser } from '@xmldom/xmldom';
import { parseHTML } from 'linkedom';

const blocks = new Set(['P', 'DIV', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'UL', 'OL', 'LI', 'TABLE', 'TR', 'TD', 'TH', 'BLOCKQUOTE', 'FIGURE', 'FIGCAPTION', 'SECTION', 'ARTICLE', 'CENTER', 'PRE']);
const normalize = text => text.replace(/\s+/gu, ' ').trim().normalize('NFC');

export function bodyText(html, rendered = false) {
  const { document } = parseHTML(`<html><body>${html}</body></html>`);
  for (const element of document.querySelectorAll('script, style, object, embed, iframe')) element.remove();
  if (rendered) {
    // These are migration UI, not historical prose. Do not ignore arbitrary
    // figcaptions or article text: only the known generated component classes.
    for (const element of document.querySelectorAll('.archive-comments, .video-embed figcaption, .archive-map figcaption, .archive-photo figcaption')) element.remove();
  }
  function visit(node) {
    if (node.nodeType === 3) return node.nodeValue;
    if (node.tagName === 'BR' || node.tagName === 'HR') return ' ';
    const children = [...node.childNodes].map(visit).join('');
    return blocks.has(node.tagName) ? ` ${children} ` : children;
  }
  return normalize(visit(document.body));
}

const childText = (node, name) => [...node.childNodes].find(c => c.nodeType === 1 && c.localName === name)?.textContent ?? '';
export function publishedEntries(xml) {
  const errors = [];
  const doc = new DOMParser({ onError(level) { if (['error', 'fatalError'].includes(level)) errors.push(level); } }).parseFromString(xml, 'application/xml');
  if (errors.length || doc.documentElement?.localName !== 'feed') throw new Error('Invalid source Atom feed');
  return [...doc.documentElement.childNodes]
    .filter(node => node.nodeType === 1 && node.localName === 'entry')
    .filter(node => childText(node, 'status') === 'LIVE' && ['POST', 'PAGE'].includes(childText(node, 'type')))
    .map(node => ({ id: childText(node, 'id'), route: childText(node, 'filename'), title: childText(node, 'title'), html: childText(node, 'content') }));
}

export function publicComments(xmls, publishedIds) {
  const unique = new Map();
  for (const xml of xmls) {
    const document = new DOMParser().parseFromString(xml, 'application/xml');
    for (const node of [...document.documentElement.childNodes].filter(n => n.nodeType === 1 && n.localName === 'entry')) {
      if (childText(node, 'type') !== 'COMMENT' || childText(node, 'status') !== 'LIVE' || !publishedIds.has(childText(node, 'parent'))) continue;
      const author = [...node.childNodes].find(n => n.nodeType === 1 && n.localName === 'author');
      unique.set(childText(node, 'id'), { parent: childText(node, 'parent'), name: author ? childText(author, 'name') || 'Anonym' : 'Anonym', date: childText(node, 'published'), html: childText(node, 'content') });
    }
  }
  return [...unique.values()].sort((a, b) => Date.parse(a.date) - Date.parse(b.date));
}

export function compareComments(expected, article) {
  const actual = [...article.querySelectorAll('.archive-comment')];
  if (actual.length !== expected.length) return false;
  return expected.every((comment, index) => {
    const node = actual[index];
    return normalize(node.querySelector('header strong')?.textContent ?? '') === normalize(comment.name)
      && Date.parse(node.querySelector('time')?.getAttribute('datetime')) === Date.parse(comment.date)
      && bodyText(node.querySelector('.archive-comment-content')?.innerHTML ?? '') === bodyText(comment.html);
  });
}

export function compareText(source, rendered) {
  const expected = bodyText(source);
  const actual = bodyText(rendered, true);
  let firstDifference = 0;
  while (firstDifference < Math.min(expected.length, actual.length) && expected[firstDifference] === actual[firstDifference]) firstDifference++;
  return { matches: expected === actual, sourceCharacters: expected.length, renderedCharacters: actual.length, ...(expected !== actual && { firstDifference }) };
}

async function main() {
  const feed = process.argv[2] ?? '/data/private/ghana2022-takeout/ghana2010-blogs.atom';
  const output = process.argv[3] ?? 'public';
  const reportPath = process.argv[4] ?? 'docs/content-reconciliation.json';
  const xml = await readFile(feed, 'utf8');
  const commentsFeed = process.argv[5] ?? '/data/private/ghana2022-takeout/ghana2010-comments.atom';
  const entries = publishedEntries(xml);
  const comments = publicComments([xml, await readFile(commentsFeed, 'utf8')], new Set(entries.map(entry => entry.id)));
  const results = [];
  for (const entry of entries) {
    if (!/^\/(?:2010\/\d{2}|p)\/[^/]+\.html$/.test(entry.route)) throw new Error('Unexpected published route');
    const { document } = parseHTML(await readFile(join(output, entry.route), 'utf8'));
    const article = document.querySelector('article .prose');
    if (!article) throw new Error(`Missing article at ${entry.route}`);
    const expectedComments = comments.filter(comment => comment.parent === entry.id);
    results.push({ route: entry.route, ...compareText(entry.html, article.innerHTML), comments: expectedComments.length, commentsMatch: compareComments(expectedComments, article) });
  }
  const report = {
    scope: 'Normalized visible historical body text of LIVE posts/pages against built HTML; excludes scripts/styles, original media embeds and only known generated comment/media/photo UI. Public comment body text, display names and dates are also checked separately after deduplication and published-parent filtering. No source body excerpts, comment text/names, drafts or private author metadata are emitted. Formatting, image identity, alt/title text and playback require separate checks.',
    comparedEntries: results.length,
    comparedComments: comments.length,
    discrepancies: results.filter(result => !result.matches || !result.commentsMatch).length,
    entries: results,
  };
  await writeFile(reportPath, JSON.stringify(report, null, 2) + '\n');
  console.log(`Compared ${results.length} published article bodies; ${report.discrepancies} discrepancies. ${reportPath}`);
  if (report.discrepancies) process.exitCode = 1;
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) await main();

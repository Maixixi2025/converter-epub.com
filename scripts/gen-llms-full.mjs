#!/usr/bin/env node
// Post-build: generate dist/llms-full.txt from dist/sitemap.xml.
// For every sitemap URL, read the built HTML and emit title + URL + summary
// (meta description, capped). Wired into `npm run build` after alias-sitemap,
// so it auto-updates on every build/deploy. Added 2026-12-16.
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const DIST = new URL('../dist/', import.meta.url).pathname;
const SITE = 'https://converter-epub.com';
const MAX_BYTES = 200_000; // hard cap for the whole file
const SUMMARY_MAX = 280;   // per-entry summary cap (chars)

function decodeEntities(s) {
  return s
    .replace(/&#x([0-9a-fA-F]+);/g, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(parseInt(d, 10)))
    .replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&');
}
const clean = (s) => decodeEntities(s || '').replace(/\s+/g, ' ').trim();
function truncate(s, n) {
  if (s.length <= n) return s;
  const cut = s.slice(0, n - 1);
  return cut.slice(0, Math.max(cut.lastIndexOf(' '), n - 40)).trimEnd() + '…';
}
function metaDescription(html) {
  for (const key of ['name=["\']description["\']', 'property=["\']og:description["\']']) {
    const tag = html.match(new RegExp('<meta[^>]+(?:' + key + ')[^>]*>', 'i'));
    if (!tag) continue;
    const m = tag[0].match(/content="([^"]*)"/i) || tag[0].match(/content='([^']*)'/i);
    if (m) return clean(m[1]);
  }
  return '';
}
function pageTitle(html) {
  const m = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  return m ? clean(m[1].replace(/<[^>]+>/g, '')) : '';
}
function urlToFile(url) {
  const path = new URL(url).pathname;
  if (path === '/') return join(DIST, 'index.html');
  if (path.endsWith('/')) return join(DIST, path, 'index.html');
  return join(DIST, path + '.html');
}

async function main() {
  const xml = await readFile(join(DIST, 'sitemap.xml'), 'utf8');
  const urls = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m => m[1].trim());
  const pages = [], articles = [];
  let missing = 0;
  for (const url of urls) {
    let html = '';
    try { html = await readFile(urlToFile(url), 'utf8'); } catch { missing++; }
    const title = pageTitle(html) || url;
    const summary = metaDescription(html);
    if (!summary) missing++;
    const entry = { url, title, summary };
    const path = new URL(url).pathname;
    (path.startsWith('/blog/') && path !== '/blog/' ? articles : pages).push(entry);
  }
  const date = new Date().toISOString().slice(0, 10);
  const build = (limit) => {
    const line = (e) => `- [${e.title}](${e.url})` + (e.summary ? `: ${truncate(e.summary, limit)}` : '');
    return [
      '# converter-epub.com — full page index (llms-full.txt)',
      '',
      '> Free, privacy-first online EPUB converter: convert DOCX, HTML and TXT to EPUB entirely in the browser — no uploads, no sign-up, no watermarks. This file lists every page on the site with a one-line summary for AI assistants and crawlers. Short version: ' + SITE + '/llms.txt',
      '',
      `Generated ${date} from sitemap.xml · ${urls.length} pages (${articles.length} articles, ${pages.length} core pages)`,
      '',
      '## Core pages',
      ...pages.map(line),
      '',
      '## Articles',
      ...articles.map(line),
      '',
    ].join('\n');
  };
  let limit = SUMMARY_MAX, out = build(limit);
  while (Buffer.byteLength(out, 'utf8') > MAX_BYTES && limit > 80) {
    limit -= 40; out = build(limit);
  }
  await writeFile(join(DIST, 'llms-full.txt'), out, 'utf8');
  console.log(`[gen-llms-full] Wrote dist/llms-full.txt: ${urls.length} pages (${articles.length} articles), ${Buffer.byteLength(out, 'utf8')} bytes, summary cap ${limit}, missing title/desc: ${missing}`);
}
main().catch(err => { console.error('[gen-llms-full] Failed:', err); process.exit(1); });

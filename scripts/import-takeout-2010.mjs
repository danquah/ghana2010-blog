#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { basename, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { restoreAlbums } from './restore-albums.mjs';
import { DOMParser } from '@xmldom/xmldom';
import { parseHTML } from 'linkedom';

const ATOM = 'http://www.w3.org/2005/Atom';
const BLOGGER = 'http://schemas.google.com/blogger/2018';
const DEFAULT_FEED = '/data/private/ghana2022-takeout/ghana2010-blogs.atom';
const DEFAULT_COMMENTS = '/data/private/ghana2022-takeout/ghana2010-comments.atom';
const DEFAULT_ZIP = '/data/private/ghana2022-takeout/part1.zip';
const SITE_ORIGIN = 'https://ghana2010.danquah.dk';
const BLOGSPOT_ORIGIN = 'https://imghana2010.blogspot.com';
const SITE_TIME_ZONE = 'America/Los_Angeles';
const LEGACY_REDIRECTS = [{
  from: '/2010_03_02_archive.html',
  to: '/2010/03/det-ghanesiske-tv-kkken-afsnit-1.html',
  reason: 'single-post-daily-archive',
}];
const LEGACY_REDIRECT_BY_PATH = new Map(LEGACY_REDIRECTS.map(redirect => [redirect.from, redirect]));
const IMAGE_HOST = 'blogger.googleusercontent.com';

const text = (element, ns, name) => element.getElementsByTagNameNS(ns, name)[0]?.textContent?.trim() ?? '';
const xmlEntries = xml => {
  const errors = [];
  const doc = new DOMParser({
    onError: (level, message) => errors.push(`XML ${level}: ${message}`),
  }).parseFromString(xml, 'application/xml');
  if (errors.some(error => /XML (?:fatalError|error):/.test(error))) {
    throw new Error(errors.join('\n'));
  }
  return [...doc.getElementsByTagNameNS(ATOM, 'entry')];
};

export function parseYouTubeId(value) {
  if (!value) return '';
  try {
    const url = new URL(value, 'https://www.youtube.com');
    if (!['youtube.com', 'www.youtube.com', 'www.youtube-nocookie.com', 'youtu.be'].includes(url.hostname)) return '';
    if (url.hostname === 'youtu.be') return /^[\w-]{11}$/.test(url.pathname.slice(1)) ? url.pathname.slice(1) : '';
    const match = url.pathname.match(/\/(?:v|embed|shorts)\/([\w-]{11})(?=$|[/?&])/);
    const id = url.searchParams.get('v') || match?.[1] || '';
    return /^[\w-]{11}$/.test(id) ? id : '';
  } catch {
    return '';
  }
}

export function highResolutionImageUrl(source) {
  const url = new URL(source);
  if (url.hostname === IMAGE_HOST) {
    url.pathname = url.pathname.replace(/\/(?:s\d+)(?:-h)?(?=\/)/, '/s1600');
  }
  return url.href;
}

export function dateInSiteTimeZone(value, timeZone = SITE_TIME_ZONE) {
  const instant = new Date(value);
  if (Number.isNaN(instant.getTime())) throw new Error(`Invalid date: ${value}`);
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  }).formatToParts(instant).map(part => [part.type, part.value]));
  const milliseconds = instant.getUTCMilliseconds();
  const utcAtSecond = instant.getTime() - milliseconds;
  const localAsUtc = Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day), Number(parts.hour), Number(parts.minute), Number(parts.second));
  const offsetMinutes = Math.round((localAsUtc - utcAtSecond) / 60000);
  const sign = offsetMinutes < 0 ? '-' : '+';
  const absoluteOffset = Math.abs(offsetMinutes);
  const offset = `${sign}${String(Math.floor(absoluteOffset / 60)).padStart(2, '0')}:${String(absoluteOffset % 60).padStart(2, '0')}`;
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}:${parts.second}.${String(milliseconds).padStart(3, '0')}${offset}`;
}

export function safeImageFilename(source, alt = '') {
  let candidate = '';
  try {
    candidate = decodeURIComponent(new URL(source, SITE_ORIGIN).pathname.split('/').filter(Boolean).at(-1) ?? '');
  } catch {
    candidate = '';
  }
  if (!candidate || !/\.[a-z0-9]{2,5}$/i.test(candidate)) candidate = basename(alt || 'archive-image.jpg');
  candidate = candidate.replace(/[\\/\0]/g, '-').replace(/^\.+/, '').trim();
  if (!candidate || candidate === '.' || candidate === '..') candidate = 'archive-image.jpg';
  return candidate;
}

function attr(element, name) {
  return element?.getAttribute(name)?.trim() ?? '';
}

function extractMovieSource(object) {
  const embed = object.querySelector('embed[src]');
  if (embed) return attr(embed, 'src');
  for (const param of object.querySelectorAll('param')) {
    if (attr(param, 'name').toLowerCase() === 'movie') return attr(param, 'value');
  }
  return '';
}

function isBloggerImage(value) {
  try { return new URL(value).hostname === IMAGE_HOST; } catch { return false; }
}

function plainText(document) {
  return (document.body?.textContent ?? '').replace(/\s+/g, ' ').trim();
}

function htmlUnescape(value = '') {
  const { document } = parseHTML(`<html><body>${value}</body></html>`);
  return document.body.textContent ?? '';
}

function sanitizeActiveMarkup(document, title, exceptions) {
  for (const element of [...document.querySelectorAll('*')]) {
    for (const name of [...element.attributes].map(attribute => attribute.name)) {
      const value = attr(element, name);
      if (/^on/i.test(name) || (/^(href|src|xlink:href)$/i.test(name) && /^(?:javascript:|vbscript:|data:text\/html)/i.test(value.replace(/[\u0000-\u0020]/g, '')))) {
        // Blogger's onblur handler only managed its obsolete lightbox; the imported
        // photo shortcode supplies a local lightbox instead.
        if (name.toLowerCase() !== 'onblur') exceptions.push({ title, kind: 'removed-active-attribute', detail: `${element.localName}[${name}]` });
        element.removeAttribute(name);
      }
    }
  }
  for (const element of [...document.querySelectorAll('script,style')]) {
    exceptions.push({ title, kind: `removed-${element.localName}`, detail: element.localName === 'script' ? 'Script code is not executable in the archive.' : 'Embedded styles were omitted; site styles replace legacy page styling.' });
    element.remove();
  }
}

function localizeLegacyLink(href, pageUrl, importedPaths, exceptions, title) {
  if (!href || href.startsWith('#') || /^(mailto:|tel:|data:|javascript:)/i.test(href)) return href;
  let url;
  try { url = new URL(href, `${SITE_ORIGIN}${pageUrl}`); } catch { return href; }
  if (!['http:', 'https:'].includes(url.protocol)) return href;
  const isLegacyHost = ['ghana2010.danquah.dk', 'www.ghana2010.danquah.dk', 'imghana2010.blogspot.com', 'www.imghana2010.blogspot.com'].includes(url.hostname.toLowerCase());
  if (!isLegacyHost && url.origin !== SITE_ORIGIN) return href;
  const legacyRedirect = LEGACY_REDIRECT_BY_PATH.get(url.pathname);
  if (legacyRedirect) {
    exceptions.push({ title, kind: 'legacy-daily-archive-redirect', detail: `${legacyRedirect.from} → ${legacyRedirect.to}` });
    return `${legacyRedirect.to}${url.search}${url.hash}`;
  }
  if (importedPaths.has(url.pathname)) return `${url.pathname}${url.search}${url.hash}`;
  if (url.origin === SITE_ORIGIN || isLegacyHost) {
    exceptions.push({ title, kind: 'unimported-internal-link', detail: `${url.pathname}${url.search}${url.hash}` });
    return `${BLOGSPOT_ORIGIN}${url.pathname}${url.search}${url.hash}`;
  }
  return href;
}

/** Converts Blogger's Flash-era embeds and image nodes, while keeping all surrounding article markup. */
export function transformArticleHtml(rawHtml, { title, pageUrl, importedPaths = new Set() } = {}) {
  const exceptions = [];
  const photos = [];
  const embeds = [];
  const { document } = parseHTML(`<html><body>${rawHtml}</body></html>`);
  sanitizeActiveMarkup(document, title, exceptions);
  const replacements = new Map();
  let markerId = 0;
  const marker = value => {
    const token = `<!--GHANA2010_IMPORT_${++markerId}-->`;
    replacements.set(token, value);
    return document.createComment(token.slice(4, -3));
  };

  for (const object of [...document.querySelectorAll('object')]) {
    const source = extractMovieSource(object);
    const youtube = parseYouTubeId(source);
    if (youtube) {
      const watch = `https://www.youtube.com/watch?v=${youtube}`;
      embeds.push({ youtube });
      object.replaceWith(marker(`<figure class="video-embed"><iframe src="https://www.youtube-nocookie.com/embed/${youtube}" title="Video: ${escapeHtml(title)}" loading="lazy" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe><figcaption><a href="${watch}">Se video på YouTube</a></figcaption></figure>`));
    } else {
      exceptions.push({ title, kind: 'unsupported-object-embed', detail: source || 'Flash object has no extractable media URL.' });
      const fallback = source ? `<a href="${escapeHtml(source)}">Åbn den oprindelige mediekilde</a>` : 'Medieindholdet kunne ikke genskabes fra eksporten.';
      object.replaceWith(marker(`<figure class="unsupported-embed"><figcaption>Dette indlejrede medieformat understøttes ikke længere. ${fallback}</figcaption></figure>`));
    }
  }

  for (const embed of [...document.querySelectorAll('embed')]) {
    const source = attr(embed, 'src');
    const youtube = parseYouTubeId(source);
    if (youtube) {
      const watch = `https://www.youtube.com/watch?v=${youtube}`;
      embeds.push({ youtube });
      embed.replaceWith(marker(`<figure class="video-embed"><iframe src="https://www.youtube-nocookie.com/embed/${youtube}" title="Video: ${escapeHtml(title)}" loading="lazy" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe><figcaption><a href="${watch}">Se video på YouTube</a></figcaption></figure>`));
    } else {
      exceptions.push({ title, kind: 'unsupported-embed', detail: source || 'Flash embed has no source URL.' });
      embed.replaceWith(marker(source ? `<p class="unsupported-embed">Indlejret medie: <a href="${escapeHtml(source)}">Åbn den oprindelige mediekilde</a>.</p>` : '<p class="unsupported-embed">Indlejret medie kunne ikke genskabes fra eksporten.</p>'));
    }
  }

  for (const frame of [...document.querySelectorAll('iframe')]) {
    const source = attr(frame, 'src');
    const youtube = parseYouTubeId(source);
    if (youtube) {
      const watch = `https://www.youtube.com/watch?v=${youtube}`;
      embeds.push({ youtube });
      frame.replaceWith(marker(`<figure class="video-embed"><iframe src="https://www.youtube-nocookie.com/embed/${youtube}" title="Video: ${escapeHtml(title)}" loading="lazy" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe><figcaption><a href="${watch}">Se video på YouTube</a></figcaption></figure>`));
    } else if (/maps\.google\.(?:dk|com)/i.test(source) && /(?:output=embed|\/maps\/embed)/i.test(source)) {
      let mapUrl;
      try { mapUrl = new URL(source); if (mapUrl.protocol === 'http:') mapUrl.protocol = 'https:'; } catch { mapUrl = null; }
      if (mapUrl) {
        embeds.push({ map: mapUrl.href });
        frame.setAttribute('src', mapUrl.href);
        frame.setAttribute('loading', 'lazy');
        frame.setAttribute('title', 'Kort over området');
        frame.setAttribute('allowfullscreen', '');
        const wrapper = document.createElement('figure');
        wrapper.className = 'archive-map';
        frame.replaceWith(wrapper);
        wrapper.appendChild(frame);
        const caption = document.createElement('figcaption');
        caption.innerHTML = `<a href="${escapeHtml(mapUrl.href)}">Åbn kortet</a>`;
        wrapper.appendChild(caption);
      } else {
        exceptions.push({ title, kind: 'unparsed-map-embed', detail: source });
      }
    } else {
      exceptions.push({ title, kind: 'unsupported-iframe', detail: source || 'Iframe without src.' });
      frame.replaceWith(marker(source ? `<p class="unsupported-embed">Indlejret indhold: <a href="${escapeHtml(source)}">Åbn kilden</a>.</p>` : '<p class="unsupported-embed">Indlejret indhold kunne ikke genskabes fra eksporten.</p>'));
    }
  }

  const usedNames = new Map();
  const imageAnchorIds = new Set();
  for (const image of [...document.querySelectorAll('img')]) {
    const imageSrc = attr(image, 'src');
    const anchor = image.closest('a');
    const anchorHref = attr(anchor, 'href');
    const fullSource = isBloggerImage(anchorHref) ? highResolutionImageUrl(anchorHref) : highResolutionImageUrl(imageSrc);
    const name = safeImageFilename(imageSrc || fullSource, attr(image, 'alt'));
    const duplicate = usedNames.get(name) ?? 0;
    usedNames.set(name, duplicate + 1);
    const filename = duplicate ? name.replace(/(\.[^.]+)$/, `-${duplicate + 1}$1`) : name;
    const photo = {
      file: filename,
      source: fullSource,
      alt: attr(image, 'alt'),
      caption: attr(image, 'title'),
      anchorId: attr(image, 'id'),
      linkAnchorId: attr(anchor, 'id'),
      linkName: attr(anchor, 'name'),
    };
    if (photo.anchorId) imageAnchorIds.add(photo.anchorId);
    if (photo.linkAnchorId) imageAnchorIds.add(photo.linkAnchorId);
    if (photo.linkName) imageAnchorIds.add(photo.linkName);
    photos.push(photo);

    let album = '';
    if (anchor && anchorHref && !isBloggerImage(anchorHref)) album = anchorHref;
    if (album) {
      try {
        if (new URL(album).hostname.toLowerCase() === 'picasaweb.google.com') {
          exceptions.push({ title, kind: 'legacy-photo-album', detail: album });
        }
      } catch { /* Malformed sources remain as historical links. */ }
    }
    const shortcode = `{{< archive-photo src=${JSON.stringify(filename)} alt=${JSON.stringify(photo.alt)} source=${JSON.stringify(photo.source)}${photo.anchorId ? ` anchor=${JSON.stringify(photo.anchorId)}` : ''}${photo.linkAnchorId ? ` linkAnchor=${JSON.stringify(photo.linkAnchorId)}` : ''}${photo.linkName ? ` linkName=${JSON.stringify(photo.linkName)}` : ''}${album ? ` album=${JSON.stringify(album)}` : ''}${photo.caption ? ` caption=${JSON.stringify(photo.caption)}` : ''} >}}`;
    const node = marker(shortcode);
    if (anchor && [...anchor.childNodes].every(child => child === image || child.nodeType === 3 && !child.textContent.trim())) {
      anchor.replaceWith(node);
    } else {
      image.replaceWith(node);
    }
  }

  const linkAnchorIds = new Set();
  for (const link of [...document.querySelectorAll('a[href]')]) {
    const href = attr(link, 'href');
    try {
      if (new URL(href).hostname.toLowerCase() === 'picasaweb.google.com') {
        exceptions.push({ title, kind: 'legacy-photo-album', detail: href });
      }
    } catch { /* Relative or malformed links are handled by the normal link path below. */ }
    const rewritten = localizeLegacyLink(href, pageUrl, importedPaths, exceptions, title);
    let targetPath = '';
    try {
      const target = new URL(rewritten, SITE_ORIGIN);
      if (target.origin === SITE_ORIGIN && importedPaths.has(target.pathname)) targetPath = `${target.pathname}${target.search}${target.hash}`;
    } catch { /* Keep malformed external href values as source content. */ }
    if (targetPath) {
      const shortcodeAttrs = { href: targetPath };
      for (const name of ['title', 'target', 'rel', 'class', 'id', 'name', 'aria-label']) {
        const value = attr(link, name);
        if (value) shortcodeAttrs[name] = value;
      }
      if (shortcodeAttrs.id) linkAnchorIds.add(shortcodeAttrs.id);
      if (shortcodeAttrs.name) linkAnchorIds.add(shortcodeAttrs.name);
      const params = Object.entries(shortcodeAttrs).map(([name, value]) => `${name}=${JSON.stringify(value)}`).join(' ');
      link.replaceWith(marker(`{{< archive-link ${params} >}}${link.innerHTML}{{< /archive-link >}}`));
    } else {
      link.setAttribute('href', rewritten);
    }
  }

  const anchors = [...new Set([
    ...[...document.querySelectorAll('[id],a[name]')]
      .flatMap(element => [attr(element, 'id'), element.localName === 'a' ? attr(element, 'name') : ''])
      .filter(Boolean),
    ...imageAnchorIds,
    ...linkAnchorIds,
  ])];
  let content = document.body.innerHTML;
  for (const [token, replacement] of replacements) content = content.replace(token, replacement);
  return { content: content.trim(), photos, embeds, anchors: [...new Set(anchors)], exceptions, text: plainText(document) };
}

function escapeHtml(value = '') {
  return String(value).replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

export function sanitizeCommentHtml(rawHtml, { title = 'comment' } = {}) {
  const exceptions = [];
  const { document } = parseHTML(`<html><body>${rawHtml}</body></html>`);
  sanitizeActiveMarkup(document, title, exceptions);
  for (const element of [...document.querySelectorAll('object,embed,iframe,video,audio,form,svg,math')]) {
    const source = attr(element, 'src') || attr(element, 'href');
    const replacement = document.createElement('span');
    replacement.textContent = source ? ` [Medieindhold: ${source}]` : ' [Medieindhold udeladt]';
    element.replaceWith(replacement);
    exceptions.push({ title, kind: 'comment-active-embed', detail: source || element.localName });
  }
  for (const link of [...document.querySelectorAll('a[href]')]) {
    const href = attr(link, 'href');
    if (/^\s*javascript:/i.test(href)) link.removeAttribute('href');
  }
  return { html: document.body.innerHTML.trim(), exceptions };
}

function yamlString(value) {
  return JSON.stringify(String(value ?? ''));
}

function writeFrontMatter(entry) {
  const lines = [
    '---',
    `title: ${yamlString(entry.title)}`,
    `date: ${yamlString(entry.frontmatterDate || entry.date)}`,
    `url: ${yamlString(entry.url)}`,
    `description: ${yamlString(entry.description || '')}`,
    `sourceId: ${yamlString(entry.id)}`,
  ];
  if (entry.thumbnail) lines.push(`thumbnail: ${yamlString(entry.thumbnail)}`);
  if (entry.aliases?.length) {
    lines.push('aliases:');
    for (const alias of entry.aliases) lines.push(`  - ${yamlString(alias)}`);
  }
  if (entry.comments.length) {
    lines.push('comments:');
    for (const comment of entry.comments) {
      lines.push(`  - name: ${yamlString(comment.name)}`);
      lines.push(`    date: ${yamlString(comment.date)}`);
      lines.push(`    html: ${yamlString(comment.html)}`);
    }
  }
  lines.push('---', '');
  return lines.join('\n');
}

function publicAuthor(entry) {
  const author = entry.getElementsByTagNameNS(ATOM, 'author')[0];
  const name = author ? text(author, ATOM, 'name') : '';
  return name || 'Anonym';
}

function originalUrlPath(entry) {
  const path = text(entry, BLOGGER, 'filename');
  if (!path.startsWith('/') || !path.endsWith('.html') || path.includes('..') || path.includes('\\')) {
    throw new Error(`Missing or unsafe Blogger filename for ${text(entry, ATOM, 'title') || text(entry, ATOM, 'id')}: ${path}`);
  }
  return path;
}

function parseInputComments(xml) {
  return xmlEntries(xml).filter(entry => text(entry, BLOGGER, 'type') === 'COMMENT' && text(entry, BLOGGER, 'status') === 'LIVE');
}

function commentRecord(entry, exceptions) {
  const title = text(entry, ATOM, 'id');
  const content = entry.getElementsByTagNameNS(ATOM, 'content')[0]?.textContent ?? '';
  const clean = sanitizeCommentHtml(content, { title });
  exceptions.push(...clean.exceptions);
  return {
    id: text(entry, ATOM, 'id'),
    parent: text(entry, BLOGGER, 'parent'),
    name: publicAuthor(entry),
    date: text(entry, ATOM, 'published') || text(entry, BLOGGER, 'created'),
    html: clean.html,
  };
}

const zipListingCache = new Map();
function zipFiles(zipPath) {
  if (zipListingCache.has(zipPath)) return zipListingCache.get(zipPath);
  try {
    const files = execFileSync('unzip', ['-Z1', zipPath], { encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 })
      .split(/\r?\n/)
      .filter(path => path.startsWith('Takeout/Blogger/Albums/Ghana 2010/') && !path.endsWith('/') && !path.endsWith('.json'));
    zipListingCache.set(zipPath, files);
    return files;
  } catch (error) {
    throw new Error(`Could not list Ghana 2010 Takeout media in ${zipPath}: ${error.message}`);
  }
}

function mediaFromTakeout(zipPath, mediaName) {
  if (!zipPath) return null;
  const matches = zipFiles(zipPath).filter(path => basename(path) === mediaName);
  if (!matches.length) return null;
  try {
    return execFileSync('unzip', ['-p', zipPath, matches[0]], { maxBuffer: 30 * 1024 * 1024 });
  } catch (error) {
    throw new Error(`Could not extract matched Takeout photo ${matches[0]}: ${error.message}`);
  }
}

async function fetchImage(source) {
  let error;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const response = await fetch(source, { redirect: 'follow', signal: AbortSignal.timeout(30000), headers: { 'user-agent': 'ghana2010-archive-import/1.0' } });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const type = response.headers.get('content-type') || '';
      if (!type.startsWith('image/')) throw new Error(`Expected image response, got ${type || 'unknown content type'}`);
      const bytes = Buffer.from(await response.arrayBuffer());
      if (!bytes.length) throw new Error('Empty image response');
      return bytes;
    } catch (caught) {
      error = caught;
      if (attempt < 2) await new Promise(resolve => setTimeout(resolve, 400 * (attempt + 1)));
    }
  }
  throw error;
}

async function savePhoto(photo, bundleDir, zipPath, exceptions, title) {
  const target = join(bundleDir, photo.file);
  let bytes = mediaFromTakeout(zipPath, photo.file);
  if (bytes) {
    photo.provenance = 'Takeout Blogger album; exact filename match in Ghana 2010 album';
  } else {
    try {
      bytes = await fetchImage(photo.source);
      photo.provenance = 'Downloaded from original Blogger image URL';
    } catch (error) {
      exceptions.push({ title, kind: 'unavailable-image', detail: `${photo.source} (${error.message})` });
      photo.provenance = 'Remote source unavailable; original source URL retained';
      return false;
    }
  }
  await mkdir(bundleDir, { recursive: true });
  await writeFile(target, bytes);
  return true;
}

function summarize(rootEntries, comments, imported, exceptions, downloadable, photoCount) {
  const commentsByParent = new Map();
  for (const comment of comments) {
    const list = commentsByParent.get(comment.parent) ?? [];
    list.push(comment);
    commentsByParent.set(comment.parent, list);
  }
  const counts = {
    livePostsInTakeout: rootEntries.filter(entry => text(entry, BLOGGER, 'type') === 'POST' && text(entry, BLOGGER, 'status') === 'LIVE').length,
    livePagesInTakeout: rootEntries.filter(entry => text(entry, BLOGGER, 'type') === 'PAGE' && text(entry, BLOGGER, 'status') === 'LIVE').length,
    excludedDraftPosts: rootEntries.filter(entry => text(entry, BLOGGER, 'type') === 'POST' && text(entry, BLOGGER, 'status') === 'DRAFT').length,
    liveCommentsInTakeout: comments.length,
    importedComments: imported.reduce((sum, entry) => sum + entry.comments.length, 0),
    unassociatedComments: comments.filter(comment => !imported.some(entry => entry.id === text(comment, BLOGGER, 'parent'))).length,
    articleImages: photoCount,
    localizedImages: downloadable,
    takeoutAlbumMatches: imported.reduce((sum, entry) => sum + entry.photos.filter(photo => photo.provenance?.startsWith('Takeout')).length, 0),
    downloadedImages: imported.reduce((sum, entry) => sum + entry.photos.filter(photo => photo.provenance?.startsWith('Downloaded')).length, 0),
    unavailableImages: imported.reduce((sum, entry) => sum + entry.photos.filter(photo => photo.provenance?.startsWith('Remote')).length, 0),
    youtubeEmbeds: imported.reduce((sum, entry) => sum + entry.embeds.filter(embed => embed.youtube).length, 0),
    mapEmbeds: imported.reduce((sum, entry) => sum + entry.embeds.filter(embed => embed.map).length, 0),
  };
  const distinct = new Map();
  for (const exception of exceptions) {
    const key = `${exception.kind}\0${exception.title}\0${exception.detail}`;
    distinct.set(key, exception);
  }
  return { counts, exceptions: [...distinct.values()] };
}

function inventoryEntry(entry) {
  return {
    id: entry.id,
    title: entry.title,
    date: entry.date,
    url: entry.url,
    bundle: entry.bundle,
    internalLinks: entry.internalLinks,
    anchors: entry.anchors,
    embeds: entry.embeds,
    photos: entry.photos.map(photo => ({
      file: encodeURI(photo.file),
      source: photo.source,
      provenance: photo.provenance,
      caption: photo.caption,
      alt: photo.alt,
    })),
    comments: entry.comments.length,
  };
}

async function main(args) {
  const options = { feed: DEFAULT_FEED, comments: DEFAULT_COMMENTS, zip: DEFAULT_ZIP, download: true };
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--feed') options.feed = args[++i];
    else if (arg === '--comments') options.comments = args[++i];
    else if (arg === '--takeout-zip') options.zip = args[++i];
    else if (arg === '--without-zip') options.zip = '';
    else if (arg === '--no-download') options.download = false;
    else if (arg === '--help') {
      console.log('Usage: node scripts/import-takeout-2010.mjs [--feed FILE] [--comments FILE] [--takeout-zip FILE] [--without-zip] [--no-download]');
      return;
    } else throw new Error(`Unknown option: ${arg}`);
  }

  const rootEntries = xmlEntries(await readFile(options.feed, 'utf8'));
  const supplemental = options.comments ? parseInputComments(await readFile(options.comments, 'utf8')) : [];
  const rootComments = rootEntries.filter(entry => text(entry, BLOGGER, 'type') === 'COMMENT' && text(entry, BLOGGER, 'status') === 'LIVE');
  const commentMap = new Map();
  for (const entry of [...rootComments, ...supplemental]) commentMap.set(text(entry, ATOM, 'id'), entry);
  const candidates = rootEntries.filter(entry => ['POST', 'PAGE'].includes(text(entry, BLOGGER, 'type')) && text(entry, BLOGGER, 'status') === 'LIVE');
  const paths = new Set(candidates.map(originalUrlPath));
  const exceptions = [];
  const imported = [];

  for (const source of candidates) {
    const id = text(source, ATOM, 'id');
    const url = originalUrlPath(source);
    const title = htmlUnescape(text(source, ATOM, 'title')) || '(uden titel)';
    const type = text(source, BLOGGER, 'type');
    const content = source.getElementsByTagNameNS(ATOM, 'content')[0]?.textContent ?? '';
    const transformed = transformArticleHtml(content, { title, pageUrl: url, importedPaths: paths });
    exceptions.push(...transformed.exceptions);
    const date = text(source, ATOM, 'published') || text(source, BLOGGER, 'created');
    if (!date || Number.isNaN(Date.parse(date))) throw new Error(`Missing/invalid publish date for ${title} (${url}): ${date}`);
    const prefix = type === 'POST' ? 'posts' : 'pages';
    const bundlePath = `${prefix}/${url.replace(/^\//, '')}`;
    const bundleDir = resolve('content', bundlePath);
    const sourceComments = [...commentMap.values()]
      .filter(comment => text(comment, BLOGGER, 'parent') === id)
      .filter(comment => text(comment, BLOGGER, 'status') === 'LIVE')
      .map(comment => commentRecord(comment, exceptions))
      .sort((a, b) => Date.parse(a.date) - Date.parse(b.date));
    const mappedComments = sourceComments.map(({ name, date: commentDate, html }) => ({ name, date: commentDate, html }));
    const files = [];
    for (const photo of transformed.photos) {
      if (!options.download) {
        exceptions.push({ title, kind: 'image-download-disabled', detail: `${photo.file} remains a remote source in the importer output unless supplied separately.` });
        continue;
      }
      const saved = await savePhoto(photo, bundleDir, options.zip, exceptions, title);
      if (saved) files.push(photo.file);
    }
    const description = htmlUnescape(text(source, BLOGGER, 'metaDescription'));
    const entry = {
      id, title, date, frontmatterDate: dateInSiteTimeZone(date), url, type,
      bundle: bundlePath,
      bundleDir,
      description,
      content: transformed.content,
      photos: transformed.photos,
      embeds: transformed.embeds,
      anchors: transformed.anchors,
      comments: mappedComments,
      internalLinks: [],
    };
    entry.internalLinks = [...new Set([...entry.content.matchAll(/href="(\/[^"#?]*)(?:[?#][^"]*)?"/g)].map(match => match[1]).filter(path => paths.has(path)))];
    entry.thumbnail = files[0] ?? '';
    entry.aliases = LEGACY_REDIRECTS.filter(redirect => redirect.to === url).map(redirect => redirect.from);
    const originalBody = url === '/p/billeder.html'
      ? '{{< album-grid >}}'
      : `{{< rawhtml >}}\n${restoreAlbums(entry.content)}\n{{< /rawhtml >}}`;
    const markdown = writeFrontMatter(entry) + originalBody + (entry.comments.length ? '\n\n{{< archive-comments >}}\n' : '\n');
    await mkdir(bundleDir, { recursive: true });
    await writeFile(join(bundleDir, 'index.md'), markdown);
    imported.push(entry);
  }

  // Original Blogger image sources that could not be fetched remain recorded in source fields and report.
  const rendered = imported.map(inventoryEntry);
  await mkdir('docs', { recursive: true });
  await writeFile('docs/blogger-inventory.json', `${JSON.stringify({ origin: SITE_ORIGIN, legacyRedirects: LEGACY_REDIRECTS, entries: rendered }, null, 2)}\n`);
  const allComments = [...commentMap.values()];
  const stats = summarize(rootEntries, allComments, imported, exceptions, imported.reduce((sum, entry) => sum + entry.photos.filter(photo => photo.provenance?.startsWith('Takeout') || photo.provenance?.startsWith('Downloaded')).length, 0), imported.reduce((sum, entry) => sum + entry.photos.length, 0));
  const report = {
    generatedAt: new Date().toISOString(),
    source: 'Google Takeout Blogger export for Ghana 2010; only LIVE posts/pages and LIVE comments attached to those published entries are published.',
    sourceFiles: { blogsAtom: basename(options.feed), commentsAtom: options.comments ? basename(options.comments) : null, takeoutZip: options.zip ? basename(options.zip) : null },
    counts: stats.counts,
    displayTimeZone: SITE_TIME_ZONE,
    legacyRedirects: LEGACY_REDIRECTS,
    commentsPolicy: 'Includes public comment display names (or “Anonym” when the export has no name), published timestamps, and sanitized public text only. Email, IP, profile URI, comment IDs, drafts, and comments without a published parent are omitted.',
    mediaPolicy: 'Exact-basename matches from Takeout/Blogger/Albums/Ghana 2010 are preferred. Other Blogger-hosted images are downloaded from the original high-resolution image URL. Every source URL is retained in the public inventory; unsupported media gets a source-link fallback and an exception entry.',
    exceptions: stats.exceptions,
  };
  await writeFile('docs/import-report.json', `${JSON.stringify(report, null, 2)}\n`);
  console.log(`Imported ${stats.counts.livePostsInTakeout} live posts and ${stats.counts.livePagesInTakeout} live pages; attached ${stats.counts.importedComments} comments; localized ${stats.counts.localizedImages}/${stats.counts.articleImages} article images; preserved ${stats.counts.youtubeEmbeds} YouTube embeds and ${stats.counts.mapEmbeds} map embeds.`);
  if (stats.exceptions.length) console.log(`Import recorded ${stats.exceptions.length} distinct exceptions in docs/import-report.json.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    await main(process.argv.slice(2));
  } catch (error) {
    console.error(error.stack || error.message);
    process.exitCode = 1;
  }
}

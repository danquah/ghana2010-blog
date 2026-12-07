import { readFile, readdir, stat } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';
import { DOMParser } from '@xmldom/xmldom';
import { parseHTML } from 'linkedom';

const DEFAULT_ALBUM_PREFIX = 'Takeout/Blogger/Albums/Ghana 2010/';

function parseArgs(args) {
  const options = {};
  for (let index = 0; index < args.length; index += 1) {
    const argument = args[index];
    if (!argument.startsWith('--')) throw new Error('Expected named command-line options.');
    const name = argument.slice(2);
    if (['help', 'no-inventory'].includes(name)) {
      options[name] = true;
      continue;
    }
    if (!['blogs', 'comments', 'album', 'inventory', 'output'].includes(name) || !args[index + 1] || args[index + 1].startsWith('--')) {
      throw new Error(`Invalid or missing value for --${name}.`);
    }
    options[name] = args[++index];
  }
  return options;
}

function childElement(element, name) {
  return [...element.childNodes].find(child => child.nodeType === 1 && child.localName === name) ?? null;
}

function textOf(element, name) {
  return childElement(element, name)?.textContent?.trim() ?? '';
}

function parseFeed(xml) {
  const parserErrors = [];
  const document = new DOMParser({ onError(level) { parserErrors.push(level); } }).parseFromString(xml, 'application/xml');
  if (parserErrors.some(level => level === 'error' || level === 'fatalError') || !document.documentElement || document.documentElement.localName !== 'feed') {
    throw new Error('Could not parse an Atom feed. Source contents are intentionally omitted from errors.');
  }
  return [...document.documentElement.childNodes]
    .filter(node => node.nodeType === 1 && node.localName === 'entry')
    .map(node => {
      const type = textOf(node, 'type').toUpperCase();
      const status = textOf(node, 'status').toUpperCase();
      const inspectBody = status === 'LIVE' && (['POST', 'PAGE'].includes(type) || type === 'COMMENT');
      const content = inspectBody ? childElement(node, 'content') : null;
      return {
        id: textOf(node, 'id'),
        parent: textOf(node, 'parent'),
        type,
        status,
        filename: status === 'LIVE' && ['POST', 'PAGE'].includes(type) ? textOf(node, 'filename') : '',
        published: status === 'LIVE' && type === 'POST' ? textOf(node, 'published') : '',
        // Author and title elements are never read; draft bodies are never read.
        content: content?.getAttribute('type') === 'html' ? content.textContent : content?.textContent ?? '',
      };
    });
}

function countBy(items, keyOf) {
  const counts = {};
  for (const item of items) {
    const key = keyOf(item);
    counts[key] = (counts[key] ?? 0) + 1;
  }
  return Object.fromEntries(Object.entries(counts).sort(([a], [b]) => a.localeCompare(b)));
}

function safeURL(raw, base = 'https://audit.invalid/') {
  try {
    return new URL(raw, base);
  } catch {
    return null;
  }
}

function routeOf(raw) {
  if (!raw?.trim()) return null;
  const url = safeURL(raw, 'https://source.invalid/');
  return url && ['http:', 'https:'].includes(url.protocol) ? url.pathname : null;
}

function imageBasename(raw) {
  const url = safeURL(raw);
  if (!url) return null;
  try {
    return decodeURIComponent(url.pathname.split('/').filter(Boolean).at(-1) ?? '').toLowerCase();
  } catch {
    return url.pathname.split('/').filter(Boolean).at(-1)?.toLowerCase() ?? '';
  }
}

function normalizedFilename(value) {
  return value.toLowerCase()
    .replace(/\(\d+\)(?=\.|$)/g, '')
    .replace(/(\.(?:jpe?g|png|gif|webp|bmp|heic|tiff?))\1$/i, '$1')
    .replace(/[^a-z0-9]/g, '');
}

function extensionOf(filename) {
  return filename.replace(/\(\d+\)$/, '').split('.').at(-1).toLowerCase();
}

function inspectPublishedContent(entries, albumNames, redirects = []) {
  const published = entries.filter(entry => ['POST', 'PAGE'].includes(entry.type) && entry.status === 'LIVE');
  const featureCounts = {
    publishedEntries: published.length,
    images: 0,
    imagesWithAlt: 0,
    imagesWithoutAlt: 0,
    imagesInsideTables: 0,
    imagesInsideLinks: 0,
    imagesInsideLinksWithoutAlt: 0,
    imageLinkAnchorsWithoutText: 0,
    semanticCaptionElements: 0,
    elementsWithId: 0,
    fragmentLinks: 0,
    tables: 0,
    objectEmbeds: 0,
    embedElements: 0,
    legacyYoutubeFlashEmbeds: 0,
    iframeEmbeds: 0,
    videoOrAudioElements: 0,
    srcsetAttributes: 0,
  };
  const hostCounts = { anchorHosts: {}, imageHosts: {}, embedHosts: {} };
  let internalLinkTargetCount = 0;
  let internalFragmentTargetCount = 0;
  let definedAnchorCount = 0;
  let redirectedInternalLinkTargetCount = 0;
  const filenameSet = new Set(albumNames.map(name => normalizedFilename(name)));
  let albumBasenameMatches = 0;
  let albumBasenameUnmatched = 0;
  const routes = published.map(entry => routeOf(entry.filename)).filter(Boolean);
  const sourceRouteSet = new Set(routes);
  // A dated Blogger archive can redirect only when it contains exactly one
  // published post and the recorded destination is that post. No generic waiver.
  const verifiedRedirects = new Set(redirects.filter(redirect => {
    const match = redirect.from?.match(/^\/(\d{4})_(\d{2})_(\d{2})_archive\.html$/);
    if (!match || redirect.reason !== 'single-post-daily-archive') return false;
    const day = `${match[1]}-${match[2]}-${match[3]}`;
    const posts = published.filter(entry => entry.type === 'POST' && entry.published.startsWith(day));
    return posts.length === 1 && routeOf(posts[0].filename) === redirect.to;
  }).map(redirect => redirect.from));
  let mappedInternalLinkTargetCount = 0;
  let unmappedInternalLinkTargetCount = 0;

  function recordHost(target, raw, base) {
    const url = safeURL(raw, base);
    if (!url || !['http:', 'https:'].includes(url.protocol)) return;
    target[url.hostname] = (target[url.hostname] ?? 0) + 1;
  }

  for (const entry of published) {
    const route = routeOf(entry.filename);
    const internalTargetsForEntry = new Set();
    const mappedInternalTargetsForEntry = new Set();
    const unmappedInternalTargetsForEntry = new Set();
    const redirectedInternalTargetsForEntry = new Set();
    const fragmentTargetsForEntry = new Set();
    const { document } = parseHTML(entry.content);
    featureCounts.tables += document.querySelectorAll('table').length;
    featureCounts.objectEmbeds += document.querySelectorAll('object').length;
    featureCounts.embedElements += document.querySelectorAll('embed').length;
    featureCounts.iframeEmbeds += document.querySelectorAll('iframe').length;
    featureCounts.videoOrAudioElements += document.querySelectorAll('video, audio').length;
    featureCounts.semanticCaptionElements += document.querySelectorAll('figure, figcaption, caption, .tr-caption-container, .tr-caption').length;
    featureCounts.elementsWithId += document.querySelectorAll('[id]').length;
    definedAnchorCount += new Set([...document.querySelectorAll('[id], a[name]')]
      .map(node => node.getAttribute('id') || node.getAttribute('name')).filter(Boolean)).size;

    for (const image of document.querySelectorAll('img')) {
      featureCounts.images += 1;
      if (image.hasAttribute('alt')) featureCounts.imagesWithAlt += 1;
      else featureCounts.imagesWithoutAlt += 1;
      if (image.closest('table')) featureCounts.imagesInsideTables += 1;
      if (image.getAttribute('srcset')) featureCounts.srcsetAttributes += 1;
      const source = image.getAttribute('src');
      if (source) {
        recordHost(hostCounts.imageHosts, source, `https://ghana2010.danquah.dk${route ?? '/'}`);
        if (filenameSet.has(normalizedFilename(imageBasename(source) ?? ''))) albumBasenameMatches += 1;
        else albumBasenameUnmatched += 1;
      }
      const anchor = image.closest('a[href]');
      if (anchor) {
        featureCounts.imagesInsideLinks += 1;
        if (!image.hasAttribute('alt')) featureCounts.imagesInsideLinksWithoutAlt += 1;
        if (!(anchor.textContent ?? '').trim()) featureCounts.imageLinkAnchorsWithoutText += 1;
      }
    }

    for (const anchor of document.querySelectorAll('a[href]')) {
      const href = anchor.getAttribute('href');
      const url = safeURL(href, `https://ghana2010.danquah.dk${route ?? '/'}`);
      if (!url) continue;
      recordHost(hostCounts.anchorHosts, href, `https://ghana2010.danquah.dk${route ?? '/'}`);
      if (url.hostname === 'ghana2010.danquah.dk') {
        const target = `${url.pathname}${url.search}${url.hash}`;
        internalTargetsForEntry.add(target);
        if (sourceRouteSet.has(url.pathname)) mappedInternalTargetsForEntry.add(target);
        else if (verifiedRedirects.has(url.pathname)) redirectedInternalTargetsForEntry.add(target);
        else unmappedInternalTargetsForEntry.add(target);
        if (url.hash) fragmentTargetsForEntry.add(url.hash.slice(1));
      }
      if (url.hash) featureCounts.fragmentLinks += 1;
    }
    internalLinkTargetCount += internalTargetsForEntry.size;
    mappedInternalLinkTargetCount += mappedInternalTargetsForEntry.size;
    unmappedInternalLinkTargetCount += unmappedInternalTargetsForEntry.size;
    redirectedInternalLinkTargetCount += redirectedInternalTargetsForEntry.size;
    internalFragmentTargetCount += fragmentTargetsForEntry.size;
    for (const selector of ['object[data]', 'object', 'embed[src]', 'iframe[src]']) {
      for (const element of document.querySelectorAll(selector)) {
        if (selector === 'object' && element.hasAttribute('data')) continue;
        const source = element.getAttribute('data') ?? element.getAttribute('src');
        if (!source) continue;
        recordHost(hostCounts.embedHosts, source, `https://ghana2010.danquah.dk${route ?? '/'}`);
        if (selector === 'embed[src]') {
          const url = safeURL(source);
          if (url?.hostname === 'www.youtube.com' && url.pathname.startsWith('/v/')) featureCounts.legacyYoutubeFlashEmbeds += 1;
        }
      }
    }
  }

  const uniqueRoutes = new Set(routes);
  return {
    features: featureCounts,
    hosts: Object.fromEntries(Object.entries(hostCounts).map(([key, counts]) => [key, Object.fromEntries(Object.entries(counts).sort(([a], [b]) => a.localeCompare(b))) ])),
    internalLinks: {
      perEntryLegacyHostDestinations: internalLinkTargetCount,
      perEntryTargetsMappedToLiveRoutes: mappedInternalLinkTargetCount,
      perEntryTargetsNotMappedToLiveRoutes: unmappedInternalLinkTargetCount,
      perEntryTargetsMappedViaVerifiedRedirects: redirectedInternalLinkTargetCount,
      perEntryFragmentTargets: internalFragmentTargetCount,
      perEntryDefinedAnchors: definedAnchorCount,
    },
    routes: {
      livePublishedEntriesWithRoute: routes.length,
      uniqueLivePublishedRoutes: uniqueRoutes.size,
      duplicateLivePublishedRoutes: routes.length - uniqueRoutes.size,
      pageRoutes: published.filter(entry => entry.type === 'PAGE' && routeOf(entry.filename)).length,
      publishedPageRoutes: published.filter(entry => entry.type === 'PAGE').map(entry => routeOf(entry.filename)).filter(Boolean).sort(),
    },
    routeList: routes,
    albumComparison: {
      albumFiles: albumNames.length,
      albumFilesByExtension: countBy(albumNames, extensionOf),
      imageSrcBasenameMatches: albumBasenameMatches,
      imageSrcBasenameUnmatched: albumBasenameUnmatched,
      method: 'Case-insensitive exact filename-basename comparison after removing Blogger duplicate suffixes; this is only a heuristic, not evidence that unmatched images are absent.',
    },
  };
}

function compareInventory(routes, inventory, features, sourceInternalLinks) {
  if (!inventory) return { available: false };
  const sourceRoutes = new Set(routes);
  const importedRoutes = inventory.entries.map(entry => routeOf(entry.url)).filter(Boolean);
  const importedRouteSet = new Set(importedRoutes);
  const missingCount = [...sourceRoutes].filter(route => !importedRouteSet.has(route)).length;
  const extraCount = [...importedRouteSet].filter(route => !sourceRoutes.has(route)).length;
  const duplicateCount = importedRoutes.length - importedRouteSet.size;
  const hasMediaInventory = inventory.entries.every(entry => ['photos', 'embeds', 'anchors', 'internalLinks'].every(key => Array.isArray(entry[key])));
  const media = hasMediaInventory ? {
    available: true,
    sourcePhotos: features.images,
    inventoryPhotos: inventory.entries.reduce((total, entry) => total + entry.photos.length, 0),
    sourceEmbeds: features.embedElements + features.iframeEmbeds,
    inventoryEmbeds: inventory.entries.reduce((total, entry) => total + entry.embeds.length, 0),
    sourceInternalLinkTargets: sourceInternalLinks.perEntryTargetsMappedToLiveRoutes + sourceInternalLinks.perEntryTargetsMappedViaVerifiedRedirects,
    sourceUnmappedInternalLinkTargets: sourceInternalLinks.perEntryTargetsNotMappedToLiveRoutes,
    inventoryInternalLinkTargets: inventory.entries.reduce((total, entry) => total + entry.internalLinks.length, 0),
    sourceDefinedAnchors: sourceInternalLinks.perEntryDefinedAnchors,
    inventoryDefinedAnchors: inventory.entries.reduce((total, entry) => total + entry.anchors.length, 0),
  } : { available: false };
  if (media.available) {
    media.photosMatch = media.sourcePhotos === media.inventoryPhotos;
    media.embedsMatch = media.sourceEmbeds === media.inventoryEmbeds;
    media.internalLinkTargetsMatch = media.sourceInternalLinkTargets === media.inventoryInternalLinkTargets;
    media.definedAnchorsMatch = media.sourceDefinedAnchors === media.inventoryDefinedAnchors;
  }
  const routesComplete = missingCount === 0 && extraCount === 0 && duplicateCount === 0 && routes.length === sourceRoutes.size;
  const mediaComplete = !media.available || (
    ['photosMatch', 'embedsMatch', 'internalLinkTargetsMatch', 'definedAnchorsMatch'].every(key => media[key]) &&
    media.sourceUnmappedInternalLinkTargets === 0
  );
  return {
    available: true,
    complete: routesComplete && mediaComplete,
    routesComplete,
    sourcePublishedRoutes: routes.length,
    inventoryRoutes: importedRoutes.length,
    missingCount,
    extraCount,
    duplicateCount,
    media,
  };
}

export function audit2010Source({ blogsXml, commentsXml, albumNames = [], inventory = null }) {
  const blogs = parseFeed(blogsXml);
  const commentsFeed = parseFeed(commentsXml);
  const entries = [...blogs, ...commentsFeed];
  const typeStatusCounts = countBy(entries, entry => `${entry.type || 'UNKNOWN'} ${entry.status || 'UNKNOWN'}`);
  const publishedSourceEntries = blogs.filter(entry => ['POST', 'PAGE'].includes(entry.type) && entry.status === 'LIVE');
  const publishedById = new Map(publishedSourceEntries.map(entry => [entry.id, entry.type]));
  const drafts = blogs.filter(entry => ['POST', 'PAGE'].includes(entry.type) && entry.status !== 'LIVE');
  const liveComments = entries.filter(entry => entry.type === 'COMMENT' && entry.status === 'LIVE');
  const commentRecordsById = new Map();
  for (const [feed, records] of [['blogs', blogs], ['comments', commentsFeed]]) {
    let missingIdIndex = 0;
    for (const comment of records.filter(entry => entry.type === 'COMMENT' && entry.status === 'LIVE')) {
      const key = comment.id || `missing-id:${feed}:${missingIdIndex++}`;
      if (!commentRecordsById.has(key)) commentRecordsById.set(key, []);
      commentRecordsById.get(key).push({ feed, comment });
    }
  }
  const duplicateGroups = [...commentRecordsById.values()].filter(group => group.length > 1);
  let conflictingDuplicateGroups = 0;
  for (const group of duplicateGroups) {
    const first = group[0].comment;
    const fingerprint = value => createHash('sha256').update(value).digest('hex');
    if (group.some(({ comment }) => comment.parent !== first.parent || comment.status !== first.status || fingerprint(comment.content) !== fingerprint(first.content))) {
      conflictingDuplicateGroups += 1;
    }
  }
  const uniqueLiveComments = [...commentRecordsById.values()].map(group => group[0].comment);
  const parentKinds = countBy(uniqueLiveComments, comment => {
    if (publishedById.has(comment.parent)) return `LIVE_${publishedById.get(comment.parent)}`;
    const draftId = drafts.find(entry => entry.id === comment.parent);
    if (draftId) return 'DRAFT_PARENT';
    return comment.parent ? 'UNRESOLVED_PARENT' : 'MISSING_PARENT';
  });

  const contentAudit = inspectPublishedContent(blogs, albumNames, inventory?.legacyRedirects ?? []);
  const inventoryCoverage = compareInventory(contentAudit.routeList, inventory, contentAudit.features, contentAudit.internalLinks);
  // Raw post routes are used only for the coverage comparison; page routes remain explicit for migration.
  delete contentAudit.routeList;

  return {
    schemaVersion: 1,
    sourceCounts: {
      blogsFeedEntries: blogs.length,
      commentsFeedEntries: commentsFeed.length,
      byTypeAndStatus: typeStatusCounts,
      publishedPosts: blogs.filter(entry => entry.type === 'POST' && entry.status === 'LIVE').length,
      publishedPages: blogs.filter(entry => entry.type === 'PAGE' && entry.status === 'LIVE').length,
      draftsExcluded: drafts.length,
      publishedPostsByArchiveMonth: countBy(
        blogs.filter(entry => entry.type === 'POST' && entry.status === 'LIVE'),
        entry => routeOf(entry.filename)?.match(/^\/(\d{4})\/(\d{2})\//)?.slice(1).join('-') ?? 'unrouted',
      ),
    },
    comments: {
      liveRecordsAcrossFeeds: liveComments.length,
      uniqueLiveCommentsAfterIdDeduplication: commentRecordsById.size,
      duplicateIdsAcrossFeeds: duplicateGroups.filter(group => new Set(group.map(record => record.feed)).size > 1).length,
      duplicateGroupsWithConflictingParentStatusOrContent: conflictingDuplicateGroups,
      parentOwnership: parentKinds,
    },
    contentAudit,
    inventoryCoverage,
    privacy: {
      includesSourceTitles: false,
      includesDraftTitlesOrBodies: false,
      includesAuthorNamesOrEmails: false,
      includesRawFeedContent: false,
      includesMediaExif: false,
      includesSourceEntryIds: false,
    },
  };
}

export async function collectAlbumNames(albumPath) {
  if (!albumPath) return [];
  const info = await stat(albumPath).catch(() => null);
  if (!info) throw new Error('Album input is unavailable.');
  if (info.isDirectory()) {
    const names = [];
    for (const entry of await readdir(albumPath, { withFileTypes: true, recursive: true })) {
      if (entry.isFile() && !entry.name.endsWith('.json')) names.push(entry.name);
    }
    return names;
  }
  try {
    return execFileSync('unzip', ['-Z1', albumPath], { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 })
      .split(/\r?\n/)
      .filter(name => name.startsWith(DEFAULT_ALBUM_PREFIX) && !name.endsWith('/') && !name.endsWith('.json'))
      .map(name => name.slice(DEFAULT_ALBUM_PREFIX.length));
  } catch {
    throw new Error('Could not list the Ghana 2010 album archive. Source contents are intentionally omitted from errors.');
  }
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    console.log('Usage: node scripts/audit-2010-source.mjs --blogs FILE --comments FILE --album FILE_OR_DIR [--inventory FILE] --output FILE');
    return;
  }
  if (!options.blogs || !options.comments || !options.album) {
    throw new Error('Required: --blogs, --comments, and --album. Use --help for usage.');
  }
  const [blogsXml, commentsXml, albumNames] = await Promise.all([
    readFile(options.blogs, 'utf8'),
    readFile(options.comments, 'utf8'),
    collectAlbumNames(options.album),
  ]);
  const inventoryPath = options['no-inventory'] ? null : options.inventory ?? 'docs/blogger-inventory.json';
  let inventory = null;
  if (inventoryPath) {
    try {
      inventory = JSON.parse(await readFile(inventoryPath, 'utf8'));
    } catch (error) {
      if (error.code !== 'ENOENT') throw new Error('Could not read the inventory JSON. Its contents are intentionally omitted from errors.');
    }
  }
  const report = audit2010Source({ blogsXml, commentsXml, albumNames, inventory });
  const output = options.output ?? 'docs/source-audit.json';
  await import('node:fs/promises').then(({ mkdir, writeFile }) => mkdir(resolve(output, '..'), { recursive: true }).then(() => writeFile(output, `${JSON.stringify(report, null, 2)}\n`)));
  console.log(`Wrote aggregate source audit to ${output}.`);
  console.log(`Found ${report.sourceCounts.publishedPosts} live posts, ${report.sourceCounts.publishedPages} live pages, ${report.sourceCounts.draftsExcluded} excluded drafts, and ${report.comments.uniqueLiveCommentsAfterIdDeduplication} unique live comments.`);
  if (report.inventoryCoverage.available && !report.inventoryCoverage.complete) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    await main();
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}

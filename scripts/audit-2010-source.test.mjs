import test from 'node:test';
import assert from 'node:assert/strict';
import { audit2010Source } from './audit-2010-source.mjs';

const escapeXML = value => value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');

function entry({ id, type, status = 'LIVE', filename = '', parent = '', title = 'Public fixture title', body = '' }) {
  return `<entry><id>${id}</id>${parent ? `<blogger:parent>${parent}</blogger:parent>` : ''}<blogger:type>${type}</blogger:type><blogger:status>${status}</blogger:status><author><name>PRIVATE_AUTHOR_SHOULD_NOT_ESCAPE</name><email>private@example.invalid</email></author>${title ? `<title>${title}</title>` : ''}<content type="html">${escapeXML(body)}</content>${filename ? `<blogger:filename>${filename}</blogger:filename>` : ''}</entry>`;
}

const postId = 'tag:blogger.com,1999:blog-123.post-1';
const pageId = 'tag:blogger.com,1999:blog-123.post-2';
const commentId = 'tag:blogger.com,1999:blog-123.post-3';
const unknownCommentId = 'tag:blogger.com,1999:blog-123.post-4';
const draftId = 'tag:blogger.com,1999:blog-123.post-5';
const postBody = [
  '<table><tr><td><a href="https://blogger.googleusercontent.com/photo.jpg"><img src="https://blogger.googleusercontent.com/photo.jpg" alt="fixture"></a></td></tr></table>',
  '<a href="#historic">jump</a><span id="historic">target</span>',
  '<object data="https://www.youtube.com/v/fixture"><param name="movie"></param><embed src="https://www.youtube.com/v/fixture"></object>',
  '<iframe src="https://maps.google.dk/maps"></iframe>',
  '<a href="http://ghana2010.danquah.dk/2010/01/post.html">old internal link</a>',
  '<a href="https://picasaweb.google.com/album">legacy photo album</a>',
].join('');
const blogsXml = `<?xml version="1.0"?><feed xmlns="http://www.w3.org/2005/Atom" xmlns:blogger="http://schemas.google.com/blogger/2008"><title>Private feed title</title>${entry({ id: postId, type: 'POST', filename: '/2010/01/post.html', body: postBody })}${entry({ id: pageId, type: 'PAGE', filename: '/p/archive-page.html', body: '<img src="https://blogger.googleusercontent.com/no-copy.jpg">' })}${entry({ id: draftId, type: 'POST', status: 'DRAFT', filename: '/2010/02/private-draft-slug.html', title: 'PRIVATE_DRAFT_TITLE_SHOULD_NOT_ESCAPE', body: '<p>PRIVATE_DRAFT_BODY_SHOULD_NOT_ESCAPE</p>' })}${entry({ id: commentId, type: 'COMMENT', parent: postId, title: '', body: '<p>private comment text is not part of this audit</p>' })}</feed>`;
const commentsXml = `<?xml version="1.0"?><feed xmlns="http://www.w3.org/2005/Atom" xmlns:blogger="http://schemas.google.com/blogger/2008">${entry({ id: commentId, type: 'COMMENT', parent: postId, title: '', body: '<p>private comment text is not part of this audit</p>' })}${entry({ id: unknownCommentId, type: 'COMMENT', parent: 'tag:other-blog:missing', title: '', body: '<p>unresolved parent fixture</p>' })}</feed>`;

const completeInventory = {
  entries: [
    { url: '/2010/01/post.html', title: 'A title not copied to the report', photos: ['photo'], embeds: ['youtube', 'map'], anchors: ['historic'], internalLinks: ['/2010/01/post.html#historic', '/2010/01/post.html'] },
    { url: '/p/archive-page.html', title: 'A page title not copied to the report', photos: ['page-photo'], embeds: [], anchors: [], internalLinks: [] },
  ],
};

test('audit counts published coverage, deduplicates comments, and inspects legacy markup without leaking source fields', () => {
  const report = audit2010Source({
    blogsXml,
    commentsXml,
    albumNames: ['photo(1).jpg'],
    inventory: completeInventory,
  });
  assert.equal(report.sourceCounts.publishedPosts, 1);
  assert.equal(report.sourceCounts.publishedPages, 1);
  assert.equal(report.sourceCounts.draftsExcluded, 1);
  assert.deepEqual(report.sourceCounts.publishedPostsByArchiveMonth, { '2010-01': 1 });
  assert.equal(report.sourceCounts.byTypeAndStatus['POST DRAFT'], 1);
  assert.equal(report.comments.liveRecordsAcrossFeeds, 3);
  assert.equal(report.comments.uniqueLiveCommentsAfterIdDeduplication, 2);
  assert.equal(report.comments.duplicateIdsAcrossFeeds, 1);
  assert.equal(report.comments.duplicateGroupsWithConflictingParentStatusOrContent, 0);
  assert.deepEqual(report.comments.parentOwnership, { LIVE_POST: 1, UNRESOLVED_PARENT: 1 });
  assert.equal(report.contentAudit.features.publishedEntries, 2);
  assert.equal(report.contentAudit.features.images, 2);
  assert.equal(report.contentAudit.features.imagesInsideTables, 1);
  assert.equal(report.contentAudit.features.imagesInsideLinks, 1);
  assert.equal(report.contentAudit.features.imagesInsideLinksWithoutAlt, 0);
  assert.equal(report.contentAudit.features.objectEmbeds, 1);
  assert.equal(report.contentAudit.features.embedElements, 1);
  assert.equal(report.contentAudit.features.legacyYoutubeFlashEmbeds, 1);
  assert.equal(report.contentAudit.features.iframeEmbeds, 1);
  assert.equal(report.contentAudit.features.fragmentLinks, 1);
  assert.equal(report.contentAudit.albumComparison.imageSrcBasenameMatches, 1);
  assert.deepEqual(report.contentAudit.routes.publishedPageRoutes, ['/p/archive-page.html']);
  assert.equal(report.inventoryCoverage.complete, true);
  assert.deepEqual(report.contentAudit.internalLinks, {
    perEntryLegacyHostDestinations: 2,
    perEntryTargetsMappedToLiveRoutes: 2,
    perEntryTargetsNotMappedToLiveRoutes: 0,
    perEntryTargetsMappedViaVerifiedRedirects: 0,
    perEntryFragmentTargets: 1,
    perEntryDefinedAnchors: 1,
  });
  assert.deepEqual(report.inventoryCoverage.media, {
    available: true,
    sourcePhotos: 2,
    inventoryPhotos: 2,
    sourceEmbeds: 2,
    inventoryEmbeds: 2,
    sourceInternalLinkTargets: 2,
    sourceUnmappedInternalLinkTargets: 0,
    inventoryInternalLinkTargets: 2,
    sourceDefinedAnchors: 1,
    inventoryDefinedAnchors: 1,
    photosMatch: true,
    embedsMatch: true,
    internalLinkTargetsMatch: true,
    definedAnchorsMatch: true,
  });

  const serialized = JSON.stringify(report);
  for (const forbidden of [
    'PRIVATE_AUTHOR_SHOULD_NOT_ESCAPE',
    'private@example.invalid',
    'PRIVATE_DRAFT_TITLE_SHOULD_NOT_ESCAPE',
    'PRIVATE_DRAFT_BODY_SHOULD_NOT_ESCAPE',
    'private-draft-slug',
    'Private feed title',
    'Public fixture title',
    'A title not copied to the report',
    '/2010/01/post.html',
    'https://blogger.googleusercontent.com/photo.jpg',
    'private comment text',
    'tag:blogger.com',
  ]) assert.equal(serialized.includes(forbidden), false, `report leaked ${forbidden}`);
  assert.deepEqual(report.privacy, {
    includesSourceTitles: false,
    includesDraftTitlesOrBodies: false,
    includesAuthorNamesOrEmails: false,
    includesRawFeedContent: false,
    includesMediaExif: false,
    includesSourceEntryIds: false,
  });
});

test('inventory mismatches fail coverage without publishing route values', () => {
  const report = audit2010Source({
    blogsXml,
    commentsXml,
    albumNames: [],
    inventory: { entries: [{ url: '/2010/01/post.html' }, { url: '/extra.html' }] },
  });
  assert.equal(report.inventoryCoverage.complete, false);
  assert.equal(report.inventoryCoverage.missingCount, 1);
  assert.equal(report.inventoryCoverage.extraCount, 1);
  assert.equal(JSON.stringify(report.inventoryCoverage).includes('/extra.html'), false);
});

test('inventory media mismatches fail coverage even when all source routes are present', () => {
  const inventory = structuredClone(completeInventory);
  inventory.entries[0].photos.pop();
  const report = audit2010Source({ blogsXml, commentsXml, inventory });
  assert.equal(report.inventoryCoverage.routesComplete, true);
  assert.equal(report.inventoryCoverage.media.photosMatch, false);
  assert.equal(report.inventoryCoverage.complete, false);
});

test('defined IDs must be preserved even when no source link points at them', () => {
  const xml = blogsXml.replace('&lt;span id=&quot;historic&quot;&gt;', '&lt;span id=&quot;historic&quot;&gt;&lt;i id=&quot;incoming-only&quot;&gt;&lt;/i&gt;');
  const report = audit2010Source({ blogsXml: xml, commentsXml, inventory: completeInventory });
  assert.equal(report.inventoryCoverage.media.sourceDefinedAnchors, 2);
  assert.equal(report.inventoryCoverage.media.definedAnchorsMatch, false);
  assert.equal(report.inventoryCoverage.complete, false);
});

test('daily archive exceptions require an explicit redirect to the sole live post on that date', () => {
  const redirectedXml = blogsXml
    .replace(`<blogger:filename>/2010/01/post.html</blogger:filename>`, `<blogger:filename>/2010/01/post.html</blogger:filename><published>2010-01-02T10:00:00Z</published>`)
    .replace('old internal link', 'old internal link&lt;/a&gt;&lt;a href=&quot;http://ghana2010.danquah.dk/2010_01_02_archive.html&quot;&gt;archive');
  const inventory = structuredClone(completeInventory);
  inventory.entries[0].internalLinks.push('/2010_01_02_archive.html');
  inventory.legacyRedirects = [{ from: '/2010_01_02_archive.html', to: '/2010/01/post.html', reason: 'single-post-daily-archive' }];
  const good = audit2010Source({ blogsXml: redirectedXml, commentsXml, inventory });
  assert.equal(good.contentAudit.internalLinks.perEntryTargetsMappedViaVerifiedRedirects, 1);
  assert.equal(good.inventoryCoverage.complete, true);
  inventory.legacyRedirects[0].to = '/p/archive-page.html';
  const bad = audit2010Source({ blogsXml: redirectedXml, commentsXml, inventory });
  assert.equal(bad.inventoryCoverage.complete, false);
});

test('inventory coverage is marked unavailable when no importer inventory exists', () => {
  const report = audit2010Source({ blogsXml, commentsXml });
  assert.deepEqual(report.inventoryCoverage, { available: false });
});

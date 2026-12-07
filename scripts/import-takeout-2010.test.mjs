import test from 'node:test';
import assert from 'node:assert/strict';
import {
  dateInSiteTimeZone,
  highResolutionImageUrl,
  parseYouTubeId,
  safeImageFilename,
  sanitizeCommentHtml,
  transformArticleHtml,
} from './import-takeout-2010.mjs';

test('recognizes Blogger-era YouTube /v/ URLs, watch links and embed URLs', () => {
  assert.equal(parseYouTubeId('http://www.youtube.com/v/rjxRgHqQfYw&hl=en_US&fs=1'), 'rjxRgHqQfYw');
  assert.equal(parseYouTubeId('http://www.youtube.com/watch?v=OC-EMvx-trs'), 'OC-EMvx-trs');
  assert.equal(parseYouTubeId('https://www.youtube-nocookie.com/embed/GFT2Rv4l6_s'), 'GFT2Rv4l6_s');
  assert.equal(parseYouTubeId('https://example.org/other'), '');
  assert.equal(parseYouTubeId('https://example.org/watch?v=rjxRgHqQfYw'), '');
  assert.equal(parseYouTubeId('https://youtu.be/rjxRgHqQfYw'), 'rjxRgHqQfYw');
});

test('converts source UTC timestamps into Blogger’s Pacific display zone', () => {
  assert.equal(dateInSiteTimeZone('2010-01-23T02:00:00Z'), '2010-01-22T18:00:00.000-08:00');
  assert.equal(dateInSiteTimeZone('2010-07-16T13:23:00Z'), '2010-07-16T06:23:00.000-07:00');
});

test('upgrades Blogger thumbnail URLs without losing the source filename', () => {
  assert.equal(highResolutionImageUrl('https://blogger.googleusercontent.com/img/id/s320/photo.jpg'), 'https://blogger.googleusercontent.com/img/id/s1600/photo.jpg');
  assert.equal(highResolutionImageUrl('https://blogger.googleusercontent.com/img/id/s1600-h/photo.jpg'), 'https://blogger.googleusercontent.com/img/id/s1600/photo.jpg');
  assert.equal(safeImageFilename('https://blogger.googleusercontent.com/img/id/s320/G%C3%A5rd1.jpg'), 'Gård1.jpg');
  assert.equal(safeImageFilename('https://blogger.googleusercontent.com/img/id/?imgmax=800', 'Screen shot.png'), 'Screen shot.png');
});

test('localizes a Blogger photo, keeps its external album link, and converts Flash video', () => {
  const transformed = transformArticleHtml(
    '<p>See this: <a href="https://blogger.googleusercontent.com/img/id/s1600/photo.jpg"><img src="https://blogger.googleusercontent.com/img/id/s320/photo.jpg" alt="A caption" title="Caption" id="BLOGGER_PHOTO_ID_123"></a></p>' +
      '<object width="480"><param name="movie" value="http://www.youtube.com/v/rjxRgHqQfYw&amp;hl=en_US"><embed src="http://www.youtube.com/v/rjxRgHqQfYw&amp;hl=en_US"></object>' +
      '<a href="http://picasaweb.google.com/mads.danquah/Album"><img src="https://blogger.googleusercontent.com/img/id/s320/other.jpg" alt="Album photo"></a>',
    { title: 'Test post', pageUrl: '/2010/01/test.html' },
  );
  assert.equal(transformed.photos.length, 2);
  assert.equal(transformed.photos[0].file, 'photo.jpg');
  assert.equal(transformed.photos[0].source, 'https://blogger.googleusercontent.com/img/id/s1600/photo.jpg');
  assert.equal(transformed.photos[0].anchorId, 'BLOGGER_PHOTO_ID_123');
  assert.ok(transformed.anchors.includes('BLOGGER_PHOTO_ID_123'));
  assert.match(transformed.content, /anchor="BLOGGER_PHOTO_ID_123"/);
  assert.equal(transformed.photos[1].file, 'other.jpg');
  assert.match(transformed.content, /archive-photo src="photo\.jpg"/);
  assert.match(transformed.content, /album="http:\/\/picasaweb\.google\.com\/mads\.danquah\/Album"/);
  assert.match(transformed.content, /youtube-nocookie\.com\/embed\/rjxRgHqQfYw/);
  assert.match(transformed.content, /youtube\.com\/watch\?v=rjxRgHqQfYw/);
  assert.equal(transformed.embeds.filter(embed => embed.youtube).length, 1);
  assert.deepEqual(transformed.exceptions, [{ title: 'Test post', kind: 'legacy-photo-album', detail: 'http://picasaweb.google.com/mads.danquah/Album' }]);
});

test('rewrites imported legacy links and keeps a breadcrumb fallback for non-imported targets', () => {
  const transformed = transformArticleHtml(
    '<a href="http://ghana2010.danquah.dk/2010/02/post.html">Imported</a> <a href="http://ghana2010.danquah.dk/2010_02_archive.html">Archive</a>',
    { title: 'Links', pageUrl: '/2010/01/source.html', importedPaths: new Set(['/2010/02/post.html']) },
  );
  assert.match(transformed.content, /archive-link href="\/2010\/02\/post\.html"/);
  assert.match(transformed.content, /href="https:\/\/imghana2010\.blogspot\.com\/2010_02_archive\.html"/);
  assert.equal(transformed.exceptions.filter(exception => exception.kind === 'unimported-internal-link').length, 1);
});

test('redirects the old March 2 daily archive link to its sole live post', () => {
  const target = '/2010/03/det-ghanesiske-tv-kkken-afsnit-1.html';
  const transformed = transformArticleHtml('<a id="recipe-archive" href="http://ghana2010.danquah.dk/2010_03_02_archive.html">2. marts arkiv</a>', {
    title: 'Opskrifter', pageUrl: '/p/opskrifter.html', importedPaths: new Set([target]),
  });
  assert.ok(transformed.content.includes(`archive-link href=${JSON.stringify(target)}`));
  assert.ok(transformed.anchors.includes('recipe-archive'));
  assert.ok(transformed.exceptions.some(exception => exception.kind === 'legacy-daily-archive-redirect'));
});

test('maps survive as HTTPS lazy frames with a usable link', () => {
  const transformed = transformArticleHtml('<iframe src="http://maps.google.dk/?ll=7.3,-2.3&amp;output=embed"></iframe>', { title: 'Map', pageUrl: '/p/home.html' });
  assert.equal(transformed.embeds.length, 1);
  assert.equal(transformed.embeds[0].map, 'https://maps.google.dk/?ll=7.3,-2.3&output=embed');
  assert.match(transformed.content, /loading="lazy"/);
  assert.match(transformed.content, /href="https:\/\/maps.google.dk\//);
});

test('removes active comment markup without losing public text', () => {
  const sanitized = sanitizeCommentHtml('Hej <strong>ven</strong><script>steal()</script><a href="javascript:alert(1)">klik</a>');
  assert.match(sanitized.html, /Hej <strong>ven<\/strong>/);
  assert.match(sanitized.html, /klik/);
  assert.doesNotMatch(sanitized.html, /steal\(|javascript:/);
  assert.ok(sanitized.exceptions.some(exception => exception.kind === 'removed-script'));
});

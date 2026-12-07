import test from 'node:test';
import assert from 'node:assert/strict';
import { bodyText, publishedEntries, compareText, publicComments, compareComments } from './reconcile-2010-content.mjs';
import { parseHTML } from 'linkedom';

test('compares actual prose while allowing only known generated media/comment UI', () => {
  const source = '<p>Hej <strong>Ghana</strong>!</p><object><embed src="old-player"></object><p>Læs videre.</p>';
  const rendered = '<p>Hej <b>Ghana</b>!</p><figure class="video-embed"><iframe src="new-player"></iframe><figcaption>Se video på YouTube</figcaption></figure><p>Læs videre.</p><section class="archive-comments">Kommentarer</section>';
  assert.equal(compareText(source, rendered).matches, true);
  assert.equal(compareText(source, rendered.replace('Læs videre.', 'Tekst tabt.')).matches, false);
  assert.equal(compareText('<p>Hej</p>', '<p>Hej</p><figure><figcaption>Meaningful caption</figcaption></figure>').matches, false);
});

test('distinguishes block boundaries from inline words and excludes image attributes', () => {
  assert.equal(bodyText('<div>Før<br>efter</div><p>slut<img alt="not visible" title="tooltip"></p>'), 'Før efter slut');
  assert.equal(bodyText('<p>kasse<strong>vogn</strong></p>'), 'kassevogn');
});

test('deduplicates published-parent comments and verifies their visible text, name and date', () => {
  const comment = '<entry><id>comment1</id><type>COMMENT</type><status>LIVE</status><parent>post1</parent><author><name>Ida &amp; Mads</name><email>private@example.org</email></author><published>2010-01-02T10:00:00Z</published><content>&lt;p&gt;Hej Ghana&lt;/p&gt;</content></entry>';
  const orphan = comment.replace('<id>comment1</id>', '<id>comment2</id>').replace('<parent>post1</parent>', '<parent>draft1</parent>');
  const comments = publicComments([`<feed>${comment}${orphan}</feed>`, `<feed>${comment}</feed>`], new Set(['post1']));
  assert.equal(comments.length, 1);
  assert(!JSON.stringify(comments).includes('private@example.org'));
  const { document } = parseHTML('<div class="prose"><article class="archive-comment"><header><strong>Ida &amp; Mads</strong><time datetime="2010-01-02T10:00:00Z"></time></header><div class="archive-comment-content"><p>Hej Ghana</p></div></article></div>');
  assert.equal(compareComments(comments, document), true);
  document.querySelector('.archive-comment-content').textContent = 'Text lost';
  assert.equal(compareComments(comments, document), false);
});

test('does not expose draft/comment bodies or author metadata in parsed published entries', () => {
  const xml = '<feed xmlns="http://www.w3.org/2005/Atom" xmlns:b="http://schemas.google.com/blogger/2018">' +
    '<entry><b:type>POST</b:type><b:status>LIVE</b:status><b:filename>/2010/01/story.html</b:filename><title>Public</title><content>&lt;p&gt;Public body&lt;/p&gt;</content><author><email>private@example.org</email></author></entry>' +
    '<entry><b:type>POST</b:type><b:status>DRAFT</b:status><content>SECRET_DRAFT</content></entry>' +
    '<entry><b:type>COMMENT</b:type><b:status>LIVE</b:status><content>SECRET_COMMENT</content></entry></feed>';
  const parsed = publishedEntries(xml);
  assert.equal(parsed.length, 1);
  const serialized = JSON.stringify(parsed);
  assert(!serialized.includes('SECRET_'));
  assert(!serialized.includes('private@example.org'));
});

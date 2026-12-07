# Ghana 2010 Blogger source audit

This audit is a privacy-conscious inventory of the published portion of the Blogger Takeout. It reads the two supplied Atom feeds and lists—not extracts—the files under `Takeout/Blogger/Albums/Ghana 2010/` in the archive. It does not open image files or inspect EXIF. The JSON report intentionally contains no source titles, author names/emails, comment text, raw feed content, source entry IDs, draft routes, or media URLs. It reports only counts, public URL paths for the three published standalone pages, and host-level link counts.

## Findings

- **Published coverage:** 47 live posts and 3 live pages, with 50 unique original routes. Post routes by archive month: 2010-01: 6, 2010-02: 8, 2010-03: 8, 2010-04: 7, 2010-05: 9, 2010-06: 7, 2010-07: 2. Six draft posts are counted as excluded, but no draft route, title, or body appears in the report; they are excluded from content/media inspection. The importer inventory matches all 50 source routes (0 missing, extra, or duplicate), all 125 image records, all 19 embeds, all five in-body internal-link destinations and all 99 defined legacy anchors. Both source and inventory have zero in-body fragment-link targets; defined anchors are checked independently for incoming links. Four old-site destinations are live exported routes. The fifth is the March 2 daily archive, recorded as an explicit redirect to that day's sole live post. The audit independently verifies that date/post relationship rather than waiving arbitrary missing routes. Overall source-inventory coverage now passes. The three published Page routes are `/p/billeder.html`, `/p/her-bor-vi.html`, and `/p/opskrifter.html`; preserve them as independent pages rather than assuming the archive consists only of posts.
- **Comments:** the Blogs feed has 66 live comments and the separate Comments feed has 6 live records. All six IDs occur in both feeds with matching parent, status, and body. Deduplicating on Blogger entry ID gives **66 unique live comments**, all attached to a live post in this source feed. Do not add the six Comments-feed records a second time or import unresolved parents as Ghana 2010 comments. The report never reads or emits commenter identity.
- **Images/captions:** 125 `<img>` references point to `blogger.googleusercontent.com`; 121 are wrapped in image links. There are 0 HTML tables and 0 images inside tables. The markup has 0 semantic figure/caption nodes; 103 images have `alt`, and 22 do not. This does not prove that no adjacent prose acts as a caption: visually review image/text sequencing after import, and do not treat alt text as a substitute for a preserved caption. Image-link anchors themselves contain no text; retain image alt text where present and provide a sensible accessible link label for the 22 missing-alt cases.
- **Media embeds:** 18 legacy `<object>`/`<embed>` pairs used YouTube's old `/v/` Flash player URL; modern browsers do not support Flash. The importer has converted all 18 to supported lazy YouTube iframes with direct watch-page fallback links. Playback availability remains a separate check. One Google Maps iframe also needs responsive sizing and an intentional fallback. There are no native `<video>` or `<audio>` elements. Fifteen anchors use the legacy Picasa Web Albums host; six point directly to YouTube.
- **Album reconciliation:** the Takeout album contains 45 media files (41 JPG, 4 PNG). A case-insensitive exact basename comparison matches 33 of the 125 image `src` references; 92 do not match that simple heuristic. This is **not proof** those 92 images are missing: Blogger CDN URLs, resized variants, and Takeout naming can differ. The importer should reconcile the album to every published image and record unresolved media for manual review; avoid fetching original photos during the audit.
- **Legacy domains and anchors:** five links use `ghana2010.danquah.dk` and one uses `danquah.dk`. These are different hostnames: route-aware migration may rewrite the former as archive-internal, but do not blanket-rewrite the latter without checking its destination. One of the five former-host targets is the old daily archive, not a missing post; it now has the verified redirect described above. There are 99 elements with `id` attributes and no fragment links inside the exported post/page bodies. All 99 IDs are preserved and checked against the inventory because incoming links may still target them.

Quick root-only URL smoke checks: the two legacy `danquah.dk` HTTP hosts timed out; `picasaweb.google.com` redirected to Google's album-archive landing path and returned 404; YouTube and Maps root pages returned 200. These are not endpoint-level checks and do not establish that any individual old page, album, video, or map is available. The audit makes no media requests.

## Repeat the audit

```sh
node scripts/audit-2010-source.mjs \
  --blogs /path/to/ghana2010-blogs.atom \
  --comments /path/to/ghana2010-comments.atom \
  --album /path/to/part1.zip \
  --inventory docs/blogger-inventory.json \
  --output docs/source-audit.json
```

`--album` may also point to an extracted Ghana 2010 album directory. When an inventory file exists, the audit compares source routes and aggregate `photos`, `embeds`, defined `anchors`, and `internalLinks` array counts, and independently validates any recorded single-post daily-archive redirects; it never copies inventory titles, IDs, filenames, or URLs into the report. It exits nonzero for route/media/link mismatches or unresolved source internal targets while reporting counts rather than target paths. To intentionally skip inventory checking, use `--no-inventory`.

Fixture tests cover coverage matching/mismatching, table-contained images, legacy embeds, comment ownership/deduplication, and checks that draft text, titles, author details, and source IDs cannot leak into the report:

```sh
node --test scripts/audit-2010-source.test.mjs
```

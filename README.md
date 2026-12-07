# Ghana 2010 blog archive

A static Hugo recreation of the public Ghana 2010 Blogger archive. The site keeps the original Blogger post/page URL paths, presents imported posts in Danish date order, localizes the published Blogger photos, and preserves public comments that can be tied to imported live entries.

**Repository:** https://github.com/danquah/ghana2010-blog

**Live preview:** https://danquah.github.io/ghana2010-blog/

GitHub Pages is enabled for `gh-pages` / root.

`main` contains the editable Hugo source; `gh-pages` contains generated preview
files only. No history from the 2022 or 2026 repositories is included.

## Build and verification

Use Hugo **0.170.1**, Node.js **24.2+**, and `unzip` for optional Takeout imports.
Install Hugo on PATH or place its executable in `.tools/hugo`. GitHub Actions
installs a checksum-pinned Hugo automatically; no private backup is needed for
its fixture tests or build checks.

```sh
npm ci
npm run test:import-2010
./.tools/hugo --environment preview --baseURL https://danquah.github.io/ghana2010-blog/ --minify --panicOnWarning
npm run verify:archive -- public docs/blogger-inventory.json
```

The archive verifier checks every imported URL, homepage pagination, navigation
to the three standalone pages, local photo/lightbox output, preserved YouTube and
map embeds, public comment counts, internal links, 99 legacy anchors, and the
daily-archive alias. The independent source audit and body/comment reconciliation
also pass; see [verification status](docs/verification-status.md).

GitHub Actions validates `main` and saves a verified build artifact; it does not
automatically overwrite `gh-pages`. Publish reviewed changes by building with the
preview URL above, verifying the output, and copying only generated files to
`gh-pages` with `.nojekyll`. Legacy photo-resize tests additionally require
ImageMagick 7 (`magick`), which is not installed in the original workspace.

## Video thumbnails

`npm run prepare:video-thumbnails` fills missing thumbnails on published video
posts using the first YouTube iframe. Images are stored locally in each post's
bundle, with a high-quality fallback when the maximum-resolution thumbnail is
unavailable. Existing thumbnail fields are left untouched. Run this again after
re-importing source content if needed. Thumbnails are committed; builds do not
need to contact YouTube to fetch them.

## Re-import from Google Takeout

The raw Blogger Atom exports and `part1.zip` are private source material and must stay outside the repository. Supply their paths explicitly when re-importing:

```sh
npm run import:2010 -- \
  --feed /private/path/ghana2010-blogs.atom \
  --comments /private/path/ghana2010-comments.atom \
  --takeout-zip /private/path/part1.zip
```

The importer only publishes `LIVE` posts, pages, and comments attached to those published records. It prefers an exact filename match in `Takeout/Blogger/Albums/Ghana 2010/`, then downloads the post's original Blogger-hosted image at the highest available size. The source URL for every image remains in `docs/blogger-inventory.json`. Blogger's configured `America/Los_Angeles` timezone is used to display post/comment dates while source timestamps remain recorded unchanged. The one live post in the March 2 daily archive is also served as an alias at its legacy archive URL. The importer requires `unzip` for selective Takeout extraction and network access for media not found by exact album filename.

Generated page bundles live under `content/posts/` and `content/pages/`. The source feed, Takeout ZIP, raw comments, profiles, and private author fields are not copied into the repository. See [`docs/import-report.md`](docs/import-report.md) for counts and remaining legacy-media fallbacks.

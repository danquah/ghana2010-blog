# Ghana 2010 Blogger import report

## Scope and result

The import used the Google Takeout Blogger export as the authoritative source because the original `ghana2010.danquah.dk` host is unavailable. Original Blogger `filename` paths are retained for all imported content.

| Item | Result |
| --- | ---: |
| Live posts imported | 47 |
| Live pages imported | 3 |
| Draft posts excluded | 6 |
| Live public comments attached to imported entries | 66 |
| Live comments without an imported parent | 0 |
| Published inline photos | 125 |
| Photos matched by exact name in the Ghana 2010 Takeout album | 37 |
| Photos downloaded from the original Blogger image URL | 88 |
| Photos without a local copy | 0 |
| YouTube embeds retained | 18 |
| Map embeds retained | 1 |

The secondary comments feed overlapped the blog feed; comment IDs were used only in-memory to deduplicate the inputs and are not published. Only public comment display names (or `Anonym` when Takeout has no name), dates, and sanitized comment text are rendered in their parent articles. Dates are displayed using the Blogger blog's `America/Los_Angeles` timezone; source timestamps remain in the inventory as exported. Emails, IP addresses, profile URIs, and other private author fields are not imported.

## Media and remaining exceptions

- YouTube's legacy Flash `<object>/<embed>` blocks were converted to lazy YouTube iframe embeds with a direct watch-page link. The map iframe is retained over HTTPS with an “Åbn kortet” fallback link.
- Fifteen references to Picasa Web Albums are preserved as direct links (14 distinct album URLs, with one album linked from both a post and the `Billeder` page). This includes the album link originally wrapped around a photo in `Lidt mindre fisk, tak`. Their gallery contents were not embedded in the blog feed or included in the Takeout ZIP, so this import cannot reconstruct those galleries as local page bundles. The old Picasa URLs may no longer be reachable.
- `Opskrifter` linked to the daily archive `/2010_03_02_archive.html`. The Takeout feed confirms that date has exactly one live post, so the original archive URL is emitted as a Hugo alias to `/2010/03/det-ghanesiske-tv-kkken-afsnit-1.html`; the recipe link resolves directly to that post. This mapping is recorded in `legacyRedirects` in the inventory.
- Original Blogger image IDs (mostly `BLOGGER_PHOTO_ID_…`) are kept on their local photo wrappers so existing fragment links still resolve. Legacy Blogger image `onblur` handlers were removed; they only controlled Blogger's old photo lightbox, replaced by the local lightbox. Active scripts and unsafe event attributes are not emitted.

The machine-readable [`import-report.json`](import-report.json) lists each remaining legacy album/archive link, source/media counts, and the importer policy. [`blogger-inventory.json`](blogger-inventory.json) keeps original URLs, photo source provenance, and the embed/link/anchor data expected by `scripts/verify-archive.mjs`.

## Reproduction checks

```sh
npm run test:import-2010
node scripts/import-takeout-2010.mjs \
  --feed /private/path/ghana2010-blogs.atom \
  --comments /private/path/ghana2010-comments.atom \
  --takeout-zip /private/path/part1.zip
./.tools/hugo --minify
node scripts/verify-archive.mjs public docs/blogger-inventory.json
```

# Session handoff — Ghana 2010

## Online and complete for this review

- Live preview: https://danquah.github.io/ghana2010-blog/
- Repository: https://github.com/danquah/ghana2010-blog
- Editable source: `main`; generated public files: `gh-pages` / root.
- Last code revision: `dde36dfe4184cf708c24e78655d3ca6a5336238e`.
- Live deployment revision: `6077eff`.
- GitHub source checks and Pages deployment both completed successfully.
- Final live HTTP verification passed for the homepage, pagination, all 50 original post/page routes, all recorded anchors, all 66 public comment counts, and nine sampled assets. All 14 new YouTube-thumbnail cards were separately verified live.

The archive contains 47 posts, three pages, 125 local inline photos, 66 public comments, 18 modern YouTube embeds, one map, 99 legacy anchors and a verified daily-archive alias. Six drafts remain excluded. Original normalized prose and public comment text/names/dates reconcile without discrepancies. Forty runnable regression tests pass. Legacy resize-photo tests additionally require ImageMagick 7, not installed in the original workspace.

## Maintenance

Edit source in this repository, not generated HTML. Use Hugo 0.170.1 and Node 24.2+. CI validates pushes to `main` and uploads a build artifact; it does not automatically replace the live `gh-pages` branch. See `github-preview.md` and the README for publication steps. Run `npm run prepare:video-thumbnails` after a re-import if video posts lack thumbnails; existing thumbnail fields are preserved and the downloaded JPEGs are committed locally.

Canonical source checkout in the original workspace: `/data/projects/ghana2010-blog`. Publishing checkout: `/data/projects/ghana2010-pages-publish`. Neither branch contains 2022/2026 history. Raw exports, drafts, settings, profiles and private author metadata are outside Git and public builds; do not copy them into the repository.

## Non-blocking follow-up

- Phone/desktop visual interaction review and actual video/map playback checks.
- Fifteen historical Picasa links (14 distinct gallery URLs) are retained, but their gallery contents could not be recovered from the supplied data.
- Visual identity/crop review of exact-basename Takeout photo matches; comment contents are preserved, but historical individual comment permalinks are not guaranteed.
- Decide later whether to use the original custom domain and remove preview noindex. Both require explicit release decisions; no DNS was changed.

There are no delegated tasks, unfinished pushes or deployment waits remaining for this session. Documentation-only closure commits may skip CI; the code and deployed revision above are the verified versions.

# GitHub Pages deployment record

Repository: https://github.com/danquah/ghana2010-blog

Preview address: https://danquah.github.io/ghana2010-blog/

- Editable standalone source was pushed to `main` at `03d100ec40e434f288b31fc3a0aabea97054aebe`.
- Generated preview was pushed to `gh-pages` at `09220d8053a4f8669cffb791d5dd83da1f59b792`.
- The build uses Hugo 0.170.1, the `preview` environment and the default GitHub project URL. `.nojekyll`, noindex and crawler restrictions are present; no custom domain is configured.
- Both root-domain and project-prefix builds passed archive, body-text and public-comment verification. All 38 runnable tests and the mobile performance check passed.
- Pages is now enabled and its deployment workflow succeeded. Live HTTP checks return 200 for the homepage, an original post, Billeder, Opskrifter, page 2 and the March 2 alias. The stylesheet, navigation JS and original header image also return 200 under the project prefix. The live homepage retains `noindex, nofollow`.
- The source Check archive workflow passed for the imported source revision. Visual phone interaction and external media playback remain separate review work.

## Updating

Edit source on `main`. The Check archive workflow runs fixture tests, builds the preview and saves an artifact without private source data. Publication remains an explicit reviewed update to `gh-pages`.

```sh
npm ci
.tools/hugo --environment preview \
  --baseURL https://danquah.github.io/ghana2010-blog/ \
  --destination /tmp/ghana2010-pages-next --minify --panicOnWarning
node scripts/verify-archive.mjs /tmp/ghana2010-pages-next
```

Copy only the fresh generated output into the publishing checkout's `gh-pages` branch, retaining `.nojekyll` and its deployment README. Remove stale generated files without touching `.git`; inspect the diff before committing and pushing. Never copy raw feeds/ZIPs, draft content, profiles, settings, caches or `node_modules` into this branch.

Publishing checkout in the original workspace: `/data/projects/ghana2010-pages-publish`. Canonical source checkout: `/data/projects/ghana2010-blog`. No 2022/2026 Git history was copied into either branch.

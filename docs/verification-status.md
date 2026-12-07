# Verification checkpoint

The standalone 2010 source is ready for repository publication. All **38 runnable fixture/regression tests pass**; the three legacy photo-resize tests additionally require ImageMagick 7 (`magick`) and are not included in this dependency-light run.

## Passed checks

- Fresh production and GitHub project-path preview builds with Hugo 0.170.1 and `--panicOnWarning`.
- All 47 published posts and 3 pages at their original URL paths; six drafts excluded.
- Homepage pagination and navigation to all three standalone pages.
- All 125 inline photos, correct order, local responsive assets and slideshow links.
- All 18 original YouTube IDs converted from Flash to lazy iframes, plus the original map over HTTPS.
- All 99 legacy defined anchors retained.
- The March 2 daily archive alias redirects to that date's independently verified sole live post.
- Independent source-inventory audit: routes/media/links/anchor counts match, with no unresolved old-site targets.
- Independent normalized rendered-body comparison: 50 articles, zero discrepancies.
- Public comments deduplicated and checked separately: 66 comments, matching visible text, display names, timestamps and published parent posts. No author email/IP/profile metadata is rendered.
- Mobile performance budget.
- All 15 Picasa hyperlinks remain in rendered articles (14 distinct URLs), including the photo-wrapped album link.

See `content-reconciliation.json`, `source-audit.json`, and `import-report.md` for reproducible evidence and limitations. The source audit does not replace the per-entry rendered comparison; matching counts alone do not prove textual equality.

## Outstanding review

No full browser/phone visual or interaction review has been performed. Video playback and the map's rendered location need checking; HTTP/embed identity is not proof of playback. The old Picasa galleries themselves could not be reconstructed from the supplied data. Exact-basename Takeout photo matches have provenance but have not all had a human visual identity/crop review. Original comment permalinks are not guaranteed, though the public comment contents are preserved under their original posts.

The preview should remain `noindex, nofollow`; it is public, not access-controlled. Raw ZIPs, feeds, profiles, settings and drafts remain outside the repository. No custom domain or DNS change is part of this deployment.

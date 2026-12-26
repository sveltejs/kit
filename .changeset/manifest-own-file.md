---
'@sveltejs/kit': patch
---

fix: keep `$app/manifest` data out of immutable files, so that browsers don't use an outdated copy after a deployment

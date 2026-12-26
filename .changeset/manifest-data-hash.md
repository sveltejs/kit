---
'@sveltejs/kit': patch
---

fix: rename immutable files when their `$app/manifest` data changes, so that browsers don't use an outdated copy after a deployment

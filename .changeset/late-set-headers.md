---
'@sveltejs/kit': patch
---

fix: throw when a `handle` hook calls `event.setHeaders` after `resolve`, instead of ignoring the headers

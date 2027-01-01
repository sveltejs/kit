---
'@sveltejs/kit': patch
---

fix: log an error when `event.setHeaders` is called in a `handle` hook after `resolve`, instead of silently ignoring the headers

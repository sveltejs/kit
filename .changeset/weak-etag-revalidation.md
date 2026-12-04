---
'@sveltejs/kit': patch
---

fix: answer `304 Not Modified` when `If-None-Match` matches a weak `ETag`

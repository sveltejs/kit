---
'@sveltejs/kit': patch
---

fix: match cookie domains case-insensitively so a cookie set with a differently-cased `domain` can be read back in the same request

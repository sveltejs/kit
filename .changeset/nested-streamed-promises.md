---
'@sveltejs/kit': patch
---

fix: resolve promises nested inside a library's promise, and keep streaming after a value that can't be serialized, when navigating

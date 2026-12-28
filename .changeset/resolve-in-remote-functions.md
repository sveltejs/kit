---
'@sveltejs/kit': patch
---

fix: make `resolve` and `asset` return paths that don't depend on the current page in remote `query` and `prerender` functions

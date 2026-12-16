---
'@sveltejs/kit': patch
'@sveltejs/adapter-node': patch
'@sveltejs/adapter-bun': patch
---

fix: read static and prerendered files requested with `event.fetch` through the adapter when possible, instead of making an HTTP request

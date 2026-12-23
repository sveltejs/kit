---
'@sveltejs/kit': patch
---

fix: don't cache `fetch` responses from universal `load` functions on the client when `cache-control` includes `no-store` or `no-cache`

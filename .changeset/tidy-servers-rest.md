---
'@sveltejs/adapter-node': patch
---

fix: count a request as in flight until its response closes, so graceful shutdown does not end while a keep-alive response is still being sent

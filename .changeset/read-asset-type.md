---
'@sveltejs/kit': patch
---

fix: send the correct `Content-Type` for assets read with `read` in dev, and none when the type is unknown

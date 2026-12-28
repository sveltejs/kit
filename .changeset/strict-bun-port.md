---
'@sveltejs/adapter-bun': patch
---

fix: reject a `PORT` that is not an integer from `0` through `65535`, instead of using the unprefixed `PORT` when it is empty

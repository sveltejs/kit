---
'@sveltejs/adapter-bun': patch
---

fix: reject an empty `PORT` instead of falling back to the unprefixed `PORT`, `BUN_PORT` or `NODE_PORT`

---
'@sveltejs/adapter-server': patch
---

fix: treat a negative `q` value in `Accept-Encoding` as 0 so a refused encoding is never picked

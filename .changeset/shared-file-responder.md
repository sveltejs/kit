---
'@sveltejs/kit': patch
---

fix: serve the requested byte range, and no `Content-Type` for an unknown file type, for static files in dev and preview

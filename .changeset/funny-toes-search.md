---
'@sveltejs/adapter-static': patch
'@sveltejs/adapter-vercel': patch
---

fix: prevent Vercel from interpolating `$host` and other variables in prerendered page paths

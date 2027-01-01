---
'@sveltejs/adapter-node': patch
'@sveltejs/adapter-cloudflare': patch
---

fix: read the data of prerendered remote functions locally during SSR instead of requesting it from the app's public URL

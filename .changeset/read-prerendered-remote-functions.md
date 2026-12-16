---
'@sveltejs/kit': patch
'@sveltejs/adapter-node': patch
---

fix: read the data of prerendered remote functions through the adapter during SSR instead of requesting it from the app's public URL

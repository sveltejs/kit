---
'@sveltejs/adapter-netlify': patch
---

fix: read files from the requested domain in edge functions, so that old deploys don't return the latest deploy's data

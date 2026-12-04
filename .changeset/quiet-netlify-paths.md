---
'@sveltejs/adapter-netlify': patch
---

fix: write the adapter's internal server files to `.netlify/v1/sveltekit` so they can't clash with Netlify Frameworks API paths

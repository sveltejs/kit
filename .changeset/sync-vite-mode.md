---
'@sveltejs/kit': patch
---

fix: pass `--mode` to the Vite config when running `svelte-kit sync`. The undocumented `MODE` environment variable is no longer read

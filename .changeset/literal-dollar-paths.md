---
'@sveltejs/package': patch
---

fix: keep `$` characters in rewritten import paths literal (e.g. `$$store.js` no longer becomes `$store.js`)

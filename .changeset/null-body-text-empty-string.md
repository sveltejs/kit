---
'@sveltejs/kit': patch
---

fix: return an empty string from `response.text()` for null body responses fetched during SSR

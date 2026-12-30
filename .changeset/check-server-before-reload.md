---
'@sveltejs/kit': patch
---

fix: check that the server can be reached before reloading the page to get a new version, and skip the reload if the user has navigated elsewhere

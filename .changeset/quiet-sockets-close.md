---
'@sveltejs/kit': patch
---

fix: avoid an unhandled rejection that could crash the Node server when the client disconnects before the response is written

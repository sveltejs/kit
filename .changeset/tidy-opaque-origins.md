---
'@sveltejs/kit': patch
---

fix: reject form submissions and non-GET remote function calls with `Origin: null` when the request URL's own origin is also opaque

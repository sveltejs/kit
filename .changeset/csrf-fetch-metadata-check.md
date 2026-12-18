---
'@sveltejs/kit': minor
---

feat: reject cross-site `navigate` and `no-cors` mutating requests using Fetch Metadata headers, regardless of `Content-Type` (apps accepting cross-origin `no-cors` requests such as CSP `report-uri` reports should add those origins to `csrf.trustedOrigins`)

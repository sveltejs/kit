---
'@sveltejs/package': patch
---

fix: resolve aliases and `.ts` extensions in imports whose default or namespace name contains `_` or `$`, in `import a, * as b from` and in `import()` calls with comments or options

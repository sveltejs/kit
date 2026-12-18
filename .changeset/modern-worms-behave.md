---
"@sveltejs/package": major
---

breaking: require TypeScript 7.1 or newer to transpile TypeScript and generate declarations

`svelte-package` now uses the Svelte content mapper and generates `Foo.d.svelte.ts` for `Foo.svelte`. Update the `types` paths for directly exported components in `package.json` from `./dist/Foo.svelte.d.ts` to `./dist/Foo.d.svelte.ts`. Barrel exports pointing to `./dist/index.d.ts` and declarations for `.svelte.js` modules are unchanged.

If you use `svelte-preprocess` to transpile TypeScript, switch to `vitePreprocess({ script: true })` from `@sveltejs/vite-plugin-svelte`, or omit script preprocessing if you only use type-only syntax with Svelte 5.

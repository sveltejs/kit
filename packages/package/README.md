# The fastest way to build Svelte packages

[Build Svelte packages](https://svelte.dev/docs/kit/packaging) in correctly packaged format.

The quickest way to get started is via the [sv](https://npmjs.com/package/sv) package:

```sh
npx sv create my-app
cd my-app
npm install
npm run dev
```

See the [documentation](https://svelte.dev/docs/kit/packaging) to learn more.

## TypeScript versions

TypeScript 7.1 or newer generates `Component.d.svelte.ts` through TypeScript's native API and the Svelte content mapper. TypeScript 6 continues to generate `Component.svelte.d.ts` through `svelte2tsx`.

If you export components directly, update the `types` paths in your `package.json` exports when switching compilers. `svelte-package` reports mismatched component declaration paths after writing the package. A barrel export pointing to `./dist/index.d.ts` needs no change.

## Changelog

[The Changelog for this package is available on GitHub](https://github.com/sveltejs/kit/blob/main/packages/package/CHANGELOG.md).

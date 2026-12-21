# The fastest way to build Svelte packages

[Build Svelte packages](https://svelte.dev/docs/kit/packaging) in correctly packaged format.

The quickest way to get started is via the [sv](https://npmjs.com/package/sv) package:

```sh
npx sv create my-app
cd my-app
npm install
npm run dev
```

`svelte-package` requires Node.js `^24.22.0 || >=26.9.0` and Svelte 5+. Install TypeScript 7.1+ to transpile TypeScript or generate declarations (enabled by default).

Runtime files go in `dist/src` and declarations in `dist/types`. See the [migration guide](https://svelte.dev/docs/kit/packaging#Migrating-from-version-3-to-4) if you're upgrading from version 3.

## Changelog

[The Changelog for this package is available on GitHub](https://github.com/sveltejs/kit/blob/main/packages/package/CHANGELOG.md).

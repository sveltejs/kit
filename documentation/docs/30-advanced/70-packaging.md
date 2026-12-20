---
title: Packaging
---

You can use SvelteKit to build apps as well as component libraries, using the `@sveltejs/package` package (`npx sv create` has an option to set this up for you).

When you're creating an app, the contents of `src/routes` is the public-facing stuff; [`src/lib`]($lib) contains your app's internal library.

A component library has the exact same structure as a SvelteKit app, except that `src/lib` is the public-facing bit, and your root `package.json` is used to publish the package. `src/routes` might be a documentation or demo site that accompanies the library, or it might just be a sandbox you use during development.

Running the `svelte-package` command from `@sveltejs/package` will take the contents of `src/lib` and generate a `dist` directory (which can be [configured](#Options)) containing the following:

- `dist/src` - contains the files people use at runtime. Svelte components are preprocessed, TypeScript files are transpiled to JavaScript and assets are copied as-is.
- `dist/types` - contains [type definitions](#TypeScript) and their [declaration maps](#Source-maps). You can [disable generation](#Options), but we recommend publishing types even if you write your library in JavaScript.

`svelte-package` also checks your `package.json` for common mistakes. If you're upgrading an existing library, see [Migrating from version 3 to 4](#Migrating-from-version-3-to-4).

## Anatomy of a package.json

Since you're now building a library for public use, the contents of your `package.json` will become more important. Through it, you configure the entry points of your package, which files are published to npm, and which dependencies your library has. Let's go through the most important fields one by one.

### name

This is the name of your package. It will be available for others to install using that name, and visible on `https://npmjs.com/package/<name>`.

```json
{
	"name": "your-library"
}
```

Read more about it [here](https://docs.npmjs.com/cli/v9/configuring-npm/package-json#name).

### license

Every package should have a license field so people know how they are allowed to use it. A very popular license which is also very permissive in terms of distribution and reuse without warranty is `MIT`.

```json
{
	"license": "MIT"
}
```

Read more about it [here](https://docs.npmjs.com/cli/v9/configuring-npm/package-json#license). Note that you should also include a `LICENSE` file in your package.

### files

This tells npm which files it will pack up and upload to npm. It should contain your output folder (`dist` by default). Your `package.json` and `README` and `LICENSE` will always be included, so you don't need to specify them.

```json
{
	"files": ["dist"]
}
```

To exclude unnecessary files (such as unit tests, or modules that are only imported from `src/routes` etc) you can add them to an `.npmignore` file. This will result in smaller packages that are faster to install.

Read more about it [here](https://docs.npmjs.com/cli/v9/configuring-npm/package-json#files).

### exports

The `"exports"` field contains the package's entry points. If you set up a new library project through `npx sv create`, it's set to a single export, the package root:

```json
{
	"exports": {
		".": {
			"types": "./dist/types/index.d.ts",
			"svelte": "./dist/src/index.js"
		}
	}
}
```

This tells bundlers and tooling that your package only has one entry point, the root, and everything should be imported through that, like this:

```js
// @errors: 2307
import { Something } from 'your-library';
```

The `types` and `svelte` keys are [export conditions](https://nodejs.org/api/packages.html#conditional-exports). They tell tooling what file to import when they look up the `your-library` import:

- TypeScript sees the `types` condition and looks up the type declarations in `dist/types`. Put `types` before the runtime conditions. If you don't publish type definitions, omit this condition.
- Svelte-aware tooling sees the `svelte` condition and knows this is a Svelte component library. If you publish a library that does not export any Svelte components and that could also work in non-Svelte projects (for example a Svelte store library), you can replace this condition with `default`.

You don't need to export `./package.json` explicitly.

You can adjust `exports` to your liking and provide more entry points. For example, if instead of a `src/lib/index.js` file that re-exported components you wanted to expose a `src/lib/Foo.svelte` component directly, you could create the following export map...

```json
{
	"exports": {
		"./Foo.svelte": {
			"types": "./dist/types/Foo.d.svelte.ts",
			"svelte": "./dist/src/Foo.svelte"
		}
	}
}
```

...and a consumer of your library could import the component like so:

```js
// @filename: ambient.d.ts
declare module 'your-library/Foo.svelte';

// @filename: index.js
// ---cut---
import Foo from 'your-library/Foo.svelte';
```

In general, each key of the exports map is the path the user will have to use to import something from your package, and the value is the path to the file that will be imported or a map of export conditions which in turn contains these file paths.

Read more about `exports` [here](https://nodejs.org/docs/latest-v18.x/api/packages.html#package-entry-points).

### svelte

This is a legacy field that enabled tooling to recognise Svelte component libraries. It's no longer necessary when using the `svelte` [export condition](#Anatomy-of-a-package.json-exports), but for backwards compatibility with outdated tooling that doesn't yet know about export conditions it's good to keep it around. It should point towards your root entry point.

```json
{
	"svelte": "./dist/src/index.js"
}
```

## TypeScript

Install `typescript` 7.1 or newer as a dev dependency to transpile TypeScript and generate type definitions. This requirement applies to building your library, not to using it.

`svelte-package` generates declarations by default. It doesn't perform a full type check, so run `svelte-check` separately to catch type errors before publishing.

### Declaration files

`svelte-package` places each declaration of its implementation in `dist/types`, which mirrors `dist/src`. When setting up the `types` condition in your [exports](#Anatomy-of-a-package.json-exports), use the filename that matches the entry point:

- `dist/src/index.js` → `dist/types/index.d.ts`
- `dist/src/Foo.svelte` → `dist/types/Foo.d.svelte.ts`
- `dist/src/Foo.svelte.js` → `dist/types/Foo.svelte.d.ts`

The placement of `.d` distinguishes a Svelte component from a JavaScript module that uses runes.

`svelte-package` also copies your handwritten declarations to `dist/types`, even if you pass `--no-types`. If TypeScript generates a file at the same path, the generated file takes precedence and `svelte-package` prints a warning.

### Svelte content mapper

`svelte-package` uses `@sveltejs/ts-content-mapper` to generate component declarations. It supplies a mapper for `.svelte` files in your library, so you don't need to install or configure one just to package a library.

If you've already configured the mapper in `tsconfig.json` or `jsconfig.json`, `svelte-package` reuses your settings, including those inherited via `extends`. It sets the mapper's `options.mode` to `"dts"` without modifying your config file. If a component's declaration is missing, check that the mapper's `include` patterns cover it. You can also pass [`--tsconfig`](#Options) to use a separate config for packaging.

## Best practices

You should avoid using SvelteKit-specific modules like `$app/env` in your packages unless you intend for them to only be consumable by other SvelteKit projects. E.g. rather than using `import { browser } from '$app/env'` you could use `import { BROWSER } from 'esm-env'` ([see esm-env docs](https://github.com/benmccann/esm-env)). You may also wish to pass in things like the current URL or a navigation action as a prop rather than relying directly on `$app/state`, `$app/navigation`, etc. Writing your app in this more generic fashion will also make it easier to set up tools for testing, UI demos and so on.

Use [subpath imports](https://nodejs.org/api/packages.html#subpath-imports) for aliases in library code. `svelte-package` rewrites `#`-prefixed imports from your package.json `imports` field to relative paths when packaging.

You should think carefully about whether or not the changes you make to your package are a bug fix, a new feature, or a breaking change, and update the package version accordingly. Note that if you remove any paths from `exports` or any `export` conditions inside them from your existing library, that should be regarded as a breaking change.

```json
{
	"exports": {
		".": {
			"types": "./dist/types/index.d.ts",
// changing `svelte` to `default` is a breaking change:
---			"svelte": "./dist/src/index.js"---
+++			"default": "./dist/src/index.js"+++
		},
// removing this is a breaking change:
---		"./foo": {
			"types": "./dist/types/foo.d.ts",
			"svelte": "./dist/src/foo.js",
			"default": "./dist/src/foo.js"
		},---
// adding this is ok:
+++		"./bar": {
			"types": "./dist/types/bar.d.ts",
			"svelte": "./dist/src/bar.js",
			"default": "./dist/src/bar.js"
		}+++
	}
}
```

## Source maps

You can create so-called declaration maps (`d.ts.map` files) by setting `"declarationMap": true` in your `tsconfig.json`. This will allow editors such as VS Code to go to the original `.ts` or `.svelte` file when using features like _Go to Definition_. This means you also need to publish your source files alongside your dist folder in a way that the relative path inside the declaration files leads to a file on disk. Assuming that you have all your library code inside `src/lib` as suggested by Svelte's CLI, this is as simple as adding `src/lib` to `files` in your `package.json`:

```json
{
	"files": [
		"dist",
		"!dist/**/*.test.*",
		"!dist/**/*.spec.*",
		+++"src/lib",
		"!src/lib/**/*.test.*",
		"!src/lib/**/*.spec.*"+++
	]
}
```

## Options

`svelte-package` accepts the following options:

- `-w`/`--watch` — watch files in `src/lib` for changes and rebuild the package
- `-i`/`--input` — the input directory which contains all the files of the package. Defaults to `src/lib`
- `-o`/`--output` — the output directory where the processed files are written to. Your `package.json`'s `exports` should point to files inside there, and the `files` array should include that folder. Defaults to `dist`
- `-p`/`--preserve-output` — prevent deletion of the output directory before packaging. Defaults to `false`, which means that the output directory will be emptied first
- `-t`/`--types` — generate [type definitions](#TypeScript) (the default). Use `--no-types` to disable generation
- `--tsconfig` - the path to a tsconfig or jsconfig. When not provided, searches for the next upper tsconfig/jsconfig in the workspace path.

## Publishing

To publish the generated package:

```sh
npm publish
```

## Caveats

All relative file imports need to be fully specified, adhering to Node's ESM algorithm. This means that for a file like `src/lib/something/index.js`, you must include the filename with the extension:

```js
// @errors: 2307
import { something } from './something+++/index.js+++';
```

For a TypeScript file like `src/lib/helper.ts`, import `./helper.js` so the path matches the published file. Alternatively, set `"rewriteRelativeImportExtensions": true` in your `tsconfig.json` to have `svelte-package` rewrite relative imports like `./helper.ts` to `./helper.js`.

## Migrating from version 3 to 4

### Upgrade Svelte and TypeScript

Version 4 of `@sveltejs/package` requires Svelte 5 and drops support for TypeScript 6. Update your library's `typescript` dev dependency to 7.1 or newer. This also applies to JavaScript libraries that generate type definitions.

### Update your package.json

Version 3 wrote everything directly to `dist`. In version 4, update **every entry point**, including the package root, to point to `dist/src` for runtime files and `dist/types` for declarations. When exporting a Svelte component, change their `types` paths in `package.json` from `Foo.svelte.d.ts` to `Foo.d.svelte.ts`.

```json
{
	"exports": {
		".": {
---			"types": "./dist/index.d.ts",
			"svelte": "./dist/index.js"---
+++			"types": "./dist/types/index.d.ts",
			"svelte": "./dist/src/index.js"+++
		},
		"./Foo.svelte": {
---			"types": "./dist/Foo.svelte.d.ts",
			"svelte": "./dist/Foo.svelte"---
+++			"types": "./dist/types/Foo.d.svelte.ts",
			"svelte": "./dist/src/Foo.svelte"+++
		}
	}
}
```

Apply the same change to wildcard exports and any top-level `types`, `svelte`, `main` or `module` fields.

### Check handwritten declarations

In version 4, generated files take precedence over handwritten [declarations](#TypeScript-Declaration-files) at the same path. If you previously used `src/lib/index.d.ts` to override the types generated for `src/lib/index.js`, rename it to `src/lib/public.d.ts` and set the root export's `types` condition to `./dist/types/public.d.ts`. You can re-export the generated types from that file with `export * from './index.js'`.

If you supply all your own declarations, pass `--no-types` to disable generation.

### Check your preprocessor

If you use `svelte-preprocess` to transpile TypeScript in `<script lang="ts">` blocks, switch to `vitePreprocess({ script: true })` from `@sveltejs/vite-plugin-svelte`. With Svelte 5, you can omit script preprocessing altogether if you only use type annotations, interfaces and other TypeScript syntax that disappears when types are removed.

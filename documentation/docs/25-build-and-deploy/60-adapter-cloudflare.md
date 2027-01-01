---
title: Cloudflare
---

To deploy to [Cloudflare Workers](https://workers.cloudflare.com/), use [`adapter-cloudflare`](https://github.com/sveltejs/kit/tree/main/packages/adapter-cloudflare).

This adapter will be installed by default when you use [`adapter-auto`](adapter-auto). If you plan on staying with Cloudflare, you can switch from [`adapter-auto`](adapter-auto) to using this adapter directly so that `cloudflare:workers` is emulated during local development, type declarations are automatically applied, and the ability to set Cloudflare-specific options is provided.

## Comparisons

- `adapter-cloudflare` – supports all SvelteKit features; builds for Cloudflare Workers Static Assets
- `adapter-cloudflare-workers` – deprecated. Supports all SvelteKit features; builds for Cloudflare Workers Sites
- `adapter-static` – only produces client-side static assets; compatible with Cloudflare Workers Static Assets and Cloudflare Pages

## Usage

Run [`npx sv add sveltekit-adapter="adapter:cloudflare"`](/docs/cli/sveltekit-adapter), or install with `npm i -D @sveltejs/adapter-cloudflare` and add the adapter to your `vite.config.js`:

```js
// @errors: 2307
/// file: vite.config.js
import adapter from '@sveltejs/adapter-cloudflare';
import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vite';

export default defineConfig({
	plugins: [
		sveltekit({
			adapter: adapter({
				// See below for an explanation of these options
				persistState: true,
				remoteBindings: true,
				inspectorPort: 9229,
				worker: true
			})
		})
	]
});
```

## Options

### persistState

See `persistState` in Cloudflare's [Vite plugin documentation](https://developers.cloudflare.com/workers/vite-plugin/reference/api/#interface-pluginconfig).

### remoteBindings

See `remoteBindings` in Cloudflare's [Vite plugin documentation](https://developers.cloudflare.com/workers/vite-plugin/reference/api/#interface-pluginconfig).

### inspectorPort

See `inspectorPort` in Cloudflare's [Vite plugin documentation](https://developers.cloudflare.com/workers/vite-plugin/reference/api/#interface-pluginconfig).

### worker

Whether to build a Worker. It defaults to `true`. Set this to `false` if you only want to deploy static assets. In that case, [`assets.notFoundHandling`](https://developers.cloudflare.com/workers/static-assets/#routing-behavior) is set to `"404-page"`, if not already set.

## Deployment

You can use the Cloudflare CLI to deploy your application by running `npx cf deploy` or use the [Cloudflare Git integration](https://developers.cloudflare.com/workers/ci-cd/builds/) to enable automatic builds and deployments on push.

## Environment variables

[Workers Builds](https://developers.cloudflare.com/workers/ci-cd/builds/configuration/#environment-variables) keeps build-time and runtime environment variables separate. In your Worker's settings in the Cloudflare dashboard:

- Set [static variables](environment-variables#Static-variables) under **Build** > **Build variables and secrets**. SvelteKit inlines their values at build time, so keep runtime secrets dynamic to avoid putting them in the bundle.
- Set dynamic variables under **Variables and Secrets** for the deployed Worker. These values are not available to the build. If a variable is needed in both environments, configure it in both places.

SvelteKit [validates environment variables](environment-variables#Validation) at build time, including dynamic variables. For a variable that is only needed at runtime, use [`building`]($app-env#building) to make its schema accept a missing value during the build while still requiring it at runtime.

## Runtime APIs

The [`env`](https://developers.cloudflare.com/workers/runtime-apis/fetch-event#parameters) object contains your project's [bindings](https://developers.cloudflare.com/workers/runtime-apis/bindings/), which consist of KV/DO namespaces, etc. It is available on the [`cloudflare:workers`](https://developers.cloudflare.com/workers/runtime-apis/bindings/#importing-env-as-a-global) module.

```js
/// file: +server.js
// @filename: ambient.d.ts
declare module 'cloudflare:workers' {
	export const env: {
		YOUR_DURABLE_OBJECT_NAMESPACE: import('@cloudflare/workers-types').DurableObjectNamespace;
	};
}
// @filename: +server.js
// ---cut---
// @errors: 2355 2322
import { env } from 'cloudflare:workers';

/** @type {import('./$types').RequestHandler} */
export async function POST() {
	const x = env.YOUR_DURABLE_OBJECT_NAMESPACE.idFromName('x');
}
```

> [!NOTE] SvelteKit's built-in [`$app/env/*` modules](environment-variables) should be preferred for environment variables.

To make these types available to your app, see Cloudflare's [generated types](https://developers.cloudflare.com/workers/vite-plugin/v2-beta/#generated-types) documentation.

### Testing locally

Cloudflare specific values are emulated during development. Local [bindings](https://developers.cloudflare.com/workers/runtime-apis/bindings/) are created based on your `cloudflare.config.ts` file and are used to populate `env` during development and preview.

Once you have built your site, run `vite preview` to test the built Worker in Cloudflare's local `workerd` runtime.

> [!NOTE] [Durable Objects](https://developers.cloudflare.com/durable-objects/) and [Workflows](https://developers.cloudflare.com/workflows/), which require custom classes to be exported from your worker, are not currently supported. 

> [!LEGACY] If you were previously using `wrangler dev`, you may want to take a look at the [migration guide](https://developers.cloudflare.com/workers/vite-plugin/reference/migrating-from-wrangler-dev/).

## Headers and redirects

The [`_headers`](https://developers.cloudflare.com/workers/static-assets/headers/) and [`_redirects`](https://developers.cloudflare.com/workers/static-assets/redirects/) files, specific to Cloudflare, can be used for static asset responses (like images) by putting them into the project root folder.

However, they will have no effect on responses dynamically rendered by SvelteKit, which should return custom headers or redirect responses from [server endpoints](routing#server) or with the [`handle`](hooks#handle) hook.

## Troubleshooting

### Worker size limits

Deploying your application will fail if your Worker files exceed [the size limits](https://developers.cloudflare.com/workers/platform/limits/#worker-size) after minification. You're unlikely to hit this limit usually, but some large libraries can cause this to happen. In that case, you can try to reduce the size of your worker by only importing such libraries on the client side. See [the FAQ](./faq#How-do-I-use-a-client-side-library-accessing-document-or-window) for more information.

### Accessing the file system

You can't use `fs` in Cloudflare Workers.

Instead, use the [`read`]($app-server#read) function from `$app/server` to access your files. It works by fetching the file from the deployed public assets location.

Alternatively, you can [prerender](page-options#prerender) the routes in question.

### Non-JavaScript modules

`.txt`, `.html`, `.sql` and `.bin` imports are processed by Vite rather than [defaulting to returning the file contents](https://developers.cloudflare.com/workers/vite-plugin/reference/non-javascript-modules/). Add `?raw` to the import to get the contents of the file as a string, or `?url` to get a URL that can be passed to [`read`]($app-server#read).

## Migrating from Wrangler

The [Cloudflare CLI](https://developers.cloudflare.com/cf/) and its `cloudflare.config.ts` file replaces Wrangler and `wrangler.jsonc`. See the Cloudflare [`cf` migration guide](https://developers.cloudflare.com/cf/wrangler/) for further instructions.

## Migrating from Cloudflare Pages

To migrate to Cloudflare Workers:

1. Remove `pages_build_output_dir` from your Wrangler configuration (if any).
2. Remove the adapter's `routes` option and any `_routes.json` files.
3. Replace `wrangler pages dev` with `vite preview`, and replace `wrangler pages deploy` with `cf deploy`. For automatic deployments, use [Workers Builds](https://developers.cloudflare.com/workers/ci-cd/builds/) instead of the Pages Git integration.

See Cloudflare's [Workers and Pages compatibility matrix](https://developers.cloudflare.com/workers/static-assets/migration-guides/migrate-from-pages/#compatibility-matrix) for a comparison of supported features.

## Migrating from Workers Sites

Cloudflare no longer recommends using [Workers Sites](https://developers.cloudflare.com/workers/configuration/sites/configuration/) and instead recommends using [Workers Static Assets](https://developers.cloudflare.com/workers/static-assets/). To migrate, replace `@sveltejs/adapter-cloudflare-workers` with `@sveltejs/adapter-cloudflare` and remove all `site` configuration settings from your Cloudflare configuration file.

```js
// @errors: 2307
/// file: vite.config.js
+++import adapter from '@sveltejs/adapter-cloudflare';+++
import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vite';

export default defineConfig({
	plugins: [
		sveltekit({
			+++adapter: adapter()+++
		})
	]
});
```

### wrangler.toml

```toml
/// file: wrangler.toml
---site.bucket = ".cloudflare/public"---
```

### wrangler.jsonc

```jsonc
/// file: wrangler.jsonc
{
---	"site": {
		"bucket": ".cloudflare/public"
	}---
}
```

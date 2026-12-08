## cloudflare_paths_assets_unsupported

> @sveltejs/adapter-cloudflare does not support `paths.assets`. Remove it from your SvelteKit configuration.

Assets served from a separate [`paths.assets`](https://svelte.dev/docs/kit/configuration#paths) location can't be served when the app is previewed in workerd, so the adapter rejects the option.

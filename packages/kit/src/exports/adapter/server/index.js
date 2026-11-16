/** @import { Server } from '@sveltejs/kit' */

/**
 * What an adapter's entry imports when it runs in the Vite process during `vite dev`, where
 * SvelteKit renders requests itself. Other Vite environments get the dev server instead, and
 * in a build the adapter points the import at the server it generates
 * @type {Server}
 */
export const server = {
	init: () => Promise.resolve(),

	respond: (request) => {
		const render = globalThis.__SVELTEKIT_DEV_RENDER__?.getStore();

		if (!render) {
			throw new Error(
				'`@sveltejs/kit/adapter/server` can only render during `vite dev`, while the `dev.respond` function of the adapter runs. In a build, the adapter has to point this import at the server that `builder.generateServerInstance` writes'
			);
		}

		return render(request);
	}
};

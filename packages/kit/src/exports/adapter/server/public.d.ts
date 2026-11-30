import { Server } from '@sveltejs/kit';

/**
 * The SvelteKit server for the app, for the entry that an adapter runs in both `vite dev` and
 * production. During `vite dev`, SvelteKit resolves this import to a server that renders in the
 * Vite environment that the entry runs in, which can be your platform's runtime instead of Node.
 * In a build, the adapter points it at the server that `builder.generateServerInstance` writes.
 * See [`respond`](https://svelte.dev/docs/kit/@sveltejs-kit#AdapterDevConfig).
 *
 * ```js
 * import { server } from '@sveltejs/kit/adapter/server';
 *
 * await server.init({ env });
 * const response = await server.respond(request, { getClientAddress: () => address });
 * ```
 * @since 3.3.0
 */
export const server: Server;

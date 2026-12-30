import { Adapter } from '@sveltejs/kit';
import { PluginConfig } from '@cloudflare/vite-plugin';

export default function plugin(options?: AdapterOptions): Adapter;

export interface AdapterOptions {
	/**
	 * Whether and where to persist the data of local bindings, such as KV and D1, during
	 * `vite dev` and `vite preview`.
	 * @default true
	 * @see https://developers.cloudflare.com/workers/vite-plugin/reference/api/#interface-pluginconfig
	 */
	persistState?: PluginConfig['persistState'];

	/**
	 * Whether bindings with `dev.remote` in `cloudflare.config.ts` connect to the real resources
	 * on your Cloudflare account during `vite dev` and `vite preview`.
	 * @default true
	 * @see https://developers.cloudflare.com/workers/local-development/#remote-bindings
	 */
	remoteBindings?: PluginConfig['remoteBindings'];

	/**
	 * The port the debugger should connect to during `vite dev` and `vite preview`. You may disable
	 * the debugging inspector by setting this to `false`.
	 * @default 9229
	 * @see https://developers.cloudflare.com/workers/vite-plugin/reference/debugging/
	 */
	inspectorPort?: PluginConfig['inspectorPort'];

	/**
	 * Whether to build a Worker. It defaults to `true`. Set this to `false` if you only
	 * want to deploy static assets. In that case, the adapter sets
	 * [`assets.notFoundHandling`](https://developers.cloudflare.com/workers/static-assets/#routing-behavior)
	 * to `"404-page"`, if not already set.
	 *
	 * @default true
	 * @since 9.0.0
	 */
	worker?: boolean;
}

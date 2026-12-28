import type { Adapter } from '@sveltejs/kit';
import './ambient.js';

export interface AdapterOptions {
	/**
	 * The directory to build the server to.
	 * @default 'build'
	 */
	out?: string;
	/**
	 * Generate `.br` and `.gz` variants of client and prerendered assets during the
	 * build. The server negotiates `Accept-Encoding` per request, preferring
	 * brotli over gzip. With `buildOptions.compile`, the variants are embedded in the executable.
	 * @default false
	 */
	precompress?: boolean;
	/**
	 * If you need to change the name of the environment variables used to configure
	 * the deployment (for example, to deconflict with environment variables you
	 * don't control), you can specify a prefix:
	 *
	 * ```js
	 * envPrefix: 'MY_CUSTOM_'
	 * ```
	 *
	 * ```sh
	 * MY_CUSTOM_HOST=127.0.0.1 \
	 * MY_CUSTOM_PORT=4000 \
	 * bun ./build
	 * ```
	 */
	envPrefix?: string;
	/**
	 * Default options passed to `Bun.serve`, except for those the adapter reserves.
	 * Environment variables take precedence. The options must be JSON-serializable.
	 */
	serverOptions?: Omit<
		import('bun').Serve.Options<never>,
		'fetch' | 'routes' | 'websocket' | 'error' | 'tls' | 'http3'
	>;
	/**
	 * Options for the `Bun.build` call that turns the server into an executable. Set `compile`
	 * to create one; if it does not specify an outfile, the executable is written to
	 * `<out>/server`. The entrypoint, output directory, top-level target, conditions, and module format
	 * are reserved. Without `compile`, the server is built by Vite and these options are ignored.
	 * @default {}
	 */
	buildOptions?: Omit<
		import('bun').BuildConfig,
		'entrypoints' | 'outdir' | 'target' | 'format' | 'conditions' | 'throw'
	>;
}

export default function plugin(options?: AdapterOptions): Adapter;

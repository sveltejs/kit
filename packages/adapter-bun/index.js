/** @import { Builder } from '@sveltejs/kit' */
import fs from 'node:fs';
import path from 'node:path';
import { bundleRuntime, isHidden } from '@sveltejs/adapter-server';

// bounds open file handles while every asset hashes concurrently
const MAX_OPEN_FILES = 64;
let open_files = 0;
/** @type {Array<() => void>} */
const file_waiters = [];

/**
 * Streams the file through the hasher so build memory stays bounded by chunk
 * size instead of total asset size.
 * @param {string} file
 * @returns {Promise<string>}
 */
async function hash_file(file) {
	if (open_files === MAX_OPEN_FILES) {
		await new Promise((resolve) => {
			file_waiters.push(() => resolve(undefined));
		});
	}
	open_files++;
	try {
		const hasher = new Bun.CryptoHasher('blake2b256');
		for await (const chunk of Bun.file(file).stream()) {
			hasher.update(chunk);
		}
		return hasher.digest('hex').slice(0, 16);
	} finally {
		open_files--;
		file_waiters.shift()?.();
	}
}

/**
 * The build-time validator for conditional requests: Bun only generates ETags for
 * in-memory static routes, not file-backed responses, so the adapter ships its own.
 * @param {string} file
 * @param {boolean} [precompress]
 * @returns {Promise<{ hash: string, mtime: number, br?: boolean, gz?: boolean }>}
 */
async function asset_meta(file, precompress = false) {
	const hash = await hash_file(file);

	/** @type {{ hash: string, mtime: number, br?: boolean, gz?: boolean }} */
	const meta = { hash, mtime: Bun.file(file).lastModified };
	if (precompress) {
		if (fs.existsSync(`${file}.br`)) meta.br = true;
		if (fs.existsSync(`${file}.gz`)) meta.gz = true;
	}

	return meta;
}

/** @type {typeof import('./index.js').default} */
export default function (opts = {}) {
	const { envPrefix = '', precompress = false, serverOptions = {}, buildOptions = {} } = opts;
	const embed = !!buildOptions.compile;

	return {
		name: '@sveltejs/adapter-bun',
		async adapt(builder) {
			if (typeof Bun === 'undefined') {
				throw new Error(
					'adapter-bun requires running the SvelteKit build with Bun. Use `bun run --bun build`.'
				);
			}

			// `builder.root` is undefined before SvelteKit 3.6
			const out = path.resolve(builder.root ?? '', opts.out ?? 'build');

			fs.rmSync(out, { recursive: true, force: true });

			// executables are compiled from the regular output, in a staging directory
			const dest = embed ? builder.getBuildDirectory('adapter-bun') : out;
			if (embed) fs.rmSync(dest, { recursive: true, force: true });

			builder.log.minor('Building server');

			const server = builder.getServerDirectory();
			builder.generateServerInstance(`${server}/server.js`);

			// values only known once the app is built, next to server/ so the chunks' `../adapter-bun.js` resolves
			const handoff_file = path.resolve(server, '../adapter-bun.js');
			fs.writeFileSync(
				handoff_file,
				[
					`import { dirname } from 'node:path';`,
					`import { fileURLToPath } from 'node:url';`,
					`export { server } from './server/server.js';`,
					`export const dir = dirname(fileURLToPath(import.meta.url));`,
					`export const app_dir = ${JSON.stringify(builder.config.appDir)};`,
					`export const base = ${JSON.stringify(builder.config.paths.base || '/')};`,
					`export const env_prefix = ${JSON.stringify(envPrefix)};`,
					`export const origin = ${JSON.stringify(builder.config.paths.origin)};`,
					`export const server_options = ${JSON.stringify(serverOptions)};`,
					...(await create_assets({ builder, dest, precompress }))
				].join('\n')
			);

			const entrypoint = `${server}/adapter-index.js`;

			if (builder.hasServerInstrumentationFile()) {
				builder.instrument({
					entrypoint,
					instrumentation: `${server}/instrumentation.server.js`,
					initializer: builder.createInstrumentationInitializer({ outputDirectory: server }),
					module: { exports: [] }
				});
			}

			builder.copy(server, `${dest}/server`);
			builder.copy(handoff_file, `${dest}/adapter-bun.js`);
			fs.writeFileSync(`${dest}/index.js`, `import './server/adapter-index.js';\n`);

			if (!embed) return;

			const options = typeof buildOptions.compile === 'object' ? buildOptions.compile : {};

			const result = await Bun.build({
				...buildOptions,
				sourcemap: buildOptions.sourcemap ?? 'external',
				entrypoints: [`${dest}/index.js`],
				target: 'bun',
				format: 'esm',
				conditions: ['bun', 'node'],
				throw: false,
				outdir: out,
				compile: {
					outfile: 'server',
					...(typeof buildOptions.compile === 'string' ? { target: buildOptions.compile } : {}),
					...options,
					// Bun fails on a missing directory, and an app may not prerender anything
					assets: [`${dest}/client`, `${dest}/prerendered`]
						.filter((dir) => fs.existsSync(dir))
						.concat(options.assets ?? [])
				}
			});
			if (!result.success) {
				for (const log of result.logs) {
					// BuildMessage properties are not enumerable, so console.error(log) prints `{}`
					const message = log.message ?? String(log);
					if (log.level === 'error') builder.log.error(message);
					else if (log.level === 'warning') builder.log.warn(message);
					else builder.log.info(message);
				}
				throw new AggregateError(result.logs);
			}
		},

		supports: {
			read: () => true,
			instrumentation: () => true
		},

		vite: {
			plugins: {
				post: [
					bundleRuntime({
						name: '@sveltejs/adapter-bun',
						src: new URL('./src', import.meta.url),
						input: { 'adapter-index': 'index.js' }
					})
				]
			}
		}
	};
}

/**
 * The static asset table, as data the bundled `src/assets.js` turns into a lookup at startup.
 * @param {object} options
 * @param {Builder} options.builder
 * @param {string} options.dest
 * @param {boolean} options.precompress
 * @returns {Promise<string[]>}
 */
async function create_assets({ builder, dest, precompress }) {
	// sorted so an exact file precedes the aliases derived from it, as in adapter-node's table
	const client_files = builder
		.writeClient(`${dest}/client`)
		.filter((file) => !isHidden(file))
		.sort();
	const prerendered_files = builder.writePrerendered(`${dest}/prerendered`);

	if (precompress) {
		await Promise.all([
			builder.compress(`${dest}/client`),
			builder.compress(`${dest}/prerendered`)
		]);
	}

	/**
	 * @param {string} kind
	 * @param {string} url
	 * @param {string} dir
	 * @param {string} [filename]
	 */
	const entry = async (kind, url, dir, filename = url) => {
		const file = `${dest}/${dir}/${filename}`;
		return `[${JSON.stringify(kind)}, ${JSON.stringify(url)}, ${JSON.stringify(filename)}, ${JSON.stringify(await asset_meta(file, precompress))}]`;
	};

	const pages = [...builder.prerendered.pages];
	const page_files = new Set(pages.map(([_, { file }]) => file));

	const assets = await Promise.all([
		...client_files.map((file) => entry('client_asset', file, 'client')),
		...pages.map(([path, { file }]) => entry('prerendered_page', path, 'prerendered', file)),
		...prerendered_files
			.filter((file) => !page_files.has(file))
			.map((file) => entry('prerendered_asset', file, 'prerendered'))
	]);

	const server_assets = builder.findServerAssets(
		builder.routes.filter((route) => route.prerender !== true)
	);

	const redirects = [...builder.prerendered.redirects].map(([src, { status, location }]) => {
		return [src, status, location];
	});

	return [
		`export const assets = [\n${assets.join(',\n')}\n];`,
		`export const redirects = ${JSON.stringify(redirects)};`,
		`export const server_assets = ${JSON.stringify(server_assets)};`
	];
}

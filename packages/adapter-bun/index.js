/** @import { Builder } from '@sveltejs/kit' */
import fs from 'node:fs';
import path from 'node:path';
import { bundleRuntime, isHidden } from '@sveltejs/adapter-server';

const buffer = Buffer.allocUnsafe(64 * 1024);

/**
 * The build-time validator for conditional requests: Bun only generates ETags for
 * in-memory static routes, not file-backed responses, so the adapter ships its own.
 * Hashes a buffer at a time, so that a large file is never held in memory
 * @param {string} file
 * @param {boolean} [precompress]
 */
function asset_meta(file, precompress = false) {
	const hasher = new Bun.CryptoHasher('blake2b256');
	const fd = fs.openSync(file, 'r');
	try {
		let read;
		while ((read = fs.readSync(fd, buffer)) > 0) hasher.update(buffer.subarray(0, read));
	} finally {
		fs.closeSync(fd);
	}

	/** @type {{ hash: string, mtime: number, br?: boolean, gz?: boolean }} */
	const meta = {
		hash: hasher.digest('hex').slice(0, 16),
		mtime: Bun.file(file).lastModified
	};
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

			// executables are compiled from the regular output, in a staging directory. Ahead-of-time
			// compilation keeps the layout on disk, so the assets have to be next to the hand-off module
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
					`export { server } from './server/server.js';`,
					`export const dir = import.meta.dir;`,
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
				const instrumentation = `${server}/instrumentation.server.js`;
				const initializer = builder.createInstrumentationInitializer({ outputDirectory: server });

				builder.instrument({
					entrypoint,
					instrumentation,
					initializer,
					module: { exports: [] }
				});

				// custom servers import handler.js directly, so it needs its own wrapper
				builder.instrument({
					entrypoint: `${server}/handler.js`,
					instrumentation,
					start: `${server}/handler-start.js`,
					initializer,
					module: { exports: ['handler', 'options'] }
				});
			}

			builder.copy(server, `${dest}/server`);
			builder.copy(handoff_file, `${dest}/adapter-bun.js`);
			fs.writeFileSync(`${dest}/index.js`, `import './server/adapter-index.js';\n`);
			fs.writeFileSync(`${dest}/handler.js`, `export * from './server/handler.js';\n`);

			if (!embed) return;

			const options = typeof buildOptions.compile === 'object' ? buildOptions.compile : {};

			const result = await Bun.build({
				...buildOptions,
				sourcemap: buildOptions.sourcemap ?? 'linked',
				entrypoints: [`${dest}/index.js`],
				target: 'bun',
				format: 'esm',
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
			for (const log of result.logs) {
				// `Bun.inspect(log)` would print source lines, which can contain private environment variables
				const { position } = log;
				const message = position
					? `${position.file}:${position.line}:${position.column}: ${log.message}`
					: log.message;
				if (log.level === 'error') builder.log.error(message);
				// typed as `warning`, but Bun reports `warn`
				else if (log.level.startsWith('warn')) builder.log.warn(message);
				else builder.log.info(message);
			}
			if (!result.success) throw new AggregateError(result.logs);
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
						input: { 'adapter-index': 'index.js', handler: 'handler.js' }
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
	const entry = (kind, url, dir, filename = url) => {
		const file = `${dest}/${dir}/${filename}`;
		return [kind, url, filename, asset_meta(file, precompress)];
	};

	const pages = [...builder.prerendered.pages];
	const page_files = new Set(pages.map(([_, { file }]) => file));

	const assets = [
		...client_files.map((file) => entry('client_asset', file, 'client')),
		...pages.map(([path, { file }]) => entry('prerendered_page', path, 'prerendered', file)),
		...prerendered_files
			.filter((file) => !page_files.has(file))
			.map((file) => entry('prerendered_asset', file, 'prerendered'))
	];

	const server_assets = builder.findServerAssets(
		builder.routes.filter((route) => route.prerender !== true)
	);

	const redirects = [...builder.prerendered.redirects].map(([src, { status, location }]) => {
		return [src, status, location];
	});

	return [
		`export const assets = ${JSON.stringify(assets)};`,
		`export const redirects = ${JSON.stringify(redirects)};`,
		`export const server_assets = ${JSON.stringify(server_assets)};`
	];
}

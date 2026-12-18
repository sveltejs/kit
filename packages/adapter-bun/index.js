/** @import { Builder } from '@sveltejs/kit' */
import fs from 'node:fs';
import path from 'node:path';
import { bundleRuntime, isHidden } from '@sveltejs/adapter-server';

/**
 * The build-time validator for conditional requests: Bun only generates ETags for
 * in-memory static routes, not file-backed responses, so the adapter ships its own.
 * The file is hashed a buffer at a time, each chunk seeded with the hash of those before it
 * @param {string} file
 * @param {Buffer} buffer
 * @param {boolean} precompress
 */
function asset_meta(file, buffer, precompress) {
	const fd = fs.openSync(file, 'r');
	let hash = 0n;
	let size = 0;

	try {
		let read;
		while ((read = fs.readSync(fd, buffer)) > 0) {
			hash = Bun.hash.xxHash64(buffer.subarray(0, read), hash);
			size += read;
		}
	} finally {
		fs.closeSync(fd);
	}

	/** @type {{ hash: string, size: number, mtime: number, br?: boolean, gz?: boolean }} */
	const meta = { hash: hash.toString(16), size, mtime: Bun.file(file).lastModified };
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

			if (precompress && embed) {
				builder.log.warn(
					'precompress is ignored with buildOptions.compile: embedded assets are imported by identity path'
				);
			}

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
					`export const embed = ${embed};`,
					`export const env_prefix = ${JSON.stringify(envPrefix)};`,
					`export const origin = ${JSON.stringify(builder.config.paths.origin)};`,
					`export const server_options = ${JSON.stringify(serverOptions)};`,
					...(await create_assets({ builder, out, embed, precompress: precompress && !embed }))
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

			if (!embed) {
				builder.copy(server, `${out}/server`);
				builder.copy(handoff_file, `${out}/adapter-bun.js`);
				fs.writeFileSync(`${out}/index.js`, `import './server/adapter-index.js';\n`);
				return;
			}

			const result = await Bun.build({
				...buildOptions,
				sourcemap: buildOptions.sourcemap ?? 'external',
				entrypoints: [entrypoint],
				target: 'bun',
				format: 'esm',
				conditions: ['bun', 'node'],
				throw: false,
				outdir: out,
				compile: {
					outfile: 'server',
					...(typeof buildOptions.compile === 'string' ? { target: buildOptions.compile } : {}),
					...(typeof buildOptions.compile === 'object' ? buildOptions.compile : {})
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
 * @param {string} options.out
 * @param {boolean} options.embed
 * @param {boolean} options.precompress
 * @returns {Promise<string[]>}
 */
async function create_assets({ builder, out, embed, precompress }) {
	// executables embed the files from a staging directory instead of shipping them in `out`
	const dest = embed ? builder.getBuildDirectory('adapter-bun') : out;
	if (embed) fs.rmSync(dest, { recursive: true, force: true });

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

	/** @type {Map<string, string>} */
	const embedded = new Map();
	const buffer = Buffer.allocUnsafe(64 * 1024);

	/**
	 * @param {string} kind
	 * @param {string} url
	 * @param {string} dir
	 * @param {string} [filename]
	 */
	const entry = (kind, url, dir, filename = url) => {
		const file = `${dest}/${dir}/${filename}`;
		if (embed) embedded.set(file, `asset_${embedded.size}`);
		return `[${JSON.stringify(kind)}, ${JSON.stringify(url)}, ${embedded.get(file) ?? JSON.stringify(filename)}, ${JSON.stringify(asset_meta(file, buffer, precompress))}]`;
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

	const server_assets = builder
		.findServerAssets(builder.routes.filter((route) => route.prerender !== true))
		.map((file) => {
			if (!embed) return `[${JSON.stringify(file)}]`;
			const asset = embedded.get(`${dest}/client/${file}`);
			if (asset === undefined) throw new Error(`Could not find server asset ${file}`);
			return `[${JSON.stringify(file)}, ${asset}]`;
		});

	const redirects = [...builder.prerendered.redirects].map(([src, { status, location }]) => {
		return [src, status, location];
	});

	return [
		...[...embedded].map(
			([file, asset]) =>
				`import ${asset} from ${JSON.stringify(path.resolve(file))} with { type: 'file' };`
		),
		`export const assets = [\n${assets.join(',\n')}\n];`,
		`export const redirects = ${JSON.stringify(redirects)};`,
		`export const server_assets = [\n${server_assets.join(',\n')}\n];`
	];
}

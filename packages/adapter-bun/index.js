/** @import { Builder } from '@sveltejs/kit' */
import fs from 'node:fs';
import path from 'node:path';
import { bundleRuntime, isHidden } from '@sveltejs/adapter-server';

// on Linux, Bun sends a file of 1 MiB or more with sendfile, which costs less than answering from memory
const MAX_FILE_SIZE = 1024 * 1024;
// the most the server holds in memory, across every file and precompressed variant
const MAX_MEMORY = 64 * 1024 * 1024;

/**
 * The build-time validators for conditional requests and the precompressed variants of a file,
 * with the bytes the server would hold if it answered for the file from memory
 * @param {string} file
 * @param {boolean} precompress
 */
function asset_meta(file, precompress) {
	const source = Bun.file(file);
	const small = source.size < MAX_FILE_SIZE;

	/** @type {{ hash: string, mtime: number, br?: boolean, gz?: boolean, memory?: boolean }} */
	const meta = {
		// `Bun.hash` takes one buffer, so a file too large to be read whole is mapped
		hash: Bun.hash.xxHash64(small ? fs.readFileSync(file) : Bun.mmap(file)).toString(16),
		mtime: source.lastModified
	};

	let bytes = small ? source.size : Infinity;

	if (precompress) {
		for (const encoding of /** @type {const} */ (['br', 'gz'])) {
			const variant = fs.statSync(`${file}.${encoding}`, { throwIfNoEntry: false });
			if (!variant) continue;

			meta[encoding] = true;
			bytes += variant.size;
		}
	}

	return { meta, bytes };
}

/** @type {import('./index.js').default} */
export default function (opts = {}) {
	const {
		out = 'build',
		envPrefix = '',
		precompress = false,
		serverOptions = {},
		buildOptions = {}
	} = opts;
	const embed = !!buildOptions.compile;

	return {
		name: '@sveltejs/adapter-bun',
		async adapt(builder) {
			if (typeof Bun === 'undefined') {
				throw new Error(
					'adapter-bun requires running the SvelteKit build with Bun. Use `bun run --bun build`.'
				);
			}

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

	/**
	 * @param {string} kind
	 * @param {string} url
	 * @param {string} dir
	 * @param {string} [filename]
	 */
	const entry = (kind, url, dir, filename = url) => {
		const file = `${dest}/${dir}/${filename}`;
		if (embed) embedded.set(file, `asset_${embedded.size}`);
		return {
			tuple: `${JSON.stringify(kind)}, ${JSON.stringify(url)}, ${embedded.get(file) ?? JSON.stringify(filename)}`,
			...asset_meta(file, precompress)
		};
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

	// An executable already holds its embedded files in memory. Otherwise the server answers
	// from memory for the files that fit, smallest first so that most do
	if (!embed) {
		let memory = MAX_MEMORY;
		for (const asset of [...assets].sort((a, b) => a.bytes - b.bytes)) {
			if ((memory -= asset.bytes) < 0) break;
			asset.meta.memory = true;
		}
	}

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
		`export const assets = [\n${assets.map(({ tuple, meta }) => `[${tuple}, ${JSON.stringify(meta)}]`).join(',\n')}\n];`,
		`export const redirects = ${JSON.stringify(redirects)};`,
		`export const server_assets = [\n${server_assets.join(',\n')}\n];`
	];
}

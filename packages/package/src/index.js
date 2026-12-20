import * as fs from 'node:fs';
import * as path from 'node:path';
import { styleText } from 'node:util';
import chokidar from 'chokidar';
import { preprocess } from 'svelte/compiler';
import {
	analyze,
	is_declaration_file,
	resolve_imports,
	resolve_ts_endings,
	scan,
	strip_lang_tags,
	write
} from './utils.js';
import { create_compiler } from './typescript.js';
import { create_validator } from './validate.js';

/**
 * @param {import('./types.js').Options} options
 */
export async function build(options) {
	const compiler = create_compiler(options.cwd);
	try {
		const { analyse_code, validate } = create_validator(options);
		await do_build(options, analyse_code, compiler);
		validate();
	} finally {
		await compiler.close();
	}
}

/**
 * @param {import('./types.js').Options} options
 * @param {(name: string, code: string) => void} analyse_code
 * @param {ReturnType<typeof create_compiler>} compiler
 */
async function do_build(options, analyse_code, compiler) {
	const { input, output, temp, extensions, alias, tsconfig } = normalize_options(options);

	if (!fs.existsSync(input)) {
		throw new Error(`${path.relative('.', input)} does not exist`);
	}

	fs.rmSync(temp, { force: true, recursive: true });
	fs.mkdirSync(temp, { recursive: true });

	const scanned = scan(input, extensions);

	for (const file of scanned.files) {
		await process_file(
			input,
			temp,
			file,
			scanned.names,
			options.config.preprocess,
			alias,
			tsconfig,
			analyse_code,
			compiler
		);
	}

	// As in watch mode, copy handwritten files first so generated declarations win.
	if (options.types) {
		await compiler.emit_dts(input, temp, output, alias, scanned, tsconfig);
	}

	if (!options.preserve_output) {
		fs.rmSync(output, { force: true, recursive: true });
	}

	fs.mkdirSync(output, { recursive: true });
	fs.cpSync(temp, output, { recursive: true, dereference: true });

	console.log(
		styleText(
			['bold', 'green'],
			`${path.relative(options.cwd, input)} -> ${path.relative(options.cwd, output)}`
		)
	);
}

/**
 * @param {import('./types.js').Options} options
 */
export async function watch(options) {
	const compiler = create_compiler(options.cwd);
	try {
		const { analyse_code, validate } = create_validator(options);

		await do_build(options, analyse_code, compiler);

		validate();

		const { input, output, extensions, alias, tsconfig } = normalize_options(options);

		const message = `\nWatching ${path.relative(options.cwd, input)} for changes...\n`;

		console.log(message);

		/** @type {Array<{ file: import('./types.js').File, type: string }>} */
		const pending = [];

		/** @type {Set<() => void>} */
		const waiters = new Set();

		/** @type {NodeJS.Timeout | undefined} */
		let timeout;
		let running = Promise.resolve();
		/** @type {Promise<void> | undefined} */
		let closing;

		const watcher = chokidar.watch(input, { ignoreInitial: true });
		/** @type {Promise<void>} */
		const ready = new Promise((resolve) => watcher.once('ready', resolve));

		watcher.on('all', (type, filepath) => {
			if (closing) return;
			const file = analyze(path.relative(input, filepath), extensions);
			pending.push({ file, type });

			clearTimeout(timeout);
			timeout = setTimeout(async () => {
				const events = pending.splice(0);
				const batch = running
					.then(() => {
						if (!closing) return process_batch(events);
					})
					.catch((error) => console.error(error));

				running = batch;
				await batch;
				// A later batch may already be queued or still debouncing.
				if (running === batch && pending.length === 0) settle();
			}, 100);
		});

		/**
		 * @param {typeof pending} events
		 * @returns {Promise<void>}
		 */
		async function process_batch(events) {
			// Configs (including extends) may have changed outside the watched input directory.
			compiler.clear_cache();
			const scanned = scan(input, extensions);
			const { files, names } = scanned;
			let errored = false;

			// Adding or removing JSON or its types can change imports in other handwritten
			// declarations. Generated declarations are already refreshed below.
			if (
				events.some(
					({ file, type }) =>
						(type === 'add' || type === 'unlink') &&
						/\.(?:json(?:\.d\.ts)?|d\.json\.ts)$/.test(file.name)
				)
			) {
				const changed = new Set(events.map(({ file }) => file.name));
				for (const file of files) {
					if (is_declaration_file(file.name) && !changed.has(file.name)) {
						events.push({ file, type: 'change' });
					}
				}
			}

			for (const { file, type } of events) {
				if (type === 'unlink') {
					remove_file(output, file, files, options.types);
					// Restore any handwritten files that the previous emit overwrote.
					if (options.types && file.declaration) {
						for (const name of [file.declaration, `${file.declaration}.map`]) {
							if (names.has(name)) events.push({ file: analyze(name, extensions), type: 'change' });
						}
					}
				} else if (type === 'add' || type === 'change') {
					console.log(`Processing ${file.name}`);
					try {
						await process_file(
							input,
							output,
							file,
							names,
							options.config.preprocess,
							alias,
							tsconfig,
							analyse_code,
							compiler
						);
					} catch (e) {
						errored = true;
						console.error(e);
					}
				}
			}

			if (!errored && options.types) {
				try {
					await compiler.emit_dts(input, output, output, alias, scanned, tsconfig);
					console.log('Updated .d.ts files');
				} catch (e) {
					errored = true;
					console.error(e);
				}
			}

			if (!errored) {
				validate();
			}

			console.log(message);
		}

		/** @returns {void} */
		function settle() {
			for (const done of waiters) done();
			waiters.clear();
		}

		/** @returns {Promise<void>} */
		async function shutdown() {
			clearTimeout(timeout);
			pending.length = 0;
			try {
				await watcher.close();
			} finally {
				await running;
				await compiler.close();
			}
		}

		return {
			watcher,
			ready,
			close: () => (closing ??= shutdown().finally(settle)),
			/** @returns {Promise<void>} */
			settled: () => {
				if (closing) return Promise.resolve();
				return new Promise((resolve, reject) => {
					const done = () => {
						clearTimeout(timer);
						resolve();
					};
					const timer = setTimeout(() => {
						waiters.delete(done);
						reject(new Error('Timed out'));
					}, 1000);
					waiters.add(done);
				});
			}
		};
	} catch (error) {
		await compiler.close();
		throw error;
	}
}

/**
 * Keep paths relative to the input until we write or remove files, so alias
 * resolution works the same way in the two parallel output directories.
 * @param {string} output
 * @param {string} file
 * @returns {string}
 */
function output_path(output, file) {
	const types = is_declaration_file(file.replace(/\.map$/, ''));
	return path.join(output, types ? 'types' : 'src', file);
}

/**
 * @param {string} output
 * @param {import('./types.js').File} file
 * @param {import('./types.js').File[]} files
 * @param {boolean} types
 * @returns {void}
 */
function remove_file(output, file, files, types) {
	const candidates = [file.dest];
	if (types && file.declaration) {
		candidates.push(file.declaration, `${file.declaration}.map`);
	}

	for (const candidate of candidates) {
		// if foo.ts was renamed to foo.js, avoid deleting the transformed file with the same name
		if (files.some((current) => current.dest === candidate)) continue;

		const resolved = output_path(output, candidate);

		if (fs.existsSync(resolved)) {
			fs.unlinkSync(resolved);

			const parent = path.dirname(resolved);
			if (parent !== output && fs.readdirSync(parent).length === 0) {
				fs.rmdirSync(parent);
			}
		}
	}
	console.log(`Removed ${file.dest}`);
}

/**
 * @param {import('./types.js').Options} options
 */
function normalize_options(options) {
	const input = path.resolve(options.cwd, options.input);
	const output = path.resolve(options.cwd, options.output);
	const preserve_output = options.preserve_output;
	const temp = path.resolve(options.cwd, options.config.outDir ?? '.svelte-kit', '__package__');
	const extensions = options.config.extensions ?? ['.svelte'];
	const tsconfig = options.tsconfig ? path.resolve(options.cwd, options.tsconfig) : undefined;

	/** @type {Record<string, string>} */
	const alias = { ...(options.config.alias ?? {}) };

	// Read `#`-prefixed imports from package.json and add them as aliases
	const pkg_path = path.resolve(options.cwd, 'package.json');
	if (fs.existsSync(pkg_path)) {
		try {
			const imports = JSON.parse(fs.readFileSync(pkg_path, 'utf-8')).imports;
			if (imports) {
				// Add `/*` entries first (as trailing-slash keys for prefix matching)
				for (const [key, raw_value] of Object.entries(imports)) {
					if (key.startsWith('#') && key.endsWith('/*')) {
						const value = normalize_import_value(raw_value);
						if (value) {
							// Strip the trailing /* from the value — it's a wildcard, not a literal path
							const dir = value.endsWith('/*') ? value.slice(0, -2) : value;
							alias[key.slice(0, -2) + '/'] = path.resolve(options.cwd, dir);
						}
					}
				}
				// Then add exact entries (for exact import matching)
				for (const [key, raw_value] of Object.entries(imports)) {
					if (key.startsWith('#') && !key.endsWith('/*')) {
						const value = normalize_import_value(raw_value);
						if (value) {
							alias[key] = path.resolve(options.cwd, value);
						}
					}
				}
			}
		} catch {
			// malformed package.json — ignore
		}
	}

	return {
		input,
		output,
		preserve_output,
		temp,
		extensions,
		alias,
		tsconfig
	};
}

/**
 * @param {string | Record<string, string>} value
 * @returns {string | null}
 */
function normalize_import_value(value) {
	if (typeof value === 'string') {
		return value.replace(/^\.\//, '');
	}
	if (value && typeof value === 'object' && typeof value.default === 'string') {
		return value.default.replace(/^\.\//, '');
	}
	return null;
}

/**
 * @param {string} input
 * @param {string} output
 * @param {import('./types.js').File} file
 * @param {Set<string>} names
 * @param {import('svelte/compiler').PreprocessorGroup | undefined} preprocessor
 * @param {Record<string, string>} aliases
 * @param {string | undefined} tsconfig
 * @param {(name: string, code: string) => void} analyse_code
 * @param {ReturnType<typeof create_compiler>} compiler
 */
async function process_file(
	input,
	output,
	file,
	names,
	preprocessor,
	aliases,
	tsconfig,
	analyse_code,
	compiler
) {
	const filename = path.join(input, file.name);
	const dest = output_path(output, file.dest);

	const declaration = is_declaration_file(file.name);
	if (file.is_svelte || declaration || file.name.endsWith('.ts') || file.name.endsWith('.js')) {
		let contents = fs.readFileSync(filename, 'utf-8');

		if (file.is_svelte) {
			if (preprocessor) {
				const preprocessed = (await preprocess(contents, preprocessor, { filename })).code;
				contents = strip_lang_tags(preprocessed);
			}
		}

		// Resolve aliases before transpiling so TypeScript can rewrite their extensions too.
		contents = resolve_imports(
			input,
			file.name,
			contents,
			aliases,
			declaration ? names : undefined
		);

		if (file.name.endsWith('.ts') && !declaration) {
			contents = await compiler.transpile_ts(tsconfig, filename, contents);
		} else if (file.is_svelte) {
			const options = await compiler.load_tsconfig(tsconfig, filename);
			// Mimic TypeScript's transpileModule behavior for Svelte files
			if (options.rewriteRelativeImportExtensions) {
				contents = resolve_ts_endings(contents);
			}
		}

		analyse_code(file.name, contents);
		write(dest, contents);
	} else if (fs.existsSync(filename)) {
		// copyFileSync rather than cpSync: cpSync with dereference errors on symlinked sources
		fs.mkdirSync(path.dirname(dest), { recursive: true });
		fs.copyFileSync(filename, dest);
	}
}

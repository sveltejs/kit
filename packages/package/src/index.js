import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { styleText } from 'node:util';
import { walk } from './filesystem.js';
import { create_compiler } from './typescript.js';
import { analyse_module, is_declaration_file } from './utils.js';
import { validate } from './validate.js';

/** @param {import('./types.js').Options} options */
function create_builder(options) {
	const { cwd, types } = options;
	const input = path.resolve(cwd, options.input);
	const output = path.resolve(cwd, options.output);
	/** @type {Awaited<ReturnType<typeof create_compiler>> | undefined} */
	let compiler;
	/** @type {Map<string, string | number> | undefined} */
	let previous;

	async function run() {
		if (!fs.existsSync(input)) throw new Error(`${path.relative('.', input)} does not exist`);
		const manifest = path.join(cwd, 'package.json');
		const pkg = fs.existsSync(manifest) ? JSON.parse(fs.readFileSync(manifest, 'utf8')) : {};
		/** @type {Record<string, string>} */
		const aliases = {};
		for (const [key, target] of Object.entries(pkg.imports ?? {})) {
			const value = typeof target === 'string' ? target : target?.default;
			if (!key.startsWith('#') || typeof value !== 'string' || !value.startsWith('./')) continue;
			aliases[key.replace(/\/\*$/, '/')] = path.resolve(cwd, value.replace(/\/\*$/, ''));
		}

		/** @type {Map<string, string | number>} Code is tracked by content, assets by change time. */
		const current = new Map();
		const sources = [];
		for (const file of walk(input)) {
			const source = path.join(input, file);
			const declaration = is_declaration_file(file);
			if (!declaration && /\.m?ts$/.test(file)) {
				sources.push(file);
			} else if (file.endsWith('.svelte') || /\.m?js$/.test(file) || declaration) {
				const text = fs.readFileSync(source, 'utf8');
				if (types) sources.push(file);
				current.set((declaration ? 'types/' : 'src/') + file, text);
			} else {
				const stamp = fs.statSync(source).ctimeMs;
				const map = file.endsWith('.map') && is_declaration_file(file.slice(0, -4));
				current.set((map ? 'types/' : 'src/') + file, stamp);
				// Keep relative imports in declarations (and their maps) intact.
				if (file.endsWith('.json')) current.set('types/' + file, stamp);
			}
		}

		if (sources.some((file) => !is_declaration_file(file))) {
			compiler ??= await create_compiler(cwd);
			await compiler.emit({
				input,
				output,
				sources,
				types,
				tsconfig: options.tsconfig,
				current
			});
		}

		const modules = new Map();
		for (const [name, text] of current) {
			if (typeof text !== 'string' || name.endsWith('.map')) continue;
			const file = name.slice(name.indexOf('/') + 1);
			const result = analyse_module(input, file, text, aliases);
			if (name.startsWith('src/')) modules.set(file, result);
			current.set(name, result.code);
		}

		// Only publish successful builds. Compare the actual output sets, not watch events:
		// removing a source may also remove its map or restore a handwritten declaration.
		if (!previous && !options.preserve_output) fs.rmSync(output, { recursive: true, force: true });
		for (const name of previous?.keys() ?? []) {
			if (current.has(name)) continue;
			const dest = path.join(output, name);
			fs.rmSync(dest, { force: true });
			const parent = path.dirname(dest);
			if (fs.existsSync(parent) && !fs.readdirSync(parent).length) fs.rmdirSync(parent);
		}
		for (const [name, value] of current) {
			const dest = path.join(output, name);
			if (previous?.get(name) === value && fs.existsSync(dest)) continue;
			fs.mkdirSync(path.dirname(dest), { recursive: true });
			if (typeof value === 'string') fs.writeFileSync(dest, value);
			else fs.copyFileSync(path.join(input, name.slice(name.indexOf('/') + 1)), dest);
		}
		previous = current;
		console.log(
			styleText(['bold', 'green'], `${path.relative(cwd, input)} -> ${path.relative(cwd, output)}`)
		);
		const warnings = validate(pkg, modules, options);
		if (warnings.length) {
			console.log(
				styleText(
					['bold', 'yellow'],
					'@sveltejs/package found the following issues while packaging your library:'
				)
			);
			for (const warning of warnings) console.log(styleText('yellow', `${warning}\n`));
		}
	}

	return { input, run, close: () => compiler?.close() };
}

/** @param {import('./types.js').Options} options */
export async function build(options) {
	const builder = create_builder(options);
	try {
		await builder.run();
	} finally {
		await builder.close();
	}
}

/** @param {import('./types.js').Options} options */
export async function watch(options) {
	const builder = create_builder(options);
	let watcher = new AbortController();
	// Node 22's recursive Linux watcher tracks individual inodes and loses edits
	// after an atomic save. Watch directories instead (nodejs/node#65486).
	const recursive = process.platform !== 'linux';
	let refresh = false;

	function observe() {
		const { signal } = watcher;
		fs.watch(builder.input, { recursive, signal }, changed);
		if (recursive) return;

		try {
			for (const entry of fs.readdirSync(builder.input, { recursive: true, withFileTypes: true })) {
				if (entry.isDirectory()) {
					fs.watch(path.join(entry.parentPath, entry.name), { signal }, changed);
				}
			}
		} catch (error) {
			// A subdirectory disappeared between the scan and fs.watch. Rescan once things settle.
			if (/** @type {NodeJS.ErrnoException} */ (error).code !== 'ENOENT') throw error;
			changed('rename');
		}
	}

	let running = Promise.resolve();
	/** @type {NodeJS.Timeout | undefined} */
	let timeout;
	/** @type {Array<() => void>} */
	const waiters = [];

	/** @param {string} event */
	function changed(event) {
		refresh ||= !recursive && event === 'rename';
		clearTimeout(timeout);
		timeout = setTimeout(() => {
			timeout = undefined;
			if (refresh) {
				refresh = false;
				watcher.abort();
				watcher = new AbortController();
				observe();
			}
			const batch = running.then(builder.run).catch((error) => console.error(error));
			running = batch;
			void batch.then(() => {
				if (!timeout && running === batch) for (const done of waiters.splice(0)) done();
			});
		}, 100);
	}

	try {
		await builder.run();
		observe();
	} catch (error) {
		watcher.abort();
		await builder.close();
		throw error;
	}

	console.log(`Watching ${path.relative(options.cwd, builder.input)} for changes...`);
	return {
		/** @returns {Promise<void>} */
		settled: () => new Promise((resolve) => waiters.push(resolve)),
		async close() {
			clearTimeout(timeout);
			watcher.abort();
			await running;
			await builder.close();
		}
	};
}

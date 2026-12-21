import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { posixify } from './filesystem.js';
import { is_declaration_file } from './utils.js';

const require = createRequire(import.meta.url);

/** @param {string} cwd */
export async function create_compiler(cwd) {
	let version;
	try {
		version = require('typescript/package.json').version;
	} catch {
		throw new Error(
			'Install TypeScript 7.1 or newer to transpile TypeScript or generate declarations'
		);
	}
	const [major, minor] = version.split('.').map(Number);
	if (major < 7 || (major === 7 && minor < 1)) {
		throw new Error(`TypeScript 7.1 or newer is required (found ${version})`);
	}
	const ts = await import('typescript/async');
	const { createFileSystemLayer } = await import('typescript/fs');
	const api = new ts.API({ cwd, runExternalCode: true });

	/** @param {readonly import('typescript/async').Diagnostic[]} diagnostics */
	function check(diagnostics) {
		const errors = diagnostics.filter((d) => d.category === ts.DiagnosticCategory.Error);
		if (errors.length) throw new Error(ts.formatDiagnostics(errors, api));
	}

	/**
	 * @param {{input: string, output: string, sources: string[], types: boolean, tsconfig?: string, current: Map<string, string | number>}} options
	 */
	async function emit({ input, output, sources, types, tsconfig, current }) {
		const filename = tsconfig ? path.resolve(cwd, tsconfig) : find_config(input);
		const { config, error } = await api.readConfigFile(filename);
		if (error) check([error]);
		const project = /** @type {any} */ (config);
		// Kit allows .ts imports with noEmit. When emitting JS those paths need rewriting.
		const { options } = await api.parseJsonConfigFileContent(
			{ ...project, files: [], include: [], contentMappers: [] },
			{ configFileName: filename }
		);
		const rewrite =
			options.rewriteRelativeImportExtensions ?? options.allowImportingTsExtensions ?? false;

		// A handwritten declaration that will be overwritten must not influence inference
		// in other modules either (e.g. importing item.js normally resolves item.d.ts first).
		const generated = new Set();
		for (const file of sources) {
			if (is_declaration_file(file)) continue;
			generated.add(
				file.endsWith('.svelte')
					? file.slice(0, -7) + '.d.svelte.ts'
					: file.replace(/\.(m?)[jt]s$/, '.d.$1ts')
			);
		}
		/** @type {string[]} */
		const files = [];
		/** @type {string[]} */
		const removed_paths = [];
		for (const file of sources) {
			(generated.has(file) ? removed_paths : files).push(path.join(input, file));
		}
		const src = path.join(output, 'src');
		const declarations = path.join(output, 'types');

		// Overlay the config in place so relative paths and extends still work. The input
		// directory, not the surrounding application, determines the roots of this project.
		project.files = files;
		project.include = [];
		project.references = [];
		project.contentMappers = [];
		if (types && sources.some((name) => name.endsWith('.svelte'))) {
			project.contentMappers.push({
				package: path.dirname(require.resolve('@sveltejs/ts-content-mapper/package.json')),
				include: [posixify(input) + '/**/*.svelte'],
				options: { mode: 'dts' }
			});
		} else if (types && sources.some((name) => /\.svelte\.[jt]s$/.test(name))) {
			// Without components the mapper never runs, but rune modules still need Svelte's globals.
			const pkg = require.resolve('svelte/package.json');
			files.push(path.resolve(path.dirname(pkg), require(pkg).types));
		}
		project.compilerOptions = {
			...project.compilerOptions,
			allowJs: true,
			allowImportingTsExtensions: null,
			rewriteRelativeImportExtensions: rewrite,
			isolatedDeclarations: false,
			noCheck: true,
			noEmit: false,
			noEmitOnError: false,
			emitDeclarationOnly: false,
			composite: false,
			incremental: false,
			tsBuildInfoFile: null,
			sourceMap: false,
			inlineSourceMap: false,
			inlineSources: false,
			sourceRoot: null,
			mapRoot: null,
			declaration: types,
			...(!types && { declarationMap: false }),
			rootDir: input,
			outDir: src,
			declarationDir: types ? declarations : null
		};

		const snapshot = await api.createSnapshot({
			openProjects: [filename],
			fileSystem: createFileSystemLayer([[filename, JSON.stringify(project)]], {
				removedPaths: removed_paths
			})
		});
		try {
			const program = snapshot.getConfiguredProject(filename)?.program;
			if (!program) throw new Error(`Failed to load ${filename}`);
			check(await program.getConfigFileParsingDiagnostics());
			check(await program.getProgramDiagnostics());
			check((await program.getSyntacticDiagnostics()).filter((d) => !is_generated(d)));
			const result = await program.emitToString();
			check(result.diagnostics);
			if (result.emitSkipped) throw new Error('TypeScript skipped emission');

			for (const [file, { text }] of result.outputFiles) {
				const name = posixify(path.relative(output, file));
				if (!name.startsWith('src/') && !name.startsWith('types/')) continue;
				if (current.has(name)) {
					// Keep authored JavaScript and assets verbatim instead of TS reprints.
					if (name.startsWith('src/')) continue;
					console.warn(`Generated ${name} overwrites the handwritten file of the same name.`);
				}
				current.set(name, text);
			}
			return rewrite;
		} finally {
			await snapshot.dispose();
		}
	}

	return { emit, close: () => api.close() };
}

/** @param {string} directory */
function find_config(directory) {
	while (true) {
		for (const name of ['tsconfig.json', 'jsconfig.json']) {
			const file = path.join(directory, name);
			if (fs.existsSync(file)) return file;
		}
		const parent = path.dirname(directory);
		if (parent === directory) throw new Error('Failed to locate tsconfig or jsconfig');
		directory = parent;
	}
}

// In dts mode svelte2tsx inserts TypeScript helpers into virtual JavaScript files.
// Ignore only diagnostics for those helpers, not errors mapped to authored code.
/** @param {import('typescript/async').Diagnostic} d */
function is_generated(d) {
	return (
		!d.source &&
		d.fileName?.endsWith('.svelte') &&
		[8004, 8006, 8008, 8009, 8010, 8017].includes(d.code) &&
		unmapped(d)
	);
}

/** @param {import('typescript/async').Diagnostic} d @returns {boolean} */
function unmapped(d) {
	return (
		d.code === 18074 || !!d.messageChain?.some(unmapped) || !!d.relatedInformation?.some(unmapped)
	);
}

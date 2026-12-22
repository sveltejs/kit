import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { createRequire } from 'node:module';
import { API, DiagnosticCategory, formatDiagnostics } from 'typescript/async';
import { createFileSystemLayer } from 'typescript/fs';
import { posixify } from './filesystem.js';

const require = createRequire(import.meta.url);

/** @param {string} cwd */
export function create_compiler(cwd) {
	// A hoisted content mapper can't see our nested TypeScript when the project uses TS 6.
	process.env.SVELTE_CONTENT_MAPPER_TYPESCRIPT ??= path.dirname(
		require.resolve('typescript/package.json')
	);
	const api = new API({ cwd, runExternalCode: true });

	/** @param {readonly import('typescript/async').Diagnostic[]} diagnostics */
	function check(diagnostics) {
		const errors = diagnostics.filter((d) => d.category === DiagnosticCategory.Error);
		if (errors.length) throw new Error(formatDiagnostics(errors, api));
	}

	/**
	 * @param {{input: string, output: string, sources: string[], types: boolean, tsconfig?: string, current: Map<string, string | number>}} options
	 */
	async function emit({ input, output, sources, types, tsconfig, current }) {
		const filename = tsconfig ? path.resolve(cwd, tsconfig) : find_config(input);
		const { config, error } = await api.readConfigFile(filename);
		if (error) check([error]);
		const project = /** @type {any} */ (config);

		const files = sources.map((file) => path.join(input, file));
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
			// Our import visitor rewrites extensions. TS would wrap dynamic imports in a
			// runtime helper, preventing bundlers from analysing them.
			allowImportingTsExtensions: null,
			rewriteRelativeImportExtensions: false,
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
			fileSystem: createFileSystemLayer([[filename, JSON.stringify(project)]])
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

			// Match TypeScript's filesystem case sensitivity without changing output filenames.
			const existing = new Set(
				Array.from(current.keys(), (name) => api.getCanonicalFileName(name))
			);
			for (const [file, { text }] of result.outputFiles) {
				const name = posixify(path.relative(output, file));
				if (!name.startsWith('src/') && !name.startsWith('types/')) continue;
				if (existing.has(api.getCanonicalFileName(name))) {
					// Keep authored JavaScript and assets verbatim instead of TS reprints.
					if (name.startsWith('src/')) continue;
					throw new Error(
						`Cannot generate ${name} because it would overwrite a handwritten file. Rename the handwritten file or use --no-types to disable declaration generation.`
					);
				}
				current.set(name, text);
			}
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

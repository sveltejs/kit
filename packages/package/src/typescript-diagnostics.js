import { posixify } from './filesystem.js';

const generated_js_diagnostics = new Set([8004, 8006, 8008, 8009, 8010, 8017]);

/**
 * In dts mode svelte2tsx can insert TS-only helpers into a virtual JS file.
 * Ignore those errors only in unmapped spans of Svelte's mapper, and check the
 * original scripts once so we don't also hide invalid TypeScript authored in JS.
 * @param {import('typescript/async').API} api
 * @param {typeof import('typescript/async')} ts
 * @param {import('typescript/async').Program} program
 * @param {string} mapper_directory
 * @returns {Promise<import('typescript/async').Diagnostic[]>}
 */
export async function get_syntactic_diagnostics(api, ts, program, mapper_directory) {
	const syntax = await program.getSyntacticDiagnostics();
	/** @type {import('typescript/async').Diagnostic[]} */
	const diagnostics = [];
	const checked = new Set();
	const mappers = ['@sveltejs/ts-content-mapper', posixify(mapper_directory)];
	for (const diagnostic of syntax) {
		const { fileName: filename } = diagnostic;
		if (
			diagnostic.source ||
			!filename ||
			!generated_js_diagnostics.has(diagnostic.code) ||
			!is_unmapped(diagnostic)
		) {
			diagnostics.push(diagnostic);
			continue;
		}
		if (checked.has(filename)) continue;

		const source = await program.getSourceFile(filename);
		const identity = posixify(source?.contentMapper ?? '');
		if (
			!source ||
			!mappers.some((name) => identity === name || identity.startsWith(name + '@')) ||
			(source.scriptKind !== ts.ScriptKind.JS && source.scriptKind !== ts.ScriptKind.JSX)
		) {
			diagnostics.push(diagnostic);
			continue;
		}

		checked.add(filename);
		diagnostics.push(...(await check_original_js(api, ts, source)));
	}
	return diagnostics;
}

/**
 * @param {import('typescript/async').Diagnostic} diagnostic
 * @returns {boolean}
 */
function is_unmapped(diagnostic) {
	return (
		diagnostic.code === 18074 ||
		!!diagnostic.messageChain?.some(is_unmapped) ||
		!!diagnostic.relatedInformation?.some(is_unmapped)
	);
}

/**
 * @param {import('typescript/async').API} api
 * @param {typeof import('typescript/async')} ts
 * @param {import('typescript/ast').SourceFile} source
 * @returns {Promise<import('typescript/async').Diagnostic[]>}
 */
async function check_original_js(api, ts, source) {
	const { internalHelpers } = await import('svelte2tsx/tsgo');
	const original = source.originalText;
	const scripts = internalHelpers.extractScriptTags(original);
	/** @type {import('typescript/async').Diagnostic[]} */
	const diagnostics = [];
	for (const script of [scripts.instance, scripts.module]) {
		if (!script || script.attributes.lang === 'ts' || script.attributes.lang === 'typescript')
			continue;
		const start = script.content.start;
		const result = await api.transpileModule(original.slice(start, script.content.end), {
			fileName: source.fileName + '.js',
			reportDiagnostics: true,
			compilerOptions: {
				allowJs: true,
				checkJs: false,
				target: ts.ScriptTarget.ESNext,
				module: ts.ModuleKind.ESNext
			}
		});
		for (const diagnostic of result.diagnostics ?? []) {
			const pos = start + diagnostic.pos;
			const end = start + diagnostic.end;
			diagnostics.push({
				...diagnostic,
				fileName: source.fileName,
				pos,
				end,
				startPosition: position(original, pos),
				endPosition: position(original, end),
				sourceLines: undefined
			});
		}
	}
	return diagnostics;
}

/**
 * @param {string} text
 * @param {number} offset
 * @returns {{ line: number, character: number }}
 */
function position(text, offset) {
	const lines = text.slice(0, offset).split('\n');
	return { line: lines.length - 1, character: lines[lines.length - 1].length };
}

/**
 * @param {import('typescript/async').API} api
 * @param {typeof import('typescript/async')} ts
 * @param {readonly import('typescript/async').Diagnostic[]} diagnostics
 * @returns {void}
 */
export function check_diagnostics(api, ts, diagnostics) {
	const errors = ts.sortAndDeduplicateDiagnostics(
		diagnostics.filter((diagnostic) => diagnostic.category === ts.DiagnosticCategory.Error)
	);
	if (errors.length) {
		throw new Error(`Failed to generate declarations:\n${ts.formatDiagnostics(errors, api)}`);
	}
}

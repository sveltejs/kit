/** @import { TsFacade } from './facade.js' */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { afterAll, afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import * as peers from '../../../utils/import.js';
import { FACADE_MEMBERS } from './facade.js';
import { load_typescript } from './index.js';

const ts6 = /** @type {TsFacade} */ (await load_typescript('typescript'));
const ts7 = /** @type {TsFacade} */ (await load_typescript('@typescript/native'));

const guards = FACADE_MEMBERS.filter((name) => name.startsWith('is'));

/**
 * Describes the AST of `content` through the facade, in a way that doesn't depend on the TypeScript version
 * @param {TsFacade} ts
 * @param {string} content
 */
function describe_ast(ts, content) {
	const ast = ts.createSourceFile(
		'filename.ts',
		content,
		ts.ScriptTarget.Latest,
		false,
		ts.ScriptKind.TS
	);

	/** @type {any[]} */
	const nodes = [];

	/** @param {import('typescript').Node} node */
	function visit(node) {
		nodes.push({
			range: [node.pos, node.end],
			is: guards.filter((guard) => /** @type {(node: any) => boolean} */ (ts[guard])(node)),
			modifiers: ts.canHaveModifiers(node)
				? ts.getModifiers(node)?.map((modifier) => ({
						text: content.slice(modifier.pos, modifier.end).trim(),
						export: modifier.kind === ts.SyntaxKind.ExportKeyword
					}))
				: 'none',
			// @ts-ignore
			jsdoc: node.jsDoc?.flatMap((/** @type {import('typescript').JSDoc} */ comment) =>
				(comment.tags ?? []).map((tag) => ({
					type_tag: ts.isJSDocTypeTag(tag),
					range: [tag.pos, tag.end],
					name: [tag.tagName.pos, tag.tagName.end],
					// @ts-ignore
					type: [tag.typeExpression?.pos, tag.typeExpression?.end]
				}))
			)
		});

		node.forEachChild(visit);
	}

	ast.forEachChild(visit);

	return nodes;
}

test('loads the implementation for the installed version', async () => {
	expect(ts6).toBe((await import('typescript')).default);
	expect(ts7).not.toBe(ts6);

	for (const name of FACADE_MEMBERS) {
		expect(ts7[name], name).toBeDefined();
	}

	expect(await load_typescript('this-package-does-not-exist')).toBeUndefined();
});

test('prefers the project’s TypeScript installation over Kit’s', async () => {
	const root = fs.mkdtempSync(path.join(os.tmpdir(), 'kit-typescript-'));
	const cwd = vi.spyOn(process, 'cwd').mockReturnValue(root);
	try {
		fs.mkdirSync(path.join(root, 'node_modules'));
		fs.symlinkSync(
			path.resolve(import.meta.dirname, '../../../../node_modules/@typescript/native'),
			path.join(root, 'node_modules/typescript'),
			'junction'
		);

		expect((await load_typescript())?.SyntaxKind).toBe(ts7.SyntaxKind);
	} finally {
		cwd.mockRestore();
		fs.rmSync(root, { recursive: true, force: true });
	}
});

describe('package discovery', () => {
	const load_tsrs = vi.fn(() => ({ default: { version: '7.1.0-beta.tsrs7' } }));

	beforeEach(() => {
		// Exercise the bare import fallback so the mocks also cover uninstalled subpaths.
		vi.spyOn(peers, 'resolve_peer').mockImplementation(() => {
			throw new Error('No project installation');
		});
		vi.doMock('tsrs', load_tsrs);
		vi.doMock('tsrs/sync', () => import('@typescript/native/sync'));
		vi.doMock('tsrs/ast', () => import('@typescript/native/ast'));
	});

	afterEach(() => {
		for (const name of [
			'typescript',
			'typescript/sync',
			'typescript/ast',
			'tsrs',
			'tsrs/sync',
			'tsrs/ast'
		]) {
			vi.doUnmock(name);
		}
		vi.restoreAllMocks();
	});

	function mock_typescript_7() {
		vi.doMock('typescript', () => ({ default: { version: '7.1.0-beta' } }));
		vi.doMock('typescript/sync', () => import('@typescript/native/sync'));
		vi.doMock('typescript/ast', () => import('@typescript/native/ast'));
	}

	function mock_missing_typescript() {
		vi.doMock('typescript', () => {
			throw new Error('TypeScript is not installed');
		});
	}

	test('prefers TypeScript 6 over tsrs', async () => {
		expect(await load_typescript()).toBe(ts6);
		expect(load_tsrs).not.toHaveBeenCalled();
	});

	test('prefers TypeScript 7 over tsrs', async () => {
		mock_typescript_7();

		expect((await load_typescript())?.SyntaxKind).toBe(ts7.SyntaxKind);
		expect(load_tsrs).not.toHaveBeenCalled();
	});

	test('falls back to tsrs when TypeScript is not installed', async () => {
		mock_missing_typescript();

		const facade = await load_typescript();
		expect(load_tsrs).toHaveBeenCalledOnce();
		expect(facade?.SyntaxKind).toBe(ts7.SyntaxKind);
		expect(
			describe_ast(/** @type {TsFacade} */ (facade), 'export const load = () => ({});')
		).toEqual(describe_ast(ts7, 'export const load = () => ({});'));
	});

	test('falls back to tsrs when TypeScript is unsupported', async () => {
		vi.doMock('typescript', () => ({ default: { version: '7.0.2' } }));
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

		expect((await load_typescript())?.SyntaxKind).toBe(ts7.SyntaxKind);
		expect(warn).toContainKitDiagnostic('typescript_unsupported', {
			contains: ['7.0.2', 'SvelteKit needs TypeScript 7.1 or later']
		});
	});

	test('falls back to tsrs when the TypeScript API cannot be loaded', async () => {
		mock_typescript_7();
		vi.doMock('typescript/sync', () => {
			throw new Error('TypeScript sync API is missing');
		});
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

		expect((await load_typescript())?.SyntaxKind).toBe(ts7.SyntaxKind);
		expect(warn).toContainKitDiagnostic('typescript_unsupported', {
			contains: ['7.1.0-beta']
		});
	});

	test('silently skips type generation when neither compiler is installed', async () => {
		mock_missing_typescript();
		vi.doMock('tsrs', () => {
			throw new Error('tsrs is not installed');
		});
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

		expect(await load_typescript()).toBeUndefined();
		expect(warn).not.toHaveBeenCalled();
	});

	test('warns when the tsrs API cannot be loaded', async () => {
		mock_missing_typescript();
		vi.doMock('tsrs/sync', () => {
			throw new Error('tsrs sync API is missing');
		});
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

		expect(await load_typescript()).toBeUndefined();
		expect(warn).toContainKitDiagnostic('typescript_unsupported', {
			contains: ['7.1.0-beta.tsrs7']
		});
	});

	test('does not fall back when a package is explicitly selected', async () => {
		expect(await load_typescript('this-package-does-not-exist')).toBeUndefined();
		expect(load_tsrs).not.toHaveBeenCalled();
	});
});

describe('createSourceFile', () => {
	const sources = {
		'JavaScript module': `
			/** @type {import('./$types').PageLoad} */
			export async function load({ params }) {
				return {};
			}

			/** @type {import('./$types').Actions} */
			export const actions = {
				a: async (event) => {},
				/** @type {import('./$types').Action} */
				b: function (x) {},
				c: y => y
			};
		`,
		'TypeScript module': `
			import type { Actions, PageServerLoad } from './$types';
			export const load: PageServerLoad = async ({ params }) => ({ a: 1 });
			export const actions: Actions = { a: (param: RequestEvent) => {} };
			export const { foo, bar: [baz, , qux] } = create();
			export { x as load2, y, 'z' as z };
			export default class {}
		`,
		'satisfies operator': `
			export function load() {} satisfies PageServerLoad;
			export const actions = {} satisfies Actions;
		`,
		'syntax errors': `export const load = (;`
	};

	for (const [name, content] of Object.entries(sources)) {
		test(`TypeScript 7 parses a ${name} like TypeScript 6`, () => {
			expect(describe_ast(ts7, content)).toEqual(describe_ast(ts6, content));
		});
	}
});

describe('tsconfig', () => {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kit-typescript-facade-'));

	afterAll(() => {
		fs.rmSync(dir, { recursive: true, force: true });
	});

	/**
	 * @param {string} name
	 * @param {string} content
	 */
	function write(name, content) {
		const file = path.join(dir, name);
		fs.mkdirSync(path.dirname(file), { recursive: true });
		fs.writeFileSync(file, content);
		return file.replaceAll('\\', '/');
	}

	write('src/index.ts', '');
	write('src/lib/utils.js', '');
	write('src/service-worker.ts', '');
	write('src/app.d.ts', '');

	write(
		'tsconfig.base.json',
		`{
			// comments and trailing commas
			"compilerOptions": {
				"paths": { "$lib": ["./src/lib"], "$lib/*": ["./src/lib/*"] },
				"types": ["$app/types"],
				"rootDirs": [".", "./.svelte-kit/types"],
				"lib": ["ESNext", "DOM"],
				"verbatimModuleSyntax": true,
				"isolatedModules": true,
				"allowJs": true,
				"strict": true,
				"module": "esnext",
				"moduleResolution": "bundler",
				"target": "esnext",
			},
		}`
	);

	const tsconfig = write(
		'tsconfig.json',
		`{
			/* a block comment */
			"extends": "./tsconfig.base.json",
			"compilerOptions": { "isolatedModules": false, "noEmit": true, "maxNodeModuleJsDepth": -1, "baseUrl": null },
			"include": ["src"],
			"exclude": ["src/service-worker.ts"],
		}`
	);

	test('readConfigFile', () => {
		const result = ts7.readConfigFile(tsconfig, ts7.sys.readFile);
		expect(result).toEqual(ts6.readConfigFile(tsconfig, ts6.sys.readFile));
		expect(result.config.extends).toBe('./tsconfig.base.json');
	});

	test('readConfigFile with a syntax error', () => {
		const file = write('invalid/tsconfig.json', '{\n\t"extends": "$app/tsconfig",\n\t@\n}');

		const { error } = ts7.readConfigFile(file, ts7.sys.readFile);
		const expected = /** @type {import('typescript').Diagnostic} */ (
			ts6.readConfigFile(file, ts6.sys.readFile).error
		);

		expect(error?.start).toBe(expected.start);
		expect(error?.messageText).toBe(expected.messageText);
		expect(error?.file?.text).toBe(expected.file?.text);
	});

	test('readConfigFile with a missing file', () => {
		const file = path.join(dir, 'missing/tsconfig.json').replaceAll('\\', '/');

		const result = ts7.readConfigFile(file, ts7.sys.readFile);
		const expected = ts6.readConfigFile(file, ts6.sys.readFile);

		expect(result.config).toEqual(expected.config);
		expect(result.error?.messageText).toBe(expected.error?.messageText);
		expect(result.error?.start).toBe(undefined);
	});

	test('parseJsonConfigFileContent', () => {
		const json = ts6.readConfigFile(tsconfig, ts6.sys.readFile).config;

		const result = ts7.parseJsonConfigFileContent(json, ts7.sys, dir);
		const expected = ts6.parseJsonConfigFileContent(json, ts6.sys, dir);

		expect(result.options).toEqual(expected.options);
		expect(result.fileNames.toSorted()).toEqual(expected.fileNames.toSorted());

		// what `write_tsconfig` relies on
		expect(result.options.isolatedModules).toBe(false);
		expect(result.options.types).toEqual(['$app/types']);
		expect(result.options.pathsBasePath).toBe(dir.replaceAll('\\', '/'));
		expect(result.fileNames).not.toContain(`${dir.replaceAll('\\', '/')}/src/service-worker.ts`);
	});
});

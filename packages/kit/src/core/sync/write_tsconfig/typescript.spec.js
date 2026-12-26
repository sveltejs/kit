/** @import { TsFacade } from './typescript.js' */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { afterAll, afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { load_typescript } from './typescript.js';

const node_modules = path.resolve(import.meta.dirname, '../../../../node_modules');

// uses the TypeScript installation next to Kit
const app_without_typescript = fs.mkdtempSync(path.join(os.tmpdir(), 'kit-typescript-'));

const app_with_typescript_7 = fs.mkdtempSync(path.join(os.tmpdir(), 'kit-typescript-'));
fs.mkdirSync(path.join(app_with_typescript_7, 'node_modules'));
fs.symlinkSync(
	path.join(node_modules, '@typescript/native'),
	path.join(app_with_typescript_7, 'node_modules/typescript'),
	'junction'
);

const ts6 = /** @type {TsFacade} */ (await load_typescript(app_without_typescript));
const ts7 = /** @type {TsFacade} */ (await load_typescript(app_with_typescript_7));

afterAll(() => {
	ts7.close?.();
	fs.rmSync(app_without_typescript, { recursive: true, force: true });
	fs.rmSync(app_with_typescript_7, { recursive: true, force: true });
});

// the facade is a new object every time, and unlike the `ts` namespace it only has these members
const is_ts7 = {
	parseJsonConfigFileContent: expect.any(Function),
	readConfigFile: expect.any(Function),
	sys: expect.any(Object),
	close: expect.any(Function)
};

test('prefers the TypeScript installation of the app over Kit’s', async () => {
	expect(ts6).toBe((await import('typescript')).default);
	expect(ts7).toEqual(is_ts7);
});

describe('package discovery', () => {
	const load_tsrs = vi.fn(() => ({ default: { version: '7.1.0-beta.tsrs7' } }));

	beforeEach(() => {
		vi.doMock('tsrs', load_tsrs);
		vi.doMock('tsrs/sync', () => import('@typescript/native/sync'));
	});

	afterEach(() => {
		for (const name of ['typescript', 'typescript/sync', 'tsrs', 'tsrs/sync']) {
			vi.doUnmock(name);
		}
		vi.restoreAllMocks();
	});

	function mock_typescript_7() {
		vi.doMock('typescript', () => ({ default: { version: '7.1.0-beta' } }));
		vi.doMock('typescript/sync', () => import('@typescript/native/sync'));
	}

	function mock_missing_typescript() {
		vi.doMock('typescript', () => {
			throw new Error('TypeScript is not installed');
		});
	}

	test('prefers TypeScript 6 over tsrs', async () => {
		expect(await load_typescript(app_without_typescript)).toBe(ts6);
		expect(load_tsrs).not.toHaveBeenCalled();
	});

	test('prefers TypeScript 7 over tsrs', async () => {
		mock_typescript_7();

		expect(await load_typescript(app_without_typescript)).toEqual(is_ts7);
		expect(load_tsrs).not.toHaveBeenCalled();
	});

	test('falls back to tsrs when TypeScript is not installed', async () => {
		mock_missing_typescript();

		expect(await load_typescript(app_without_typescript)).toEqual(is_ts7);
		expect(load_tsrs).toHaveBeenCalledOnce();
	});

	test('falls back to tsrs when TypeScript is unsupported', async () => {
		vi.doMock('typescript', () => ({ default: { version: '7.0.2' } }));
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

		expect(await load_typescript(app_without_typescript)).toEqual(is_ts7);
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

		expect(await load_typescript(app_without_typescript)).toEqual(is_ts7);
		expect(warn).toContainKitDiagnostic('typescript_unsupported', {
			contains: ['7.1.0-beta']
		});
	});

	test('silently continues when neither compiler is installed', async () => {
		mock_missing_typescript();
		vi.doMock('tsrs', () => {
			throw new Error('tsrs is not installed');
		});
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

		expect(await load_typescript(app_without_typescript)).toBeUndefined();
		expect(warn).not.toHaveBeenCalled();
	});

	test('does not start the TypeScript 7 API in Bun', async () => {
		const load_api = vi.fn(() => import('@typescript/native/sync'));
		mock_typescript_7();
		vi.doMock('typescript/sync', load_api);
		vi.doMock('tsrs', () => {
			throw new Error('tsrs is not installed');
		});
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

		process.versions.bun = '1.5.0';
		try {
			expect(await load_typescript(app_without_typescript)).toBeUndefined();
		} finally {
			delete process.versions.bun;
		}

		expect(load_api).not.toHaveBeenCalled();
		expect(warn).toContainKitDiagnostic('typescript_unsupported', {
			contains: ['7.1.0-beta', 'Bun']
		});
	});

	test('warns when the tsrs API cannot be loaded', async () => {
		mock_missing_typescript();
		vi.doMock('tsrs/sync', () => {
			throw new Error('tsrs sync API is missing');
		});
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

		expect(await load_typescript(app_without_typescript)).toBeUndefined();
		expect(warn).toContainKitDiagnostic('typescript_unsupported', {
			contains: ['7.1.0-beta.tsrs7']
		});
	});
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

		// what `validate_tsconfig` relies on
		expect(result.options.isolatedModules).toBe(false);
		expect(result.options.types).toEqual(['$app/types']);
		expect(result.options.pathsBasePath).toBe(dir.replaceAll('\\', '/'));
		expect(result.fileNames).not.toContain(`${dir.replaceAll('\\', '/')}/src/service-worker.ts`);
	});
});

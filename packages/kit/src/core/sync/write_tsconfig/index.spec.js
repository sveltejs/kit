import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { process_config, validate_config } from '../../config/index.js';
import { validate_tsconfig, write_tsconfig } from './index.js';

/** @type {string} */
let root;

beforeEach(() => {
	root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'svelte-kit-tsconfig-')));
	vi.spyOn(process, 'cwd').mockReturnValue(root);
});

afterEach(() => {
	vi.restoreAllMocks();
	vi.unstubAllEnvs();
	fs.rmSync(root, { recursive: true, force: true });
});

/**
 * @param {string} file
 * @param {string} content
 */
function write(file, content) {
	fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
	fs.writeFileSync(path.join(root, file), content);
}

/**
 * Writes the generated configs, and returns the `compilerOptions` that the root config inherits
 * @param {import('@sveltejs/kit/vite').Config} [options]
 */
function generate(options = {}) {
	write_tsconfig(process_config(validate_config(options), root), root);

	const file = path.join(root, 'node_modules/$app/tsconfig.json');
	return JSON.parse(fs.readFileSync(file, 'utf8')).compilerOptions;
}

/** @param {string} name The package that is installed as `typescript` */
function install_typescript(name) {
	fs.mkdirSync(path.join(root, 'node_modules'));
	fs.symlinkSync(
		path.resolve(import.meta.dirname, '../../../../node_modules', name),
		path.join(root, 'node_modules/typescript'),
		'junction'
	);
}

/** @param {Record<string, string>} [alias] */
function validate(alias = {}) {
	const config = process_config(validate_config({}), root);
	config.alias = alias; // the option itself is deprecated, and would add a warning

	write_tsconfig(config, root);
	return validate_tsconfig(config, root);
}

test.each([
	[undefined, '.svelte-kit'],
	['build-output', 'build-output']
])('generates rootDirs relative to the project root (outDir: %s)', (outDir, expected) => {
	expect(generate({ outDir }).rootDirs).toEqual(['../..', `../../${expected}/types`]);
});

test('does not reuse a config that was modified by `typescript.config`', () => {
	const config = (/** @type {any} */ tsconfig) => {
		tsconfig.compilerOptions.types.push('vite/client');
	};

	expect(generate({ typescript: { config } }).types).toEqual(['$app/types', 'vite/client']);
	expect(generate({ typescript: { config } }).types).toEqual(['$app/types', 'vite/client']);
	expect(generate().types).toEqual(['$app/types']);
});

describe.each([
	['TypeScript 6', 'typescript'],
	['TypeScript 7', '@typescript/native']
])('validates the tsconfig with %s', (_, name) => {
	/** @type {import('vitest').MockInstance} */
	let warn;

	beforeEach(() => {
		warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
		install_typescript(name);
	});

	test('warns if it does not extend the generated config', async () => {
		write('tsconfig.json', JSON.stringify({ extends: './.svelte-kit/tsconfig.json' }));
		await validate();

		const example = {
			extends: '$app/tsconfig',
			include: ['src', 'test', '*'],
			exclude: ['src/service-worker']
		};

		expect(warn).toHaveBeenCalledOnce();
		expect(warn).toContainKitDiagnostic('tsconfig_extends_missing', {
			contains: ['tsconfig.json', JSON.stringify(example, null, '  ')]
		});
	});

	test('reports all issues in a single warning', async () => {
		write('src/service-worker/index.ts', '');
		write('base.json', '{ "compilerOptions": { "isolatedModules": false } }');
		write(
			'tsconfig.json',
			`{
				// comments and trailing commas are allowed
				"extends": ["$app/tsconfig", "./base.json"],
				"compilerOptions": { "types": ["node"], "paths": { "$utils": ["./elsewhere"] } },
			}`
		);
		await validate({ $utils: 'src/utils' });

		expect(warn).toHaveBeenCalledOnce();
		expect(warn).toContainKitDiagnostic('tsconfig_invalid', {
			contains: ['"types"', '"paths"', '"src/service-worker"', '"isolatedModules"']
		});
	});

	test('does not warn about a valid config', async () => {
		write('src/service-worker/index.ts', '');
		write('src/service-worker/tsconfig.json', '{ "extends": "$app/tsconfig/service-worker" }');
		write('tsconfig.json', '{ "extends": "$app/tsconfig", "exclude": ["src/service-worker"] }');
		await validate();

		expect(warn).not.toHaveBeenCalled();
	});

	test('reports parse errors with their location and no stack trace', async () => {
		write('tsconfig.json', '{\n\t"extends": "$app/tsconfig",\n\t@\n}');
		const error = await validate().catch((error) => error);

		expect(error).toBeKitError('tsconfig_parse_failed', {
			contains: ['Property assignment expected']
		});
		expect(error.stack).toBe(`${error.message}\n    at tsconfig.json:3:2`);
	});
});

test('stops the process of TypeScript 7, even if a config is broken', async () => {
	const close = vi.fn();
	vi.doMock('typescript', () => ({ default: { version: '7.1.0' } }));
	vi.doMock('typescript/sync', () => ({
		API: class {
			readConfigFile = () => ({ error: { pos: -1, text: 'oops' } });
			close = close;
		}
	}));

	try {
		write('tsconfig.json', '{ @ }');
		await expect(validate()).rejects.toThrowKitError('tsconfig_parse_failed');
	} finally {
		vi.doUnmock('typescript');
		vi.doUnmock('typescript/sync');
	}

	expect(close).toHaveBeenCalledOnce();
});

describe('only skips configs that have not changed', () => {
	const valid = '{ "extends": "$app/tsconfig" }';

	test('reports a broken config until it is fixed', async () => {
		write('tsconfig.json', '{ @ }');
		write('src/service-worker/tsconfig.json', '{ @ }');
		await expect(validate()).rejects.toThrowKitError('tsconfig_parse_failed');
		await expect(validate()).rejects.toThrowKitError('tsconfig_parse_failed');

		// the other config was never read
		write('tsconfig.json', valid);
		await expect(validate()).rejects.toThrowKitError('tsconfig_parse_failed');
	});

	test('validates a config that is replaced with an older file', async () => {
		write('tsconfig.json', valid);
		await validate();

		write('tsconfig.json', '{ @ }');
		fs.utimesSync(path.join(root, 'tsconfig.json'), new Date(0), new Date(0));
		await expect(validate()).rejects.toThrowKitError('tsconfig_parse_failed');
	});

	test('does not validate again in postbuild workers', async () => {
		vi.stubEnv('SVELTEKIT_FORK', 'true');
		write('tsconfig.json', '{ @ }');
		await validate();
	});

	test('does not repeat warnings about a config', async () => {
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
		write('tsconfig.json', '{}');
		await validate();
		await validate();
		expect(warn).toHaveBeenCalledOnce();
	});

	test('does not repeat that TypeScript is unsupported', async () => {
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
		write('node_modules/typescript/package.json', '{ "main": "index.cjs" }');
		write('node_modules/typescript/index.cjs', 'exports.version = "7.0.2";');
		write('tsconfig.json', valid);
		await validate();
		await validate();
		expect(warn).toHaveBeenCalledOnce();
	});
});

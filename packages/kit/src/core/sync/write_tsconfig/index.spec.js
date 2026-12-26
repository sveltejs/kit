import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { process_config, validate_config } from '../../config/index.js';
import { validate_tsconfig, write_tsconfig } from './index.js';

/** @type {string[]} */
const dirs = [];

afterEach(() => {
	vi.restoreAllMocks();

	for (const dir of dirs) {
		fs.rmSync(dir, { recursive: true, force: true });
	}

	dirs.length = 0;
});

/**
 * Creates an app with a `tsconfig.json` and a version of TypeScript, and validates the config
 * @param {string} name The package that is installed as `typescript`
 * @param {string} tsconfig
 */
async function validate(name, tsconfig) {
	const root = fs.mkdtempSync(path.join(os.tmpdir(), 'svelte-kit-tsconfig-'));
	dirs.push(root);
	vi.spyOn(process, 'cwd').mockReturnValue(root);

	fs.mkdirSync(path.join(root, 'node_modules'));
	fs.symlinkSync(
		path.resolve(import.meta.dirname, '../../../../node_modules', name),
		path.join(root, 'node_modules/typescript'),
		'junction'
	);
	fs.writeFileSync(path.join(root, 'tsconfig.json'), tsconfig);

	const config = process_config(validate_config({}), root);
	write_tsconfig(config, root);
	await validate_tsconfig(config, root);
}

test('generates rootDirs relative to the project root', () => {
	const root = fs.mkdtempSync(path.join(os.tmpdir(), 'svelte-kit-tsconfig-'));
	dirs.push(root);

	const config = process_config(validate_config({}), root);
	write_tsconfig(config, root);

	const generated = JSON.parse(
		fs.readFileSync(path.join(root, 'node_modules/$app/tsconfig.json'), 'utf8')
	);

	expect(generated.compilerOptions.rootDirs).toEqual(['../..', '../../.svelte-kit/types']);
});

test('generates rootDirs for a custom outDir', () => {
	const root = fs.mkdtempSync(path.join(os.tmpdir(), 'svelte-kit-tsconfig-'));
	dirs.push(root);

	const config = process_config(validate_config({ outDir: 'build-output' }), root);
	write_tsconfig(config, root);

	const generated = JSON.parse(
		fs.readFileSync(path.join(root, 'node_modules/$app/tsconfig.json'), 'utf8')
	);

	expect(generated.compilerOptions.rootDirs).toEqual(['../..', '../../build-output/types']);
});

test('does not reuse a config that was modified by `typescript.config`', () => {
	const root = fs.mkdtempSync(path.join(os.tmpdir(), 'svelte-kit-tsconfig-'));
	dirs.push(root);

	/** @param {import('@sveltejs/kit/vite').Config} options */
	const get_types = (options) => {
		write_tsconfig(process_config(validate_config(options), root), root);
		const file = path.join(root, 'node_modules/$app/tsconfig.json');
		return JSON.parse(fs.readFileSync(file, 'utf8')).compilerOptions.types;
	};

	const config = (/** @type {any} */ tsconfig) => {
		tsconfig.compilerOptions.types.push('vite/client');
	};

	expect(get_types({ typescript: { config } })).toEqual(['$app/types', 'vite/client']);
	expect(get_types({ typescript: { config } })).toEqual(['$app/types', 'vite/client']);
	expect(get_types({})).toEqual(['$app/types']);
});

test('only skips a tsconfig that was validated before', async () => {
	const root = fs.mkdtempSync(path.join(os.tmpdir(), 'svelte-kit-tsconfig-'));
	dirs.push(root);

	const config = process_config(validate_config({}), root);
	const file = path.join(root, 'tsconfig.json');
	const service_worker_file = path.join(config.files.serviceWorker, 'tsconfig.json');
	const validate = () => validate_tsconfig(config, root).catch((error) => error);

	fs.mkdirSync(config.files.serviceWorker, { recursive: true });
	fs.writeFileSync(file, '{ @ }');
	fs.writeFileSync(service_worker_file, '{ @ }');
	write_tsconfig(config, root);

	expect(await validate()).toBeKitError('tsconfig_parse_failed');
	expect(await validate()).toBeKitError('tsconfig_parse_failed');

	fs.writeFileSync(file, '{}');
	const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

	// the root config is valid now, but the other one was never read
	expect(await validate()).toBeKitError('tsconfig_parse_failed');
	expect(await validate()).toBeKitError('tsconfig_parse_failed');
	expect(warn).toHaveBeenCalledOnce();
	expect(warn).toContainKitDiagnostic('tsconfig_extends_missing');
});

test('validates a tsconfig that is replaced with an older file', async () => {
	await validate('typescript', JSON.stringify({ extends: '$app/tsconfig' }));

	const root = dirs[0];
	const file = path.join(root, 'tsconfig.json');
	fs.writeFileSync(file, '{ @ }');
	fs.utimesSync(file, new Date(0), new Date(0));

	await expect(
		validate_tsconfig(process_config(validate_config({}), root), root)
	).rejects.toThrowKitError('tsconfig_parse_failed');
});

test('does not repeat that TypeScript is unsupported', async () => {
	const root = fs.mkdtempSync(path.join(os.tmpdir(), 'svelte-kit-tsconfig-'));
	dirs.push(root);

	const typescript = path.join(root, 'node_modules/typescript');
	fs.mkdirSync(typescript, { recursive: true });
	fs.writeFileSync(path.join(typescript, 'package.json'), '{ "main": "index.cjs" }');
	fs.writeFileSync(path.join(typescript, 'index.cjs'), 'exports.version = "7.0.2";');
	fs.writeFileSync(path.join(root, 'tsconfig.json'), '{ "extends": "$app/tsconfig" }');

	const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
	const config = process_config(validate_config({}), root);
	await validate_tsconfig(config, root);
	await validate_tsconfig(config, root);
	expect(warn).toHaveBeenCalledOnce();
});

describe.each([
	['TypeScript 6', 'typescript'],
	['TypeScript 7', '@typescript/native']
])('validates the tsconfig with %s', (_, name) => {
	test('warns with a safe root tsconfig', async () => {
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
		await validate(name, JSON.stringify({ extends: './.svelte-kit/tsconfig.json' }));

		const example = JSON.stringify(
			{
				extends: '$app/tsconfig',
				include: ['src', 'test', '*'],
				exclude: ['src/service-worker']
			},
			null,
			'  '
		);

		expect(warn).toHaveBeenCalledOnce();
		expect(warn).toContainKitDiagnostic('tsconfig_extends_missing', {
			contains: ['tsconfig.json', example]
		});
	});

	test('reports all tsconfig issues in a single warning', async () => {
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
		await validate(
			name,
			JSON.stringify({
				extends: '$app/tsconfig',
				compilerOptions: { types: ['node'], isolatedModules: false }
			})
		);

		// the issues themselves are covered by validate.spec.js
		expect(warn).toHaveBeenCalledOnce();
		expect(warn).toContainKitDiagnostic('tsconfig_invalid', {
			contains: ['tsconfig.json', '"types"', '"isolatedModules"']
		});
	});

	test('does not warn about a valid tsconfig', async () => {
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
		await validate(name, JSON.stringify({ extends: '$app/tsconfig' }));

		expect(warn).not.toHaveBeenCalled();
	});

	test('reports tsconfig parse errors with their location and no stack trace', async () => {
		const error = await validate(name, '{\n\t"extends": "$app/tsconfig",\n\t@\n}').catch((e) => e);

		expect(error).toBeKitError('tsconfig_parse_failed');
		expect(error.stack).toBe(`${error.message}\n    at tsconfig.json:3:2`);
	});
});

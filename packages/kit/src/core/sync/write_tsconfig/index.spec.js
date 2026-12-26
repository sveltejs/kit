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

import os from 'node:os';
import process from 'node:process';
import { afterEach, expect, test, vi } from 'vitest';
import { load_typescript } from './typescript.js';

// how actual versions of TypeScript are used is covered by index.spec.js

afterEach(() => {
	for (const name of ['typescript', 'typescript/sync', 'tsrs', 'tsrs/sync']) vi.doUnmock(name);
	vi.restoreAllMocks();
	delete process.versions.bun;
});

/**
 * Pretends that a package is installed next to Kit
 * @param {string} name
 * @param {string | undefined} version `undefined` if it is not installed
 * @param {boolean} [has_api]
 */
function mock_package(name, version, has_api = true) {
	const readConfigFile = vi.fn(() => ({ config: name }));
	const close = vi.fn();

	vi.doMock(name, () => {
		if (!version) throw new Error('not installed');
		return { default: { version, readConfigFile } };
	});

	vi.doMock(`${name}/sync`, () => {
		if (!has_api) throw new Error('no API');
		return {
			API: class {
				readConfigFile = readConfigFile;
				close = close;
			}
		};
	});

	return { close };
}

test.each([
	{ typescript: '6.0.0', tsrs: '7.1.0', loads: 'typescript' },
	{ typescript: '7.1.0', tsrs: '7.1.0', loads: 'typescript' },
	{ typescript: undefined, tsrs: '7.1.0', loads: 'tsrs' },
	{ typescript: undefined, tsrs: undefined, loads: undefined },
	{ typescript: '7.0.2', tsrs: '7.1.0', loads: 'tsrs', warns: ['7.0.2', '7.1 or later'] },
	{
		typescript: '7.1.0',
		tsrs: '7.1.0',
		without_api: 'typescript',
		loads: 'tsrs',
		warns: ['7.1.0']
	},
	{
		typescript: undefined,
		tsrs: '7.1.0',
		without_api: 'tsrs',
		loads: undefined,
		warns: ['(tsrs)']
	},
	{ typescript: '7.1.0', tsrs: undefined, bun: '1.5.0', loads: undefined, warns: ['7.1.0', 'Bun'] },
	{ typescript: '6.0.0', tsrs: undefined, bun: '1.5.0', loads: 'typescript' }
])('loads $loads: %o', async ({ typescript, tsrs, without_api, bun, loads, warns }) => {
	mock_package('typescript', typescript, without_api !== 'typescript');
	mock_package('tsrs', tsrs, without_api !== 'tsrs');
	if (bun) process.versions.bun = bun;
	const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

	const ts = await load_typescript(os.tmpdir());

	expect(ts?.readConfigFile('tsconfig.json', () => '').config).toBe(loads);
	expect(warn).toHaveBeenCalledTimes(warns ? 1 : 0);
	if (warns) expect(warn).toContainKitDiagnostic('typescript_unsupported', { contains: warns });
});

test('closes the process of TypeScript 7', async () => {
	const { close } = mock_package('typescript', '7.1.0');
	const ts = await load_typescript(os.tmpdir());

	ts?.close?.();
	expect(close).not.toHaveBeenCalled(); // it was never started

	ts?.readConfigFile('tsconfig.json', () => '');
	ts?.close?.();
	expect(close).toHaveBeenCalledOnce();
});

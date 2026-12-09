import { afterEach, expect, test } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { validate_config } from '../config/index.js';
import { load_config, serialise_config } from './config.js';

/** @type {string[]} */
const directories = [];

afterEach(() => {
	for (const directory of directories.splice(0)) rmSync(directory, { recursive: true });
});

test('only sends cloneable prerender options, not compiler or adapter functions', () => {
	const config = validate_config({
		compilerOptions: { runes: () => true },
		adapter: { name: 'test', adapt() {} }
	});
	const serialised = serialise_config(config);
	expect(structuredClone(serialised)).toEqual(serialised);
	expect(serialised).not.toHaveProperty('compilerOptions');
	expect(serialised).not.toHaveProperty('adapter');
	expect(serialised?.prerender).toEqual(config.prerender);
});

test('callbacks and emulators must be loaded in the worker', () => {
	expect(serialise_config(validate_config({ prerender: { handleHttpError() {} } }))).toBeNull();
	expect(
		serialise_config(
			validate_config({ adapter: { name: 'test', adapt() {}, emulate: () => ({}) } })
		)
	).toBeNull();
});

test('loads hook-initialized callbacks and emulators with their closures, root and mode', async () => {
	const directory = mkdtempSync(join(tmpdir(), 'kit-postbuild-config-'));
	directories.push(directory);
	const file = join(directory, 'custom.config.js');
	writeFileSync(
		file,
		`export default ({ mode }) => {
			const prefix = 'from config: ';
			let resolved;
			const options = {
				prerender: { handleHttpError: ({ path }) => prefix + resolved.mode + path },
				adapter: { emulate: () => ({ platform: () => ({ root: resolved.root, mode }) }) }
			};
			return {
				plugins: [Promise.resolve([[
					{
						name: 'initialize-callbacks',
						configResolved(config) { resolved = config; }
					},
					{ name: 'vite-plugin-sveltekit-setup', api: { options } }
				]])]
			};
		};`
	);

	const config = await load_config(file, directory, 'custom-mode');
	const handler = /** @type {Function} */ (config.prerender.handleHttpError);
	expect(handler({ path: '/hello' })).toBe('from config: custom-mode/hello');
	const emulator = await config.adapter?.emulate?.();
	expect(emulator?.platform?.({ config: {}, prerender: true })).toEqual({
		root: directory,
		mode: 'custom-mode'
	});
});

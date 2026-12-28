import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { sveltekit } from './index.js';
import { posixify } from '../../utils/os.js';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'kit-vite-root-')));
const app = path.join(tmp, 'app');
const link = path.join(tmp, 'link');

beforeAll(() => {
	fs.mkdirSync(app);
	fs.symlinkSync(app, link, 'junction');
});

afterAll(() => {
	fs.rmSync(tmp, { recursive: true, force: true });
});

test.each([
	{ preserveSymlinks: false, expected: app },
	{ preserveSymlinks: true, expected: link }
])(
	'sets the root that Vite uses when `preserveSymlinks` is $preserveSymlinks',
	async ({ preserveSymlinks, expected }) => {
		const plugins = await sveltekit();
		const plugin = /** @type {any} */ (
			plugins.find((plugin) => plugin.name === 'vite-plugin-sveltekit-resolve-root')
		);

		expect(plugin.config.handler({ root: link, resolve: { preserveSymlinks } })).toEqual({
			root: posixify(expected)
		});
	}
);

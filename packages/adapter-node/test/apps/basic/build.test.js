import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, expect, test, vi } from 'vitest';
import { deploy, leaked_imports } from '../../../../../test-utils/deploy.vitest.js';

const env = {
	MY_CUSTOM_PORT: '5173',
	INSTRUMENTATION_ENV: 'available'
};

const app = deploy(import.meta.dirname, env);

afterEach(() => vi.unstubAllEnvs());

test('exports the handler', async () => {
	vi.stubEnv('MY_CUSTOM_PORT', '5173');
	vi.stubEnv('INSTRUMENTATION_ENV', 'available');
	const { handler } = await import(path.join(app, 'build/handler.js'));
	expect(handler).toBeDefined();
});

test('dependencies are not bundled', () => {
	const dir = path.join(app, 'build');
	const marker = 'server-side-dep implementation';
	for (const file of fs.readdirSync(dir, { encoding: 'utf8', recursive: true })) {
		if (file.endsWith('.js')) {
			expect(fs.readFileSync(path.join(dir, file), 'utf8')).not.toContain(marker);
		}
	}
});

test('everything else is bundled', () => {
	expect(leaked_imports(app, 'build')).toEqual([]);
});

test('ships plugin-emitted server-only assets in build/server and not build/client', () => {
	expect(fs.existsSync(path.join(app, 'build/server/_app/immutable/server-only/data.txt'))).toBe(
		true
	);
	expect(fs.existsSync(path.join(app, 'build/client/_app/immutable/server-only/data.txt'))).toBe(
		false
	);
});

test('only ships the imported assets that the server opens in build/server', () => {
	/** @param {string} dir */
	const assets = (dir) =>
		fs
			.readdirSync(path.join(app, 'build', dir, '_app/immutable/assets'))
			.map((file) => file.split('.')[0]);

	expect(assets('client')).toEqual(expect.arrayContaining(['image', 'late', 'multiply', 'photo']));
	expect(assets('server').sort()).toEqual(['add', 'database', 'late', 'linked', 'private']);
	expect(assets('client')).not.toContain('private');
});

test('only ships workers and the assets they import in build/client', () => {
	/** @param {string} dir */
	const workers = (dir) =>
		fs
			.readdirSync(path.join(app, 'build', dir), { encoding: 'utf8', recursive: true })
			.map((file) => path.basename(file))
			.filter((file) => /^(worker|model)-.+\.(js|bin)$/.test(file))
			.map((file) => file.split('-')[0]);

	expect(workers('client').sort()).toEqual(['model', 'worker']);
	expect(workers('server')).toEqual([]);
});

test('builds from another directory', { timeout: 60_000 }, () => {
	const cwd = path.dirname(app);
	const out = path.join(app, 'build');
	fs.rmSync(out, { recursive: true });

	execFileSync(process.execPath, [path.join(app, 'node_modules/vite/bin/vite.js'), 'build', app], {
		cwd,
		env: { ...process.env, ...env },
		stdio: 'inherit'
	});

	expect(fs.existsSync(path.join(out, 'index.js'))).toBe(true);
});

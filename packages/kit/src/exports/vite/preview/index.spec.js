import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, expect, test } from 'vitest';
import { create_file_map } from './index.js';

const out_dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kit-preview-'));

afterAll(() => {
	fs.rmSync(out_dir, { recursive: true, force: true });
});

/**
 * @param {string} dir
 * @param {string} base
 */
function config(dir, base) {
	return /** @type {import('types').ValidatedConfig} */ (
		/** @type {unknown} */ ({ outDir: dir, appDir: '_app', paths: { base } })
	);
}

/**
 * @param {string} name
 * @param {string[]} output
 */
function map(name, output) {
	const dir = path.join(out_dir, name);

	for (const file of output) {
		const dest = path.join(dir, 'output', file);
		fs.mkdirSync(path.dirname(dest), { recursive: true });
		fs.writeFileSync(dest, '');
	}

	return Object.fromEntries(
		[...create_file_map(config(dir, '/base'), '/assets')].map(([pathname, entry]) => [
			pathname,
			entry === 'redirect'
				? entry
				: path.relative(path.join(dir, 'output'), entry.file).replaceAll('\\', '/')
		])
	);
}

test('maps client files, and the pages that HTML files stand for', () => {
	const files = map('client', [
		'client/.vite/manifest.json',
		'client/.well-known/a.txt',
		'client/a.html',
		'client/a/index.html',
		'client/b/index.html',
		'client/c.txt'
	]);

	expect(files).toEqual({
		'/assets/.well-known/a.txt': 'client/.well-known/a.txt',
		'/assets/a.html': 'client/a.html',
		'/assets/a/index.html': 'client/a/index.html',
		'/assets/b/index.html': 'client/b/index.html',
		'/assets/c.txt': 'client/c.txt',
		'/assets/a': 'client/a.html',
		'/assets/a/': 'client/a.html',
		'/assets/b/': 'client/b/index.html',
		'/assets/b': 'client/b/index.html'
	});
});

test('maps prerendered files, and redirects to the canonical path of a page', () => {
	const files = map('prerendered', [
		'client/c.txt',
		'prerendered/pages/index.html',
		'prerendered/pages/a.html',
		'prerendered/pages/b/index.html',
		'prerendered/pages/article.md.html',
		'prerendered/dependencies/b/__data.json',
		'prerendered/data/_app/remote/x'
	]);

	expect(files).toEqual({
		'/assets/c.txt': 'client/c.txt',
		'/base/index.html': 'prerendered/pages/index.html',
		'/base/': 'prerendered/pages/index.html',
		'/base': 'redirect',
		'/base/a.html': 'prerendered/pages/a.html',
		'/base/a': 'prerendered/pages/a.html',
		'/base/a/': 'redirect',
		'/base/b/index.html': 'prerendered/pages/b/index.html',
		'/base/b/': 'prerendered/pages/b/index.html',
		'/base/b': 'redirect',
		'/base/article.md.html': 'prerendered/pages/article.md.html',
		'/base/article.md': 'prerendered/pages/article.md.html',
		'/base/article.md/': 'redirect',
		'/base/b/__data.json': 'prerendered/dependencies/b/__data.json',
		'/base/_app/remote/x': 'prerendered/data/_app/remote/x'
	});
});

test('only hashed files are immutable', () => {
	map('immutable', ['client/_app/immutable/a.js', 'client/_app/version.json']);

	const files = create_file_map(config(path.join(out_dir, 'immutable'), ''), '');

	expect(files.get('/_app/immutable/a.js')).toHaveProperty('headers', {
		'cache-control': 'public,max-age=31536000,immutable'
	});
	expect(files.get('/_app/version.json')).toHaveProperty('headers', undefined);
});

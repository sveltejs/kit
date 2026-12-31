import fs from 'node:fs';
import path from 'node:path';
import { assert, beforeAll, test } from 'vitest';
import { build, deploy } from '../../../../../test-utils/deploy.vitest.js';

const env = { VERCEL: '1' };
const app = deploy(import.meta.dirname, env);
const output = path.join(app, '.vercel/output');

/** @type {{ overrides: Record<string, { path: string }> }} */
let config;
beforeAll(() => (config = JSON.parse(fs.readFileSync(`${output}/config.json`, 'utf8'))));

test('prerendered pages are written below the base path', () => {
	assert.deepEqual(config.overrides, {
		'base/index.html': { path: 'base' },
		'base/about.html': { path: 'base/about' }
	});
	for (const file of Object.keys(config.overrides)) {
		assert.ok(fs.existsSync(`${output}/static/${file}`), `${file} does not exist`);
	}
});

test('pages request assets that exist', () => {
	const html = fs.readFileSync(`${output}/static/base/about.html`, 'utf8');
	const urls = Array.from(html.matchAll(/href="([^"]+\/_app\/[^"]+)"/g), ([, href]) => {
		return new URL(href, 'http://localhost/base/about').pathname;
	});

	assert.isNotEmpty(urls);
	for (const url of urls) {
		assert.ok(fs.existsSync(`${output}/static${url}`), `${url} does not exist`);
	}
});

test('files from a previous build are removed', () => {
	const stale = [`${output}/static/stale.txt`, `${output}/functions/stale.func/index.js`];
	for (const file of stale) {
		fs.mkdirSync(path.dirname(file), { recursive: true });
		fs.writeFileSync(file, '');
	}
	build(app, env);

	for (const file of stale) assert.ok(!fs.existsSync(file), `${file} still exists`);
	assert.ok(fs.existsSync(`${output}/static/base/index.html`));
});

import fs from 'node:fs';
import path from 'node:path';
import { assert, test } from 'vitest';
import { build, deploy } from '../../../../../test-utils/deploy.vitest.js';

const app = deploy(import.meta.dirname);
const output = path.join(app, '.vercel/output');

/** @returns {{ routes: Array<{ src?: string, dest?: string, status?: number }> }} */
const read_config = () => JSON.parse(fs.readFileSync(`${output}/config.json`, 'utf8'));

test('a fully prerendered app has no functions', () => {
	assert.ok(!fs.existsSync(`${output}/functions`));
	assert.notInclude(JSON.stringify(read_config()), '![-]');
});

test('missing pages are served the prerendered error page with a 404 status', () => {
	const route = read_config().routes.at(-1);

	assert.deepEqual(route, {
		src: '/base(?:/.*)?',
		dest: '/base/_app/404.html',
		status: 404
	});

	const html = fs.readFileSync(`${output}/static${route?.dest}`, 'utf8');
	assert.include(html, '404: custom error page');

	// it is served at any depth, so its assets can't be relative to the current page
	const urls = Array.from(
		html.matchAll(/(?:href|import)(?:=|\()"([^"]+\/_app\/[^"]+)"/g),
		(m) => m[1]
	);

	assert.isNotEmpty(urls);
	for (const url of urls) {
		assert.match(url, /^\/base\/_app\//);
		assert.ok(fs.existsSync(`${output}/static${url}`), `${url} does not exist`);
	}
});

test('public environment variables are written to a file', () => {
	assert.include(fs.readFileSync(`${output}/static/base/_app/env.js`, 'utf8'), '42');
});

test('an app with hooks keeps its function', () => {
	const hooks = `${app}/src/hooks.server.js`;

	fs.writeFileSync(hooks, 'export const handle = ({ event, resolve }) => resolve(event);\n');
	build(app);
	fs.rmSync(hooks);

	assert.ok(fs.existsSync(`${output}/functions/![-]/catchall.func`));
	assert.deepEqual(read_config().routes.at(-1), { src: '/.*', dest: '/![-]/catchall' });
});

test('an app keeps its function if the error page cannot be prerendered', () => {
	const layout = `${app}/src/routes/+layout.server.js`;

	fs.writeFileSync(
		layout,
		`export function load({ route }) {
			if (route.id === null) throw new Error('needs a real request');
		}`
	);
	build(app);
	fs.rmSync(layout);

	assert.ok(fs.existsSync(`${output}/functions/![-]/catchall.func`));
	assert.ok(!fs.existsSync(`${output}/static/base/_app/404.html`));
	assert.deepEqual(read_config().routes.at(-1), { src: '/.*', dest: '/![-]/catchall' });
});

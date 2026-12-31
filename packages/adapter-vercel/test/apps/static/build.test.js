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

test('missing pages are served the 404 page with a 404 status', () => {
	const route = read_config().routes.at(-1);

	assert.equal(route?.dest, '/v1.0/404');
	assert.equal(route?.status, 404);

	const pattern = new RegExp(`^${route?.src}$`);
	assert.match('/v1.0', pattern);
	assert.match('/v1.0/a/missing', pattern);
	assert.notMatch('/v1x0/missing', pattern);

	assert.include(fs.readFileSync(`${output}/static/v1.0/404.html`, 'utf8'), '404: Not Found');
});

test('public environment variables are written to a file', () => {
	assert.include(fs.readFileSync(`${output}/static/v1.0/_app/env.js`, 'utf8'), '42');
});

test('the function is only omitted if the `static` option is set', { timeout: 60_000 }, () => {
	build(app, { USE_FUNCTION: 'true' });

	assert.ok(fs.existsSync(`${output}/functions/![-]/catchall.func`));
	assert.deepEqual(read_config().routes.at(-1), { src: '/.*', dest: '/![-]/catchall' });
});

test('the build fails if a route is not prerendered', { timeout: 60_000 }, () => {
	const route = `${app}/src/routes/dynamic`;

	fs.mkdirSync(route);
	fs.writeFileSync(
		`${route}/+server.js`,
		'export const prerender = false; export const GET = () => new Response();'
	);

	try {
		assert.throws(() => build(app));
	} finally {
		fs.rmSync(route, { recursive: true });
	}
});

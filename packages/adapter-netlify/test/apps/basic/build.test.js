import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from 'vitest';
import { deploy } from '../../../../../test-utils/deploy.vitest.js';

const app = deploy(import.meta.dirname);

test('explicit nodeVersion is included in function metadata', () => {
	const entrypoint = fs.readFileSync(
		path.join(app, '.netlify/v1/functions/sveltekit-render.mjs'),
		'utf-8'
	);
	const function_config = JSON.parse(entrypoint.match(/export const config = (\{[\s\S]*?\});/)[1]);
	expect(function_config).toMatchObject({
		nodeVersion: '24',
		preferStatic: true,
		path: ['/*'],
		excludedPath: ['/.netlify/*']
	});
});

test('_redirects are copied to publish directory', () => {
	const redirects = fs.readFileSync(path.join(app, 'build/_redirects'), 'utf-8');
	expect(redirects).toContain('/redirect-me /greeting/redirected 301');
});

test('_headers are copied to publish directory', () => {
	const headers = fs.readFileSync(path.join(app, 'build/_headers'), 'utf-8');
	expect(headers).toContain('X-Custom-Header: test-value');
});

test('internal server files are not written to a reserved Frameworks API path', () => {
	expect(fs.existsSync(path.join(app, '.netlify/v1/server'))).toBe(false);
	expect(fs.existsSync(path.join(app, '.netlify/v1/sveltekit/server/index.js'))).toBe(true);
});

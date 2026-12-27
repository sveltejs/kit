import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { assert, expect, test } from 'vitest';
import { replace_hydration_attrs } from '../../test-utils';

const build = fileURLToPath(new URL('../build', import.meta.url));

/**
 * @overload
 * @param {string} file
 * @param {BufferEncoding} [encoding]
 * @returns {string}
 */
/**
 * @overload
 * @param {string} file
 * @param {null} encoding
 * @returns {Buffer<ArrayBufferLike>}
 */
/**
 * @template {BufferEncoding | null} [T='utf-8']
 * @param {string} file
 * @param {T} encoding
 * @returns {T extends string ? string : Buffer<ArrayBufferLike>}
 */
const read = (file, encoding = /** @type {T} */ ('utf-8')) =>
	/** @type {T extends string ? string : Buffer<ArrayBufferLike>} */ (
		fs.readFileSync(`${build}/${file}`, encoding)
	);

test('prerenders /', () => {
	const content = read('index.html');
	expect(content).toMatch('<h1>hello</h1>');
});

test('prerenders route resolution modules alongside .html pages', () => {
	assert.isTrue(fs.statSync(`${build}/page.html`).isFile());
	expect(read('page.html__route.js')).toContain('export const');
	assert.isFalse(fs.existsSync(`${build}/page.html/__route.js`));
	assert.isTrue(fs.statSync(`${build}/prerendering-true/__route.js`).isFile());
});

test('renders a redirect', () => {
	const content = read('redirect.html');
	assert.equal(
		content,
		'<script>location.href="https://example.com/redirected";</script><meta http-equiv="refresh" content="0;url=https://example.com/redirected">'
	);
});

test('renders a server-side redirect', () => {
	const html = read('redirect-server.html');
	assert.equal(
		html,
		'<script>location.href="https://example.com/redirected";</script><meta http-equiv="refresh" content="0;url=https://example.com/redirected">'
	);

	const data = JSON.parse(read('redirect-server/__data.json'));

	expect(data).toEqual({
		type: 'redirect',
		status: 301,
		location: 'https://example.com/redirected'
	});
});

test('prerenders the path of every redirect and entry', () => {
	const slugs = Object.fromEntries(
		fs
			.readdirSync(`${build}/path-target`)
			.filter((file) => file.endsWith('.html'))
			.map((file) => [file, /<h1>(.*)<\/h1>/.exec(read(`path-target/${file}`))?.[1]])
	);

	expect(slugs).toEqual({
		'100%.html': '100%',
		'a%20b.html': 'a%20b',
		'a@b.html': 'a@b',
		'c%23.html': 'c#',
		'entry 100%beef.html': 'entry 100%beef',
		'entry 50%.html': 'entry 50%',
		'entry%23encoded.html': 'entry#encoded',
		'entry-hash.html': 'entry-hash',
		'entry-query.html': 'entry-query',
		'getter.html': 'getter',
		'redirect-hash.html': 'redirect-hash',
		'redirect-query.html': 'redirect-query',
		'what%3F.html': 'what?'
	});
	expect(read('path-redirect/query.html')).toContain('"/path-target/redirect-query?tab=1"');
});

test('does not double-encode redirect locations', () => {
	const content = read('redirect-encoded.html');
	assert.equal(
		content,
		'<script>location.href="https://example.com/redirected?returnTo=%2Ffoo%3Fbar%3Dbaz";</script><meta http-equiv="refresh" content="0;url=https://example.com/redirected?returnTo=%2Ffoo%3Fbar%3Dbaz">'
	);
});

test('escapes characters in redirect', () => {
	const content = read('redirect-malicious.html');
	assert.equal(
		content,
		'<script>location.href="https://example.com/\\u003C/script>alert(\\"pwned\\")";</script><meta http-equiv="refresh" content="0;url=https://example.com/</script>alert(&quot;pwned&quot;)">'
	);
});

test('renders a relative redirect', () => {
	const content = read('redirect-relative.html');
	assert.equal(
		content,
		'<script>location.href="/env";</script><meta http-equiv="refresh" content="0;url=/env">'
	);
});

test('keeps same-origin redirects with a backslash on the same origin', async () => {
	const manifest = new URL('../.svelte-kit/output/server/manifest.js', import.meta.url);
	const { redirects } = await import(manifest.href);
	const { location } = redirects.get('/redirect-same-origin');
	expect(new URL(location, 'http://prerender.origin').origin).toBe('http://prerender.origin');
});

test('renders a shell when SSR is turned off and there is no server data', () => {
	const content = read('spa-shell.html');
	assert.match(
		content,
		/<!doctype html>\n<html lang="en">([\s]*?)<head>([\s]*?)<meta charset="utf-8" \/>([\s]*?)<meta name="viewport" content="width=device-width, initial-scale=1" \/>([\s\S]*?)<\/head>\n([\s]*?)<body>([\s]*?)<script>([\s\S]*?)<\/script>([\s]*?)<\/body>\n<\/html>/g
	);
});

test('inserts http-equiv tag for cache-control headers', () => {
	const content = read('max-age.html');
	expect(content).toMatch('<meta http-equiv="cache-control" content="max-age=300">');
});

test('escapes cache-control headers in http-equiv tags', () => {
	const content = read('max-age-malicious.html');
	expect(content).toContain(
		'<meta http-equiv="cache-control" content="max-age=300&quot;><script>alert(&quot;xss&quot;)</script>&amp;">'
	);
});

test('renders page with data from endpoint', () => {
	const content = read('fetch-endpoint/buffered.html');
	expect(content).toMatch('<h1>the answer is 42</h1>');

	const json = read('fetch-endpoint/buffered.json');
	assert.equal(json, JSON.stringify({ answer: 42 }));
});

test('renders page with unbuffered data from endpoint', () => {
	const content = read('fetch-endpoint/not-buffered.html');
	expect(content).toMatch('<h1>content-type: application/json</h1>');

	const json = read('fetch-endpoint/not-buffered.json');
	assert.equal(json, JSON.stringify({ answer: 42 }));
});

test('loads a file with spaces in the filename', () => {
	const content = read('load-file-with-spaces.html');
	expect(content).toMatch('<h1>answer: 42</h1>');
});

test('generates __data.json file for shadow endpoints', () => {
	let data = JSON.parse(read('__data.json'));
	expect(data).toEqual({
		type: 'data',
		nodes: [
			null,
			{
				type: 'data',
				data: [{ message: 1 }, 'hello'],
				uses: {}
			}
		]
	});

	data = JSON.parse(read('shadowed-get/__data.json'));
	expect(data).toEqual({
		type: 'data',
		nodes: [
			null,
			{
				type: 'data',
				data: [{ answer: 1 }, 42],
				uses: {}
			}
		]
	});
});

test('generates __data.json file for shadow endpoints with ssr turned off', () => {
	const data = JSON.parse(read('shadowed-get/ssr-off/__data.json'));
	expect(data).toEqual({
		type: 'data',
		nodes: [
			null,
			{
				type: 'data',
				data: [{ answer: 1 }, 42],
				uses: {}
			}
		]
	});
});

test('does not prerender page with shadow endpoint with non-load handler', () => {
	assert.isFalse(fs.existsSync(`${build}/shadowed-post.html`));
	assert.isFalse(fs.existsSync(`${build}/shadowed-post/__data.json`));
});

test('decodes paths when writing files', () => {
	let content = read('encoding/path with spaces.html');
	expect(content).toMatch('<p id="a">path with spaces</p>');
	expect(content).toMatch('<p id="b">path with encoded spaces</p>');

	content = read('encoding/dynamic path with spaces.html');
	expect(content).toMatch(
		'<h1>dynamic path with spaces / /encoding/dynamic%20path%20with%20spaces</h1>'
	);

	content = read('encoding/dynamic path with encoded spaces.html');
	expect(content).toMatch(
		'<h1>dynamic path with encoded spaces / /encoding/dynamic%20path%20with%20encoded%20spaces</h1>'
	);

	content = read('encoding/redirected path with encoded spaces.html');
	expect(content).toMatch(
		'<h1>redirected path with encoded spaces / /encoding/redirected%20path%20with%20encoded%20spaces</h1>'
	);

	content = read('encoding/path with spaces.json');
	assert.equal(content, JSON.stringify({ path: 'path with spaces' }));

	content = read('encoding/path with encoded spaces.json');
	assert.equal(content, JSON.stringify({ path: 'path with encoded spaces' }));
});

test('prerendering is set to true in root +layout.js', () => {
	const content = replace_hydration_attrs(read('prerendering-true.html'));
	expect(content).toMatch('<h1>prerendering: true/true</h1>');
});

test('fetching missing content results in a 404', () => {
	const content = read('fetch-404.html');
	expect(content).toMatch('<h1>status: 404</h1>');
});

test('prerenders binary data', async () => {
	assert.equal(Buffer.compare(read('fetch-image/image.jpg', null), read('image.jpg', null)), 0);
	assert.equal(Buffer.compare(read('fetch-image/image.png', null), read('image.png', null)), 0);
});

test('generates relative link for resolve helper during prerender', () => {
	const content = read('resolve-relative/lv1/lv2.html');
	expect(content).toMatch('href="../../resolve-relative/lv1"');
});

test('fetches data from local endpoint', () => {
	const data = JSON.parse(read('origin/__data.json'));

	expect(data).toEqual({
		type: 'data',
		nodes: [
			null,
			{
				type: 'data',
				data: [{ message: 1 }, 'hello'],
				uses: {}
			}
		]
	});
	assert.equal(read('origin/message.json'), JSON.stringify({ message: 'hello' }));
});

test('respects config.paths.origin', () => {
	const content = read('origin.html');
	expect(content).toMatch('<h2>http://prerender.origin</h2>');
});

test('$app/env - includes environment variables', () => {
	const content = read('env.html');

	assert.match(
		content,
		/.*PRIVATE_STATIC: accessible to server-side code\/replaced at build time.*/gs
	);

	assert.match(content, /.*PUBLIC_STATIC: accessible anywhere\/replaced at build time.*/gs);
});

test('prerenders a page in a (group)', () => {
	const content = replace_hydration_attrs(read('grouped.html'));
	expect(content).toMatch('<h1>grouped</h1>');
});

test('injects relative service worker', () => {
	const content = read('index.html');
	expect(content).toMatch("const script_url = './service-worker.js';");
});

test('define service worker variables', () => {
	const content = read('service-worker.js');
	expect(content).toMatch('MY_ENV DEFINED');
});

test('prerendered.paths omits trailing slashes for endpoints', () => {
	const content = read('service-worker.js');

	for (const path of [
		'trailing-slash/page/',
		'trailing-slash/page/__data.json',
		'trailing-slash/standalone-endpoint.json'
	]) {
		expect(content, `Missing ${path}`).toMatch(`"${path}"`);
	}
});

test('prerenders responses with immutable Headers', () => {
	const content = read('immutable-headers');
	expect(content).toMatch('foo');
});

test('prerenders paths with optional parameters with empty values', () => {
	const content = read('optional-params.html');
	expect(content).includes('Path with Value');
});

test('crawls links that start with config.paths.origin', () => {
	const content = read('prerender-origin/dynamic.html');
	expect(content).toBeTruthy();
});

test('crawls pages whose content-type has a charset parameter', () => {
	expect(read('content-type-charset.html')).toBeTruthy();
	expect(read('content-type-charset/dynamic.html')).toBeTruthy();
});

test('identifies missing ids', () => {
	const missing_ids_file = fileURLToPath(new URL('../missing_ids/index.jsonl', import.meta.url));
	const missing_ids_content = fs.readFileSync(missing_ids_file, 'utf-8');
	const missing_ids = JSON.parse(`[${missing_ids_content.slice(0, -1)}]`);
	expect(missing_ids).toEqual([{ id: 'missing-id', message: expect.any(String) }]);
	// custom handlers receive the full diagnostic
	expect(missing_ids[0].message).toContainKitDiagnostic('prerender_missing_id', {
		contains: ['/missing-id#missing-id', 'id="missing-id"']
	});
});

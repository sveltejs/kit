import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, expect, mock, spyOn, test } from 'bun:test';
import { mock_handoff } from './mocks.js';

const MiB = 1024 * 1024;
const meta = { hash: 'abc', mtime: 0 };
const dir = '/build';
let instance = 0;

afterEach(() => {
	mock.restore();
});

test('client assets use the configured base and match any percent-encoding of their path', async () => {
	const { get, file } = await load({
		base: '/base',
		assets: [
			['client_asset', 'folder/encoded name#1&.txt', 'folder/encoded name#1&.txt', meta],
			['client_asset', '100%.txt', '100%.txt', meta]
		]
	});

	expect(file).toHaveBeenCalledWith(`${dir}/client/folder/encoded name#1&.txt`);
	for (const path of [
		'/base/folder/encoded%20name%231&.txt',
		'/base/folder/encoded%20name%231%26.tx%74'
	]) {
		expect(get(path)?.headers.get('content-type')).toBe('text/plain;charset=utf-8');
	}
	expect(get('/folder/encoded%20name%231&.txt')).toBeUndefined();
	// an undecodable path is looked up as sent, which is how a browser requests `100%.txt`
	expect(get('/base/%E0%A4%A')).toBeUndefined();
	expect(get('/base/100%.txt')?.status).toBe(200);
	expect(get('/base/100%25.txt')?.status).toBe(200);
	// an encoded slash is not a path separator
	expect(get('/base/folder%2Fencoded%20name%231&.txt')).toBeUndefined();

	// other methods continue to SvelteKit
	expect(get('/base/folder/encoded%20name%231&.txt', { method: 'HEAD' })?.status).toBe(200);
	expect(get('/base/folder/encoded%20name%231&.txt', { method: 'POST' })).toBeUndefined();
});

test.each(['/', '/base'])(
	'client HTML files are also served as directories and without extension under %s',
	async (base) => {
		const { get } = await load({
			base,
			assets: [
				['client_asset', 'index.html', 'index.html', meta],
				['client_asset', 'docs/index.html', 'docs/index.html', meta],
				['client_asset', 'page.html', 'page.html', meta]
			]
		});

		const prefix = base === '/' ? '' : base;
		for (const path of [
			'/index.html',
			'/',
			'/docs/index.html',
			'/docs/',
			'/docs',
			'/page.html',
			'/page'
		]) {
			expect(get(prefix + path)?.headers.get('content-type')).toBe('text/html;charset=utf-8');
		}
		// the directory itself, which for a root deployment is just `/`
		if (prefix) expect(get(prefix)?.status).toBe(200);
		expect(get(`${prefix}/docs/page`)).toBeUndefined();
	}
);

test('the first entry for a pathname wins', async () => {
	const { get } = await load({
		assets: [
			['client_asset', 'page', 'page', { ...meta, hash: 'exact' }],
			['client_asset', 'page.html', 'page.html', { ...meta, hash: 'alias' }]
		]
	});

	expect(get('/page')?.headers.get('etag')).toBe('"exact"');
	expect(get('/page.html')?.headers.get('etag')).toBe('"alias"');
});

test('registers Bun routes only for paths that user agents never re-encode', async () => {
	const { module, get } = await load({
		base: '/base',
		assets: [
			['client_asset', 'data.json', 'data.json', meta],
			['client_asset', 'docs/index.html', 'docs/index.html', meta],
			['client_asset', 'encoded name.txt', 'encoded name.txt', meta],
			['client_asset', 'literal*.txt', 'literal*.txt', meta],
			['client_asset', ':tag/file.txt', ':tag/file.txt', meta],
			['client_asset', 'café.txt', 'café.txt', meta]
		]
	});

	expect(Object.keys(module.routes)).toEqual([
		'/base/data.json',
		'/base/docs/index.html',
		'/base/docs/',
		'/base/docs'
	]);

	// the lookup serves the rest, with no meaning attached to the characters Bun routes reserve
	for (const path of ['/encoded%20name.txt', '/literal*.txt', '/:tag/file.txt', '/caf%C3%A9.txt']) {
		expect(get(`/base${path}`)?.status).toBe(200);
	}
	expect(get('/base/literal-other.txt')).toBeUndefined();
	expect(get('/base/other/file.txt')).toBeUndefined();
});

test.each([true, false])(
	'Bun serves immutable files without JavaScript only from an executable: %p',
	async (executable) => {
		(spyOn as any)(Bun, 'isStandaloneExecutable', 'get').mockReturnValue(executable);
		const stat = spyOn(fs, 'statSync');
		const { module, get: lookup } = await load({
			assets: [
				['client_asset', '_app/immutable/chunk.js', '_app/immutable/chunk.js', meta],
				['client_asset', '_app/immutable/big.js', '_app/immutable/big.js', { ...meta, br: true }],
				['client_asset', 'data.json', 'data.json', meta]
			],
			redirects: [['/old', 301, '/new']]
		});
		const get = (path: string) => (module.routes[path] as { GET: unknown }).GET;

		const chunk = get('/_app/immutable/chunk.js');
		expect(chunk).toBeInstanceOf(executable ? Response : Function);
		if (chunk instanceof Response) {
			expect(chunk.headers.get('cache-control')).toBe('public,max-age=31536000,immutable');
			expect(chunk.headers.get('etag')).toBe('"abc"');
		}
		expect((get('/old') as Response).status).toBe(301);

		// Bun cannot pick a precompressed variant, and ignores ranges in memory
		expect(get('/_app/immutable/big.js')).toBeInstanceOf(Function);
		expect(get('/data.json')).toBeInstanceOf(Function);

		// the long-lived cache policy holds however the file is served, and only for immutable files
		for (const path of ['/_app/immutable/chunk.js', '/_app/immutable/big.js']) {
			expect(lookup(path)?.headers.get('cache-control')).toBe('public,max-age=31536000,immutable');
		}
		expect(lookup('/data.json')?.headers.has('cache-control')).toBe(false);
		// an executable already holds its files in memory
		expect(stat).toHaveBeenCalledTimes(executable ? 0 : 3);
	}
);

test.each([
	['"abc"', 200],
	['"old", "abc"', 200],
	['*', 200],
	['"abc-br"', 412],
	['W/"abc"', 412]
])('If-Match: %s is answered with %i', async (if_match, status) => {
	const { get } = await load({
		assets: [['client_asset', 'a.txt', 'a.txt', { ...meta, br: true }]]
	});
	const headers = { 'if-match': if_match, range: 'bytes=0-3', 'accept-encoding': 'br' };
	expect(get('/a.txt', { headers })?.status).toBe(status);
});

test('a long If-Match header is parsed in linear time', async () => {
	const { get } = await load({ assets: [['client_asset', 'a.txt', 'a.txt', meta]] });
	const start = performance.now();
	get('/a.txt', { headers: { 'if-match': `a${' '.repeat(200_000)}b` } });
	expect(performance.now() - start).toBeLessThan(1000);
});

test('a file smaller than 1 MiB is held in memory once requested, up to 64 MiB in total', async () => {
	const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'adapter-bun-'));
	const write = (name: string, contents: string | Buffer) =>
		fs.writeFileSync(path.join(tmp, 'client', name), contents);
	const text = async (path: string, headers = {}) => await get(path, { headers })?.text();
	fs.mkdirSync(path.join(tmp, 'client'));
	const files = ['small.txt', 'small.txt.br', 'unrequested.txt', 'late.txt'];
	for (const name of files) write(name, 'before');
	write('filler', Buffer.alloc(MiB - 1));
	write('big.txt', Buffer.alloc(MiB, 'a'));

	const fillers = Array.from({ length: 64 }, (_, i) => `filler/${i}`);
	const { get } = await load({
		dir: tmp,
		assets: [
			['client_asset', 'small.txt', 'small.txt', { ...meta, br: true }],
			...['unrequested.txt', 'late.txt', 'big.txt', 'gone.txt'].map((file) => [
				'client_asset',
				file,
				file,
				meta
			]),
			...fillers.map((url) => ['client_asset', url, 'filler', meta])
		]
	});

	try {
		const br = { 'accept-encoding': 'br' };
		for (const headers of [{}, br]) expect(await text('/small.txt', headers)).toBe('before');
		await text('/big.txt');
		get('/unrequested.txt', { method: 'HEAD' });
		for (const name of files) write(name, 'after');
		write('big.txt', Buffer.alloc(MiB, 'b'));

		for (const headers of [{}, br]) expect(await text('/small.txt', headers)).toBe('before');
		expect(await text('/small.txt', { ...br, range: 'bytes=0-3' })).toBe('after');
		expect(await text('/unrequested.txt')).toBe('after');
		expect((await text('/big.txt'))?.[0]).toBe('b');
		expect(get('/gone.txt')?.status).toBe(200);

		for (const url of fillers) get(`/${url}`);
		// more than what the fillers left
		for (const contents of ['a', 'b'].map((char) => char.repeat(MiB / 2))) {
			write('late.txt', contents);
			expect((await text('/late.txt')) === contents).toBe(true);
		}
	} finally {
		fs.rmSync(tmp, { recursive: true });
	}
});

const epoch = 'Thu, 01 Jan 1970 00:00:00 GMT';

test.each([
	[{}, 200],
	[{ 'if-none-match': '"abc"' }, 304],
	[{ 'if-none-match': 'W/"abc", "other"' }, 304],
	[{ 'if-none-match': '*' }, 304],
	[{ 'if-none-match': '"old"' }, 200],
	[{ 'if-modified-since': epoch }, 304],
	// If-None-Match takes precedence
	[{ 'if-modified-since': epoch, 'if-none-match': '"old"' }, 200]
])('assets revalidate against the build-time validators: %o is %i', async (headers, status) => {
	const { get } = await load({ assets: [['client_asset', 'data.json', 'data.json', meta]] });

	const response = get('/data.json', { headers });
	expect(response?.status).toBe(status);
	expect(response?.headers.get('etag')).toBe('"abc"');
	expect(response?.headers.get('last-modified')).toBe(epoch);
});

test('precompressed variants are negotiated with their own validators', async () => {
	const { get, file } = await load({
		assets: [['client_asset', 'app.js', 'app.js', { ...meta, br: true, gz: true }]]
	});

	const br = get('/app.js', { headers: { 'accept-encoding': 'br, gzip' } });
	expect(br?.headers.get('content-encoding')).toBe('br');
	expect(br?.headers.get('etag')).toBe('"abc-br"');
	expect(br?.headers.get('vary')).toBe('accept-encoding');
	expect(file).toHaveBeenCalledWith(`${dir}/client/app.js.br`);

	const gzip = get('/app.js', { headers: { 'accept-encoding': 'br;q=0, gzip' } });
	expect(gzip?.headers.get('content-encoding')).toBe('gzip');
	expect(gzip?.headers.get('etag')).toBe('"abc-gz"');
	expect(file).toHaveBeenCalledWith(`${dir}/client/app.js.gz`);

	expect(
		get('/app.js', { headers: { 'accept-encoding': 'br;q=0.5, gzip' } })?.headers.get(
			'content-encoding'
		)
	).toBe('gzip');
	expect(
		get('/app.js', { headers: { 'accept-encoding': '*' } })?.headers.get('content-encoding')
	).toBe('br');
	expect(
		get('/app.js', { headers: { 'accept-encoding': '*, br;q=0' } })?.headers.get('content-encoding')
	).toBe('gzip');

	const identity = get('/app.js');
	expect(identity?.headers.has('content-encoding')).toBe(false);
	expect(identity?.headers.get('etag')).toBe('"abc"');

	expect(
		get('/app.js', { headers: { 'accept-encoding': 'br', 'if-none-match': '"abc-br"' } })?.status
	).toBe(304);
});

test('range requests are served from the identity representation', async () => {
	const { get, file } = await load({
		assets: [['client_asset', 'app.js', 'app.js', { ...meta, br: true }]]
	});

	const response = get('/app.js', { headers: { 'accept-encoding': 'br', range: 'bytes=0-9' } });

	expect(response?.headers.has('content-encoding')).toBe(false);
	expect(response?.headers.get('etag')).toBe('"abc"');
	expect(file).toHaveBeenCalledWith(`${dir}/client/app.js`);
});

test('server assets resolve from the client output', async () => {
	const { module } = await load({ server_assets: ['nested/read.txt'] });

	expect(module.server_assets.get('nested/read.txt')?.name).toBe(`${dir}/client/nested/read.txt`);
});

test('prerendered assets use the base path and preserve their content type', async () => {
	const { get, file } = await load({
		base: '/base',
		assets: [
			['prerendered_asset', 'icon.ico', 'icon.ico', meta],
			['prerendered_asset', 'api/c%23.json', 'api/c%23.json', meta]
		]
	});

	expect(file).toHaveBeenCalledWith(`${dir}/prerendered/icon.ico`);
	expect(get('/base/icon.ico')?.headers.get('content-type')).toBe('image/x-icon');
	expect(get('/base/api/c%23.json')?.status).toBe(200);
	expect(get('/base/api/c%2523.json')).toBeUndefined();
});

test.each([
	['/base/page/', '/base/page', './page/?from=test'],
	['/base/page', '/base/page/', '../page?from=test'],
	['/base/café/', '/base/caf%C3%A9', './caf%C3%A9/?from=test'],
	// kit keeps reserved characters percent-encoded in prerendered paths
	['/base/c%23/', '/base/c%23', './c%23/?from=test'],
	['/base/a%2Fb', '/base/a%2Fb/', '../a%2Fb?from=test'],
	['/base/a:b/', '/base/a:b', './a:b/?from=test']
])(
	'prerendered page %s redirects its alternate form %s to the canonical URL',
	async (canonical, alternate, location) => {
		const { get } = await load({
			base: '/base',
			assets: [['prerendered_page', canonical, 'page.html', meta]]
		});

		expect(get(canonical)?.status).toBe(200);
		const response = get(`${alternate}?from=test`);
		expect(response?.status).toBe(308);
		expect(response?.headers.get('location')).toBe(location);
	}
);

test('prerendered redirects retain their status and location', async () => {
	const { get } = await load({ redirects: [['/old path%23', 307, '/new']] });

	const response = get('/old%20path%23');
	expect(response?.status).toBe(307);
	expect(response?.headers.get('location')).toBe('/new');
});

async function load(handoff: Parameters<typeof mock_handoff>[0] = {}) {
	mock_handoff({ dir, ...handoff });
	// the real Bun.file runs, with the spy recording resolved paths; the files it
	// points at need not exist because nothing reads their contents
	const file = spyOn(Bun, 'file');

	const specifier = `../src/assets.js?instance=${++instance}`;
	const module = (await import(specifier)) as typeof import('../src/assets.js');

	const get = (path: string, init?: RequestInit) => {
		const request = new Request(`http://localhost${path}`, init);
		return module.serve_static(request, new URL(request.url));
	};

	return { module, file, get };
}

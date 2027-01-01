import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, expect, test, vi } from 'vitest';
import { send_file } from './send_file.js';

/** @type {fs.ReadStream[]} */
const streams = [];

vi.mock('node:fs', async (import_original) => {
	const original = /** @type {typeof import('node:fs')} */ (await import_original());
	return {
		...original,
		/** @param {Parameters<typeof original.createReadStream>} args */
		createReadStream: (...args) => {
			const stream = original.createReadStream(...args);
			streams.push(stream);
			return stream;
		}
	};
});

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kit-send-file-'));
const file = path.join(dir, 'range.txt');
fs.writeFileSync(file, '0123456789');
const empty = path.join(dir, 'empty.txt');
fs.writeFileSync(empty, '');
// more than a stream reads at a time
const large = path.join(dir, 'large.txt');
fs.writeFileSync(large, '0123456789'.repeat(10_000));
// more than the socket buffers, so that a client can leave part-way
const huge = path.join(dir, 'huge.txt');
const huge_size = 32 * 1024 * 1024;
fs.writeFileSync(huge, Buffer.alloc(huge_size));

/** @type {Record<string, import('./send_file.js').FileResponse>} */
const routes = {
	'/strong': { file, size: 10, etag: '"abc"', type: 'text/plain', headers: { vary: 'x' } },
	'/weak': { file, size: 10, etag: 'W/"abc"' },
	'/empty': { file: empty, size: 0, etag: '"empty"' },
	'/short': { file, size: 4, etag: '"short"' },
	'/large': { file: large, size: 100_000, etag: '"large"' },
	'/shrunk': { file, size: 20, etag: '"shrunk"' },
	'/shrunk-large': { file: large, size: 200_000, etag: '"shrunk-large"' }
};

/** @type {(() => void) | undefined} */
let on_late;

const server = http.createServer((req, res) => {
	if (req.url === '/hidden-close') {
		// `@polka/compression` takes over `res.on` and `res.once` like this
		const { on } = res;
		res.on = res.once = (type, listener) => (type === 'close' ? res : on.call(res, type, listener));
		send_file(req, res, { file: huge, size: huge_size, etag: '"huge"' });
	} else if (req.url === '/late') {
		res.once('close', () => send_file(req, res, routes['/large']));
		on_late?.();
	} else if (req.url === '/preset') {
		res.setHeader('content-type', 'application/json');
		res.setHeader('vary', 'y');
		send_file(req, res, routes['/strong']);
	} else {
		send_file(req, res, routes[req.url ?? '']);
	}
});

/** @type {string} */
let origin;

beforeAll(async () => {
	await new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(undefined)));
	origin = `http://127.0.0.1:${/** @type {import('node:net').AddressInfo} */ (server.address()).port}`;
});

afterAll(async () => {
	await new Promise((resolve) => server.close(resolve));
	fs.rmSync(dir, { recursive: true, force: true });
});

/**
 * @param {string} pathname
 * @param {{ method?: string, headers?: Record<string, string> }} [options]
 * @returns {Promise<{ status: number, headers: http.IncomingHttpHeaders, body: string }>}
 */
function get(pathname, { method = 'GET', headers = {} } = {}) {
	return new Promise((resolve, reject) => {
		http
			.request(origin + pathname, { method, headers }, (res) => {
				/** @type {Buffer[]} */
				const chunks = [];
				res.on('error', reject);
				res.on('data', (chunk) => chunks.push(chunk));
				res.on('end', () =>
					resolve({
						status: res.statusCode ?? 0,
						headers: res.headers,
						body: Buffer.concat(chunks).toString()
					})
				);
			})
			.on('error', reject)
			.end();
	});
}

test('sends the file with the headers it was given', async () => {
	const response = await get('/strong');
	expect(response.status).toBe(200);
	expect(response.body).toBe('0123456789');
	expect(response.headers).toMatchObject({
		'content-type': 'text/plain',
		'content-length': '10',
		'accept-ranges': 'bytes',
		etag: '"abc"',
		vary: 'x'
	});

	const head = await get('/strong', { method: 'HEAD' });
	expect(head.headers['content-length']).toBe('10');
	expect(head.body).toBe('');

	const untyped = await get('/weak');
	expect(untyped.headers).not.toHaveProperty('content-type');
});

test('keeps the headers that earlier middleware set', async () => {
	const { headers } = await get('/preset');
	expect(headers['content-type']).toBe('application/json');
	expect(headers.vary).toBe('y');
});

test('only allows GET and HEAD', async () => {
	const response = await get('/strong', { method: 'POST' });
	expect(response.status).toBe(405);
	expect(response.headers.allow).toBe('GET, HEAD');
	expect(response.body).toBe('');
});

test('answers a matching if-none-match with a 304 that keeps the validators', async () => {
	for (const pathname of ['/strong', '/weak']) {
		for (const header of ['"abc"', 'W/"abc"', '"other", W/"abc"', '*']) {
			const cached = await get(pathname, { headers: { 'if-none-match': header } });
			expect(cached.status, `${pathname} ${header}`).toBe(304);
			expect(cached.headers.etag).toBe(routes[pathname].etag);
			expect(cached.headers).not.toHaveProperty('content-length');
			expect(cached.body).toBe('');
		}
	}

	const cached = await get('/strong', { headers: { 'if-none-match': '"abc"' } });
	expect(cached.headers.vary).toBe('x');
	expect(cached.headers).not.toHaveProperty('content-type');

	expect((await get('/strong', { headers: { 'if-none-match': '"stale"' } })).status).toBe(200);
});

test('serves byte ranges', async () => {
	for (const [range, content_range, body] of [
		['bytes=0-0', 'bytes 0-0/10', '0'],
		['bytes=-3', 'bytes 7-9/10', '789'],
		['bytes=4-', 'bytes 4-9/10', '456789'],
		['bytes=8-100', 'bytes 8-9/10', '89'],
		['bytes=-100', 'bytes 0-9/10', '0123456789']
	]) {
		const response = await get('/strong', { headers: { range } });
		expect(response.status, range).toBe(206);
		expect(response.headers['content-range'], range).toBe(content_range);
		expect(response.headers['content-length'], range).toBe(String(body.length));
		expect(response.body, range).toBe(body);
	}

	for (const range of ['bytes=10-', 'bytes=5-4', 'bytes=-0']) {
		const response = await get('/strong', { headers: { range } });
		expect(response.status, range).toBe(416);
		expect(response.headers['content-range'], range).toBe('bytes */10');
	}

	for (const range of ['bytes=0-0,2-3', 'bytes=-', 'items=0-1']) {
		const response = await get('/strong', { headers: { range } });
		expect(response.status, range).toBe(200);
		expect(response.body, range).toBe('0123456789');
	}
});

test('ignores a range that is conditional on a stale validator or sent with HEAD', async () => {
	const range = 'bytes=0-1';

	const fresh = await get('/strong', { headers: { range, 'if-range': '"abc"' } });
	expect(fresh.status).toBe(206);

	const stale = await get('/strong', { headers: { range, 'if-range': '"stale"' } });
	expect(stale.status).toBe(200);
	expect(stale.body).toBe('0123456789');

	const head = await get('/strong', { method: 'HEAD', headers: { range } });
	expect(head.status).toBe(200);
	expect(head.headers['content-length']).toBe('10');
});

test('reads no further than the size it was given', async () => {
	const response = await get('/empty');
	expect(response.status).toBe(200);
	expect(response.headers['content-length']).toBe('0');
	expect(response.body).toBe('');

	expect((await get('/short')).body).toBe('0123');
});

test('streams a file that is larger than one read', async () => {
	const response = await get('/large');
	expect(response.headers['content-length']).toBe('100000');
	expect(response.body).toBe('0123456789'.repeat(10_000));

	const partial = await get('/large', { headers: { range: 'bytes=70003-70006' } });
	expect(partial.status).toBe(206);
	expect(partial.body).toBe('3456');
});

test('drops the connection when the file is shorter than its size', async () => {
	await expect(get('/shrunk')).rejects.toThrow();
	await expect(get('/shrunk-large')).rejects.toThrow();
});

test('leaves no file open when the client leaves part-way', async () => {
	streams.length = 0;

	await new Promise((resolve) => {
		const request = http.get(`${origin}/hidden-close`, (res) => {
			res.once('data', () => request.destroy());
			res.on('error', () => {});
		});
		request.on('error', () => {});
		request.on('close', resolve);
	});

	await vi.waitFor(() => expect(streams.map((stream) => stream.closed)).toEqual([true]));
});

test('opens no file when the client has already left', async () => {
	streams.length = 0;

	/** @type {Promise<void>} */
	const left = new Promise((resolve) => {
		server.once('request', (_req, res) => res.once('close', () => setImmediate(resolve)));
	});
	const request = http.get(`${origin}/late`);
	request.on('error', () => {});
	on_late = () => request.destroy();
	await left;

	expect(streams).toEqual([]);
});

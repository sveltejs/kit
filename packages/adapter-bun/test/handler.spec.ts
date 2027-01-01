import fs from 'node:fs';
import process from 'node:process';
import { afterEach, expect, mock, spyOn, test, type Mock } from 'bun:test';
import { mock_env, mock_handoff } from './mocks.js';

const environment = new Set<string>();
let instance = 0;

afterEach(() => {
	for (const name of environment) delete process.env[name];
	environment.clear();
	mock.restore();
});

test('initializes SvelteKit with Bun environment variables and server-readable assets', async () => {
	const loaded = await load_handler();

	expect(loaded.init).toHaveBeenCalledWith({
		env: Bun.env,
		read: expect.any(Function)
	});
	const { read } = loaded.init.mock.calls[0][0];
	expect(read('asset.txt')).toBe(loaded.stream);
	expect(read('missing.txt')).toBeNull();
});

test('exports the Bun.serve options, static routes included, for custom servers', async () => {
	const loaded = await load_handler();

	expect(loaded.module.options).toEqual(
		expect.objectContaining({
			port: 3000,
			maxRequestBodySize: 512 * 1024,
			routes: loaded.routes
		})
	);
	expect(loaded.module.options).not.toHaveProperty('fetch');
});

test('keeps the socket file of a running server until SvelteKit is initialized', async () => {
	set_env('SOCKET_PATH', '/tmp/application.sock');
	spyOn(fs, 'statSync').mockReturnValue({ size: 0 } as ReturnType<typeof fs.statSync>);
	const rm = spyOn(fs, 'rmSync').mockImplementation(() => {});

	const init = mock(async (_options: any) => {
		throw new Error('init failed');
	});
	await expect(load_handler({ init })).rejects.toThrow('init failed');
	expect(rm).not.toHaveBeenCalled();

	await load_handler();
	expect(rm).toHaveBeenCalledWith('/tmp/application.sock');
});

test('serves static assets without involving SvelteKit', async () => {
	const loaded = await load_handler();

	const response = await loaded.handler(
		new Request('http://localhost/static.txt'),
		loaded.bun_server
	);

	expect(await response.text()).toBe('static');
	expect(loaded.respond).not.toHaveBeenCalled();
});

test('normalizes the request origin from the Host header', async () => {
	const loaded = await load_handler();
	const original = new Request('http://127.0.0.1:3000/path?query=yes', {
		headers: { host: 'public.example:8080' }
	});

	await loaded.handler(original, loaded.bun_server);

	const [request, options] = loaded.respond.mock.calls[0];
	expect(request.url).toBe('https://public.example:8080/path?query=yes');
	expect(options.platform).toEqual({ server: loaded.bun_server });
	loaded.request_ip.mockReturnValue({ address: '127.0.0.1', port: 5000, family: 'IPv4' });
	expect(options.getClientAddress()).toBe('127.0.0.1');
});

test('uses paths.origin as the trusted request origin when configured', async () => {
	const loaded = await load_handler({ origin: 'https://canonical.example' });

	await loaded.handler(new Request('http://internal/path'), loaded.bun_server);

	expect(loaded.respond.mock.calls[0][0].url).toBe('https://canonical.example/path');
});

test('uses the ORIGIN environment variable as the request origin', async () => {
	set_env('ORIGIN', 'http://192.168.1.10:3000/');
	const loaded = await load_handler();

	await loaded.handler(new Request('http://internal/path?query=yes'), loaded.bun_server);

	expect(loaded.respond.mock.calls[0][0].url).toBe('http://192.168.1.10:3000/path?query=yes');
});

test.each(['https://env.example', '', 'not-a-url'])(
	'ignores ORIGIN %j and warns when paths.origin is configured',
	async (value) => {
		const warn = spyOn(console, 'warn').mockImplementation(() => {});
		set_env('ORIGIN', value);
		const loaded = await load_handler({ origin: 'https://canonical.example' });

		await loaded.handler(new Request('http://internal/path'), loaded.bun_server);

		expect(loaded.respond.mock.calls[0][0].url).toBe('https://canonical.example/path');
		expect(warn).toHaveBeenCalledWith(
			'ORIGIN is ignored because the SvelteKit configuration `paths.origin` setting was set to https://canonical.example'
		);
	}
);

test.each([
	['public.example', 'https://public.example:8443/path'],
	['public.example:8443', 'https://public.example:8443/path'],
	['public.example:9443', 'https://public.example:9443/path'],
	['[::1]:8443', 'https://[::1]:8443/path']
])('derives the public origin from configured proxy headers for host %s', async (host, url) => {
	set_env('APP_PROTOCOL_HEADER', 'X-Forwarded-Proto');
	set_env('APP_HOST_HEADER', 'X-Forwarded-Host');
	set_env('APP_PORT_HEADER', 'X-Forwarded-Port');
	const loaded = await load_handler({ envPrefix: 'APP_' });
	const request = new Request('http://internal/path', {
		headers: {
			'x-forwarded-proto': 'https',
			'x-forwarded-host': host,
			'x-forwarded-port': '8443'
		}
	});

	await loaded.handler(request, loaded.bun_server);

	expect(loaded.respond.mock.calls[0][0].url).toBe(url);
});

test.each([
	['APP_PROTOCOL_HEADER', 'x-proto', { 'x-proto': 'https%3A' }, 'invalid protocol scheme'],
	['APP_PROTOCOL_HEADER', 'x-proto', { 'x-proto': 'foo' }, 'invalid protocol scheme'],
	['APP_PORT_HEADER', 'x-port', { 'x-port': 'not-a-port' }, 'invalid port']
])('returns 400 for an invalid origin from %s', async (name, value, headers, message) => {
	set_env(name, value);
	const loaded = await load_handler({ envPrefix: 'APP_' });
	const error = spyOn(console, 'error').mockImplementation(() => {});

	const response = await loaded.handler(
		new Request('http://internal/path', { headers }),
		loaded.bun_server
	);

	expect(response.status).toBe(400);
	expect(await response.text()).toBe('Bad Request');
	expect(loaded.respond).not.toHaveBeenCalled();
	expect(error).toHaveBeenCalledWith(expect.stringContaining(message));
});

test('rejects a present but empty Host header', async () => {
	const loaded = await load_handler();
	const error = spyOn(console, 'error').mockImplementation(() => {});
	const request = new Request('http://internal/path');
	request.headers.set('host', '');

	const response = await loaded.handler(request, loaded.bun_server);

	expect(response.status).toBe(400);
	expect(loaded.respond).not.toHaveBeenCalled();
	expect(error).toHaveBeenCalledWith(expect.stringContaining('Could not determine host'));
});

test('falls back past proxy headers that are present but empty', async () => {
	set_env('APP_PROTOCOL_HEADER', 'x-forwarded-proto');
	set_env('APP_HOST_HEADER', 'x-forwarded-host');
	const loaded = await load_handler({ envPrefix: 'APP_' });
	const request = new Request('http://internal/path', {
		headers: { 'x-forwarded-proto': '', 'x-forwarded-host': '' }
	});

	await loaded.handler(request, loaded.bun_server);

	expect(loaded.respond.mock.calls[0][0].url).toBe('https://internal/path');
});

test('reads a configured client address header', async () => {
	set_env('APP_ADDRESS_HEADER', 'true-client-ip');
	const loaded = await load_handler({ envPrefix: 'APP_' });

	await loaded.handler(
		new Request('http://localhost/', { headers: { 'true-client-ip': '203.0.113.10' } }),
		loaded.bun_server
	);

	const get_client_address = loaded.respond.mock.calls[0][1].getClientAddress;
	expect(get_client_address()).toBe('203.0.113.10');
});

test('selects a trusted X-Forwarded-For address from the right', async () => {
	set_env('APP_ADDRESS_HEADER', 'X-Forwarded-For');
	set_env('APP_XFF_DEPTH', '2');
	const loaded = await load_handler({ envPrefix: 'APP_' });

	await loaded.handler(
		new Request('http://localhost/', {
			headers: { 'x-forwarded-for': 'spoofed, 203.0.113.10, 10.0.0.2' }
		}),
		loaded.bun_server
	);

	expect(loaded.respond.mock.calls[0][1].getClientAddress()).toBe('203.0.113.10');
});

test('reports absent and too-short forwarded address headers', async () => {
	set_env('APP_ADDRESS_HEADER', 'x-forwarded-for');
	set_env('APP_XFF_DEPTH', '3');
	const loaded = await load_handler({ envPrefix: 'APP_' });

	await loaded.handler(new Request('http://localhost/'), loaded.bun_server);
	let get_client_address = loaded.respond.mock.calls[0][1].getClientAddress;
	expect(() => get_client_address()).toThrow(
		'APP_ADDRESS_HEADER=x-forwarded-for but is absent from request'
	);

	loaded.respond.mockClear();
	await loaded.handler(
		new Request('http://localhost/', { headers: { 'x-forwarded-for': 'client, proxy' } }),
		loaded.bun_server
	);
	get_client_address = loaded.respond.mock.calls[0][1].getClientAddress;
	expect(() => get_client_address()).toThrow('APP_XFF_DEPTH is 3, but only found 2 addresses');
});

test('returns undefined when Bun cannot determine the peer address', async () => {
	const loaded = await load_handler();
	loaded.request_ip.mockReturnValue(null);

	await loaded.handler(new Request('http://localhost/'), loaded.bun_server);

	expect(loaded.respond.mock.calls[0][1].getClientAddress()).toBeUndefined();
});

test('disables timeouts and proxy buffering for event streams', async () => {
	const loaded = await load_handler({
		response: new Response('data: ready\n\n', {
			headers: { 'content-type': 'text/event-stream; charset=utf-8' }
		})
	});
	const request = new Request('http://localhost/events');

	const response = await loaded.handler(request, loaded.bun_server);

	expect(loaded.timeout).toHaveBeenCalledWith(request, 0);
	expect(response.headers.get('x-accel-buffering')).toBe('no');
});

test('leaves ordinary responses and their timeouts unchanged', async () => {
	const loaded = await load_handler({ response: new Response('ok') });

	const response = await loaded.handler(new Request('http://localhost/'), loaded.bun_server);

	expect(loaded.timeout).not.toHaveBeenCalled();
	expect(response.headers.has('x-accel-buffering')).toBe(false);
});

async function load_handler({
	origin,
	envPrefix = '',
	response = new Response('ok'),
	init = mock(async (_options: any) => {})
}: {
	origin?: string;
	envPrefix?: string;
	response?: Response;
	init?: Mock<(options: any) => Promise<void>>;
} = {}) {
	const stream = new ReadableStream();
	const asset = { stream: mock(() => stream) };
	const respond = mock(async (_request: Request, _options: any) => response);

	class Server {
		init = init;
		respond = respond;
	}

	const routes = { '/static.txt': { GET: new Response('static') } };
	mock_handoff({ server: new Server(), origin, env_prefix: envPrefix });
	await mock_env();
	mock.module('../src/assets.js', () => ({
		routes,
		serve_static: (_request: Request, url: URL) =>
			url.pathname === '/static.txt' ? new Response('static') : undefined,
		server_assets: new Map([['asset.txt', asset]])
	}));

	const request_ip = mock((_request: Request): any => ({
		address: '127.0.0.1',
		port: 5000,
		family: 'IPv4'
	}));
	const timeout = mock((_request: Request, _seconds: number) => {});
	const bun_server = { requestIP: request_ip, timeout } as any;
	const specifier = `../src/handler.js?instance=${++instance}`;
	const module = (await import(specifier)) as typeof import('../src/handler.js');

	return {
		handler: module.handler,
		module,
		routes,
		stream,
		init,
		respond,
		request_ip,
		timeout,
		bun_server
	};
}

function set_env(name: string, value: string) {
	environment.add(name);
	process.env[name] = value;
}

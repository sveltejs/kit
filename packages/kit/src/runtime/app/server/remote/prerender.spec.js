/** @import { RequestEvent } from '@sveltejs/kit' */
/** @import { RequestState } from 'types' */
import { once } from 'node:events';
import { createServer } from 'node:http';
import { expect, test, vi } from 'vitest';
import { HandledHttpError, ValidationError } from '@sveltejs/kit/internal';
import { init_transport, stringify } from '#app/internal/transport';

init_transport({});

const native_fetch = globalThis.fetch;
const store = vi.hoisted(() => ({ current: /** @type {any} */ (null) }));

vi.mock(import('@sveltejs/kit/internal/server'), async (actualPromise) => {
	const actual = await actualPromise();
	return {
		...actual,
		get_request_store: () => store.current
	};
});

vi.stubGlobal('__SVELTEKIT_DEV__', false);
vi.stubGlobal('__SVELTEKIT_ADAPTER_READS_PUBLIC_FILES__', true);

const { handle_error_and_jsonify } = await import('../../../server/errors.js');
const { set_hooks, set_manifest, set_read_implementation } =
	await import('../../../server/internal.js');
const { prerender } = await import('./prerender.js');

/**
 * Creates a prerender function whose self-fetch of the prerendered response
 * resolves as specified, mimicking the production SSR path
 * @param {(...args: Parameters<typeof fetch>) => Response | Promise<Response>} fetch_impl
 */
function setup(fetch_impl) {
	const fn = vi.fn(() => 'from function');
	const wrapper = prerender(fn);
	/** @type {any} */ (wrapper).__.id = 'hash/fn';

	store.current = {
		event: /** @type {RequestEvent} */ (
			/** @type {unknown} */ ({
				request: { url: 'http://localhost/' },
				isRemoteRequest: false,
				cookies: {}
			})
		),
		state: /** @type {RequestState} */ (
			/** @type {unknown} */ ({
				remote: {},
				prerendering: undefined,
				is_in_remote_query: false
			})
		)
	};

	vi.stubGlobal('fetch', vi.fn(fetch_impl));

	return { fn, wrapper };
}

test('reads the prerendered response through the adapter instead of fetching it', async ({
	onTestFinished
}) => {
	onTestFinished(() => set_manifest(/** @type {any} */ ({ prerendered_routes: new Set() })));

	const { fn, wrapper } = setup(() => new Response(null, { status: 500 }));
	const file = '_app/remote/hash/fn';

	set_manifest(/** @type {any} */ ({ prerendered_routes: new Set([`/${file}`]) }));
	set_read_implementation((path) =>
		path === file
			? new Response(JSON.stringify({ type: 'result', data: stringify({ _: 'from disk' }) })).body
			: null
	);

	expect(await wrapper()).toBe('from disk');
	expect(fetch).not.toHaveBeenCalled();
	expect(fn).not.toHaveBeenCalled();
});

test('fetches the prerendered response when the adapter cannot read it', async ({
	onTestFinished
}) => {
	onTestFinished(() => {
		set_manifest(/** @type {any} */ ({ prerendered_routes: new Set() }));
		vi.stubGlobal('__SVELTEKIT_ADAPTER_READS_PUBLIC_FILES__', true);
	});

	const { wrapper } = setup(
		() => new Response(JSON.stringify({ type: 'result', data: stringify({ _: 'fetched' }) }))
	);
	const read = vi.fn(() => null);

	vi.stubGlobal('__SVELTEKIT_ADAPTER_READS_PUBLIC_FILES__', false);
	set_manifest(/** @type {any} */ ({ prerendered_routes: new Set(['/_app/remote/hash/fn']) }));
	set_read_implementation(read);

	expect(await wrapper()).toBe('fetched');
	expect(read).not.toHaveBeenCalled();
});

test('propagates an error response instead of running the function', async () => {
	const { fn, wrapper } = setup(
		() =>
			new Response(JSON.stringify({ type: 'error', error: { status: 418, message: 'teapot' } }), {
				status: 200
			})
	);

	const rejection = await wrapper().catch((e) => e);

	expect(rejection).toBeInstanceOf(HandledHttpError);
	expect(rejection.status).toBe(418);
	expect(rejection.body).toEqual({ status: 418, message: 'teapot' });
	expect(fn).not.toHaveBeenCalled();

	const handleError = vi.fn();
	set_hooks(/** @type {any} */ ({ handleError }));

	const transformed = await handle_error_and_jsonify(
		store.current.event,
		store.current.state,
		rejection
	);

	expect(transformed).toBe(rejection.body);
	expect(handleError).not.toHaveBeenCalled();
});

test('passes validation errors to handleError without exposing issues by default', async () => {
	setup(() => new Response());
	const issues = [{ message: 'Expected a string' }];
	const handleError = vi.fn();
	set_hooks(/** @type {any} */ ({ handleError }));

	const transformed = await handle_error_and_jsonify(
		store.current.event,
		store.current.state,
		new ValidationError(issues)
	);

	expect(handleError).toHaveBeenCalledWith({
		kind: 'validation',
		error: { status: 400, message: 'Bad Request' },
		issues,
		remote: undefined,
		event: store.current.event
	});
	expect(transformed).toEqual({ status: 400, message: 'Bad Request' });
});

test('parses a prerendered result without running the function', async () => {
	const { fn, wrapper } = setup(
		() =>
			new Response(JSON.stringify({ type: 'result', data: stringify({ _: 'prerendered' }) }), {
				status: 200
			})
	);

	await expect(wrapper()).resolves.toBe('prerendered');
	expect(fn).not.toHaveBeenCalled();
});

test('falls back to the function when the fetch rejects', async () => {
	const { fn, wrapper } = setup(() => Promise.reject(new Error('connection refused')));

	await expect(wrapper()).resolves.toBe('from function');
	expect(fn).toHaveBeenCalledOnce();
});

test('falls back to the function on a non-ok response', async () => {
	const { fn, wrapper } = setup(() => new Response('not found', { status: 404 }));

	await expect(wrapper()).resolves.toBe('from function');
	expect(fn).toHaveBeenCalledOnce();
});

test('falls back to the function without following redirects', async ({ onTestFinished }) => {
	/** @type {Array<string | undefined>} */
	const requests = [];
	const server = createServer((request, response) => {
		requests.push(request.url);

		if (request.url === '/_app/remote/hash/fn') {
			response.writeHead(302, { location: '/internal' });
		}

		response.end('private data');
	});
	onTestFinished(() => server[Symbol.asyncDispose]());

	server.listen(0, '127.0.0.1');
	await once(server, 'listening');
	const { port } = /** @type {import('node:net').AddressInfo} */ (server.address());

	const { fn, wrapper } = setup(native_fetch);
	// Model a spoofed origin whose prerendered response redirects to an internal resource.
	store.current.event.request.url = `http://127.0.0.1:${port}/`;

	await expect(wrapper()).resolves.toBe('from function');
	expect(fn).toHaveBeenCalledOnce();
	expect(requests).toEqual(['/_app/remote/hash/fn']);
});

test('falls back to the function on a non-JSON response', async () => {
	const { fn, wrapper } = setup(() => new Response('<html></html>', { status: 200 }));

	await expect(wrapper()).resolves.toBe('from function');
	expect(fn).toHaveBeenCalledOnce();
});

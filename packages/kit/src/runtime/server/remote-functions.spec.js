import { beforeAll, expect, test, vi } from 'vitest';
import { init_transport, parse } from '#app/internal/transport';
import { get_request_store } from '@sveltejs/kit/internal/server';

vi.mock('#app/env/server', () => ({ prerendering: false }));

const decoder = new TextDecoder();

/** @type {typeof import('./remote-functions.js').create_live_query_response} */
let create_live_query_response;
/** @type {typeof import('./remote-functions.js').handle_remote_call} */
let handle_remote_call;
/** @type {typeof import('./internal.js').set_hooks} */
let set_hooks;
/** @type {typeof import('./internal.js').set_manifest} */
let set_manifest;

beforeAll(async () => {
	vi.stubGlobal('__SVELTEKIT_DEV__', false);
	init_transport({});
	({ create_live_query_response, handle_remote_call } = await import('./remote-functions.js'));
	({ set_hooks, set_manifest } = await import('./internal.js'));
});

/**
 * @param {(event: import('@sveltejs/kit').RequestEvent) => AsyncGenerator<any>} run
 */
function create_response(run) {
	const event = /** @type {import('@sveltejs/kit').RequestEvent} */ ({
		request: new Request('http://localhost/_app/remote/test?payload=undefined')
	});

	return create_live_query_response(
		event,
		/** @type {import('types').RequestState} */ ({}),
		/** @type {import('types').RemoteQueryLiveInternals} */ (/** @type {unknown} */ ({ run })),
		undefined
	);
}

// https://github.com/sveltejs/kit/issues/16778
test('cancellation ignores a value that arrives after generator.next()', async () => {
	const handle_error = vi.fn(() => ({ message: 'oops' }));
	set_hooks(/** @type {any} */ ({ handleError: handle_error }));
	/** @type {() => void} */
	let resume = () => {};
	const parked = new Promise((resolve) => (resume = () => resolve(undefined)));
	/** @type {() => void} */
	let did_park = () => {};
	const parked_on_next = new Promise((resolve) => (did_park = () => resolve(undefined)));

	const response = create_response(async function* () {
		yield 'initial';
		did_park();
		await parked;
		yield 'late';
	});

	const reader = /** @type {ReadableStream<Uint8Array>} */ (response.body).getReader();
	const first = await reader.read();
	expect(decoder.decode(first.value)).toBe(
		'data: {"type":"result","result":"[\\"initial\\"]"}\n\n'
	);
	const pending = reader.read();
	await parked_on_next;

	await expect(reader.cancel()).resolves.toBeUndefined();
	await expect(pending).resolves.toEqual({ value: undefined, done: true });

	resume();
	await new Promise((resolve) => setTimeout(resolve, 0));

	// enqueueing the late value would throw and route through handleError
	expect(handle_error).not.toHaveBeenCalled();
});

test('cancellation aborts the generator request signal and runs cleanup', async () => {
	const cleaned_up = vi.fn();
	/** @type {() => void} */
	let did_park = () => {};
	const parked_on_next = new Promise((resolve) => (did_park = () => resolve(undefined)));

	const response = create_response(async function* (event) {
		try {
			yield 'initial';
			did_park();
			await new Promise((resolve) => event.request.signal.addEventListener('abort', resolve));
		} finally {
			cleaned_up();
		}
	});

	const reader = /** @type {ReadableStream<Uint8Array>} */ (response.body).getReader();
	const first = await reader.read();
	expect(decoder.decode(first.value)).toBe(
		'data: {"type":"result","result":"[\\"initial\\"]"}\n\n'
	);
	const pending = reader.read();
	await parked_on_next;

	await reader.cancel();
	await expect(pending).resolves.toEqual({ value: undefined, done: true });
	await vi.waitFor(() => expect(cleaned_up).toHaveBeenCalledOnce());
});

// https://github.com/sveltejs/kit/issues/15954
test('nested queries are re-run on each iteration of a live query', async () => {
	const { query } = await import('../app/server/remote/query.js');

	let count = 0;
	const get_count = query(() => ++count);
	const live_count = query.live(async function* () {
		for (let i = 0; i < 3; i += 1) {
			yield await get_count();
		}
	});

	const response = create_live_query_response(
		/** @type {import('@sveltejs/kit').RequestEvent} */ ({
			request: new Request('http://localhost/_app/remote/test?payload=undefined')
		}),
		/** @type {import('types').RequestState} */ (/** @type {unknown} */ ({ remote: {} })),
		/** @type {any} */ (live_count).__,
		undefined
	);

	expect(await response.text()).toBe(
		[1, 2, 3].map((n) => `data: {"type":"result","result":"[${n}]"}\n\n`).join('')
	);
});

test('serializes explicitly ignored requested updates', async () => {
	const command = () => {
		get_request_store().state.remote.ignored = new Set(['hash/query/[-1]']);
		return null;
	};
	Object.assign(command, { __: { type: 'command', name: 'command', fn: command } });
	set_manifest(
		/** @type {any} */ ({
			remotes: {
				hash: () => Promise.resolve({ default: { command } })
			}
		})
	);

	const response = await handle_remote_call(
		/** @type {any} */ ({
			request: new Request('http://localhost/_app/remote/hash/command', {
				method: 'POST',
				body: JSON.stringify({ payload: '', refreshes: ['hash/query/[-1]'] })
			}),
			tracing: { current: { setAttributes: vi.fn() } }
		}),
		/** @type {any} */ ({ remote: { requested: null, ignored: null } }),
		'hash/command'
	);

	const result = await response.json();
	expect(parse(result.data)).toEqual({ _: null, i: ['hash/query/[-1]'] });
});

test.each([[[['hash/query/[-1]']]], [[1]], ['hash/query/[-1]'], [{}]])(
	'command rejects malformed refreshes %j',
	async (refreshes) => {
		const handleError = vi.fn();
		set_hooks(/** @type {any} */ ({ handleError }));
		const command = vi.fn(() => null);
		Object.assign(command, { __: { type: 'command', name: 'command', fn: command } });
		set_manifest(
			/** @type {any} */ ({ remotes: { hash: () => Promise.resolve({ default: { command } }) } })
		);

		const response = await handle_remote_call(
			/** @type {any} */ ({
				request: new Request('http://localhost/_app/remote/hash/command', {
					method: 'POST',
					body: JSON.stringify({ payload: '', refreshes })
				}),
				tracing: { current: { setAttributes: vi.fn() } }
			}),
			/** @type {any} */ ({ remote: { requested: null, ignored: null } }),
			'hash/command'
		);

		expect(await response.json()).toEqual({
			type: 'error',
			error: { status: 400, message: 'Bad Request' }
		});
		expect(command).not.toHaveBeenCalled();
		expect(handleError).toHaveBeenCalledWith(expect.objectContaining({ kind: 'framework' }));
	}
);

test.each([
	{ type: 'query_live', method: 'POST', status: 405, body: 'Method Not Allowed' },
	{ type: 'query_batch', method: 'GET', status: 405, body: 'Method Not Allowed' },
	{ type: 'form', method: 'GET', status: 405, body: 'Method Not Allowed' },
	{ type: 'form', method: 'POST', status: 415, body: 'Unsupported Media Type' }
])(
	'remote $type $method protocol errors retain their status and payload',
	async ({ type, method, status, body }) => {
		const handleError = vi.fn();
		set_hooks(/** @type {any} */ ({ handleError }));
		const fn = Object.assign(() => {}, { __: { type, name: 'fn' } });
		set_manifest(
			/** @type {any} */ ({ remotes: { hash: () => Promise.resolve({ default: { fn } }) } })
		);
		const response = await handle_remote_call(
			/** @type {any} */ ({
				request: new Request('http://localhost/_app/remote/hash/fn', {
					method,
					headers: { 'content-type': 'application/json' }
				}),
				tracing: { current: { setAttributes: vi.fn() } }
			}),
			/** @type {any} */ ({ remote: {} }),
			'hash/fn'
		);
		// Remote calls carry errors in a 200 response; the payload retains the original status.
		expect(response.status).toBe(200);
		expect(await response.json()).toEqual({ type: 'error', error: { status, message: body } });
		expect(handleError).toHaveBeenCalledWith(
			expect.objectContaining({
				kind: 'framework',
				error: { status, message: body }
			})
		);
	}
);

test.each([
	{ type: 'command', url: '', body: JSON.stringify({ payload: JSON.stringify({ name: 'a' }) }) },
	{ type: 'command', url: '', body: 'not json' },
	{ type: 'query_batch', url: '', body: 'not json' },
	{ type: 'query', url: '?payload=[{"name":1},"a"]', body: undefined }
])('remote $type rejects a malformed argument as 400 Bad Request', async ({ type, url, body }) => {
	const handleError = vi.fn();
	set_hooks(/** @type {any} */ ({ handleError }));
	const fn = Object.assign(() => {}, { __: { type, name: 'fn' } });
	set_manifest(
		/** @type {any} */ ({ remotes: { hash: () => Promise.resolve({ default: { fn } }) } })
	);
	const response = await handle_remote_call(
		/** @type {any} */ ({
			request: new Request(`http://localhost/_app/remote/hash/fn${url}`, {
				method: body === undefined ? 'GET' : 'POST',
				body
			}),
			tracing: { current: { setAttributes: vi.fn() } }
		}),
		/** @type {any} */ ({ remote: {} }),
		'hash/fn'
	);
	expect(await response.json()).toEqual({
		type: 'error',
		error: { status: 400, message: 'Bad Request' }
	});
	expect(handleError).toHaveBeenCalledWith(expect.objectContaining({ kind: 'framework' }));
});

test('validation error passes remote info to handleError', async () => {
	const { ValidationError } = await import('@sveltejs/kit/internal');
	const handleError = vi.fn();
	set_hooks(/** @type {any} */ ({ handleError }));
	const issues = [{ message: 'Expected string' }];
	const fn = Object.assign(
		() => {
			throw new ValidationError(issues, { name: 'myFn', file: 'src/routes/foo.remote.js' });
		},
		{ __: { type: 'command', name: 'myFn', file: 'src/routes/foo.remote.js' } }
	);
	set_manifest(
		/** @type {any} */ ({ remotes: { hash: () => Promise.resolve({ default: { myFn: fn } }) } })
	);
	const response = await handle_remote_call(
		/** @type {any} */ ({
			request: new Request('http://localhost/_app/remote/hash/myFn', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ payload: '' })
			}),
			tracing: { current: { setAttributes: vi.fn() } }
		}),
		/** @type {any} */ ({ remote: {} }),
		'hash/myFn'
	);
	expect(response.status).toBe(200);
	expect(handleError).toHaveBeenCalledWith(
		expect.objectContaining({
			kind: 'validation',
			issues,
			remote: { name: 'myFn', file: 'src/routes/foo.remote.js' }
		})
	);
});

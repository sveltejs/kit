/** @import { CloudflareWorkersModule, Span as CfSpan } from '@cloudflare/workers-types/experimental/index.js'; */
import { AsyncLocalStorage } from 'node:async_hooks';
import process from 'node:process';
import { BINDINGS_ENV_KEY } from '../utils.js';

const als = new AsyncLocalStorage();

const proxy = globalThis.__sveltekit_cloudflare_platform;

/**
 * A binding that can be passed around outside workerd, such as `drizzle(env.DB)`, but throws when used
 * @param {string} name
 * @returns {unknown}
 */
function placeholder(name) {
	/**
	 * @param {string | symbol} property
	 * @returns {never}
	 */
	const fail = (property) => {
		throw new Error(
			`Cannot access \`${String(property)}\` on the \`${name}\` binding outside the Workers runtime. Only text, JSON and secret bindings are available while SvelteKit analyses and prerenders your app`
		);
	};

	return new Proxy(
		{},
		{
			get(_, property) {
				// logging and awaiting the placeholder read these
				if (typeof property === 'symbol' || property === 'then') return undefined;
				return fail(property);
			},
			set: (_, property) => fail(property),
			has: (_, property) => fail(property)
		}
	);
}

/** @returns {Record<string, unknown>} */
function create_build_env() {
	/** @type {import('../utils.js').SerializedBindings} */
	const bindings = JSON.parse(process.env[BINDINGS_ENV_KEY] ?? '{}');

	/** @type {Record<string, unknown>} */
	const env = {};

	for (const [name, binding] of Object.entries(bindings)) {
		if (binding.type === 'text' || binding.type === 'json') {
			env[name] = binding.value;
		} else if (binding.type === 'secret') {
			Object.defineProperty(env, name, {
				get: () => process.env[name],
				enumerable: true,
				configurable: true
			});
		} else {
			env[name] = placeholder(name);
		}
	}

	return env;
}

// the platform proxy only exists during dev
const default_env = proxy?.env ?? create_build_env();

/** @returns {object} */
function get_current_env() {
	return als.getStore() ?? default_env;
}

/** @typedef {typeof CloudflareWorkersModule} Module */

export const env = new Proxy(
	{},
	{
		get: (_, prop) => Reflect.get(get_current_env(), prop),
		set: (_, prop, value) => Reflect.set(get_current_env(), prop, value),
		has: (_, prop) => Reflect.has(get_current_env(), prop),
		ownKeys: () => Reflect.ownKeys(get_current_env()),
		deleteProperty: (_, prop) => Reflect.deleteProperty(get_current_env(), prop),
		defineProperty: (_, prop, attr) => Reflect.defineProperty(get_current_env(), prop, attr),
		getOwnPropertyDescriptor: (_, prop) => Reflect.getOwnPropertyDescriptor(get_current_env(), prop)
	}
);

/** @type {Module['withEnv']} */
export function withEnv(newEnv, fn) {
	if (!proxy) {
		throw new Error(`Cannot access cloudflare:workers in a prerenderable route`);
	}
	return als.run(newEnv, fn);
}
/** @type {Module['withEnvAndExports']} */
export function withEnvAndExports(newEnv, _, fn) {
	if (!proxy) {
		throw new Error(`Cannot access cloudflare:workers in a prerenderable route`);
	}
	return als.run(newEnv, fn);
}

// no-ops
export const exports = new Proxy(
	{},
	{
		get() {
			throw new Error('exports is not available in dev mode');
		},
		has() {
			throw new Error('exports is not available in dev mode');
		}
	}
);
/** @type {Module['waitUntil']} */
export function waitUntil() {}
/** @type {Module['cache']} */
export const cache = {
	purge() {
		return Promise.resolve({ success: true, errors: [] });
	},
	invalidate() {
		return Promise.resolve({ success: true, errors: [] });
	}
};

/** @implements {CfSpan}  */
class Span {
	get isTraced() {
		return false;
	}
	setAttribute() {
		return this;
	}
	setAttributes() {
		return this;
	}
	setStatus() {
		return this;
	}
	updateName() {
		return this;
	}
	addLink() {
		return this;
	}
	addLinks() {
		return this;
	}
	end() {}
	recordException() {}
	spanContext() {
		return { traceId: '', spanId: '', traceFlags: 0 };
	}
}

/** @type {Module['tracing']} */
export const tracing = {
	enterSpan(_, callback, ...args) {
		return callback(new Span(), ...args);
	},
	startActiveSpan(_, callback, ...args) {
		return callback(new Span(), ...args);
	},
	startSpan(_) {
		return new Span();
	},
	getActiveSpan() {},
	Span,
	withActiveSpan(_, callback, ...args) {
		return callback(...args);
	}
};

// inert, so that code which extends them can be imported
export class DurableObject {}
export class WorkerEntrypoint {}
export class WorkflowEntrypoint {}
export class RpcTarget {}
export class RpcPromise {}
export class RpcProperty {}
export class ServiceStub {}
export class RpcStub {}

/** @type {Module['withExports']} */
export function withExports(_, fn) {
	if (!proxy) {
		throw new Error(`Cannot access cloudflare:workers in a prerenderable route`);
	}
	return fn();
}

export function abortIsolate() {
	throw new Error('Cannot use abortIsolate outside the Workers runtime');
}

export function restore() {
	throw new Error('Cannot use restore outside the Workers runtime');
}

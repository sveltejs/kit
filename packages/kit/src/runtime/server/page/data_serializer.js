/** @import { JavaScriptTag } from 'devalue' */
import * as devalue from 'devalue';
import { compact } from '../../../utils/array.js';
import { create_async_iterator } from '../../../utils/streaming.js';
import { serialize_uses, throw_devalue_error } from '../utils.js';
import { handle_error_and_jsonify } from '../errors.js';
import { encoders, is_devalue_5, replacer as transport_replacer } from '#app/internal/transport';
import { capture_error } from '../../../messages/internal/server.js';
import * as e from '../../../messages/server-errors.js';

/**
 * If the serialized data contains promises, `chunks` will be an
 * async iterable containing their resolutions
 * @param {import('@sveltejs/kit').RequestEvent} event
 * @param {import('types').RequestState} state
 * @returns {import('./types.js').ServerDataSerializer}
 */
export function server_data_serializer(event, state) {
	let promise_id = 1;
	let max_nodes = -1;

	const iterator = create_async_iterator();
	const global = __SVELTEKIT_GLOBAL_NAME__;

	/** @type {(js: JavaScriptTag, id: number) => any} */
	const defer = is_devalue_5 ? (_, id) => `defer(${id})` : (js, id) => js`defer(${id})`;

	/** @param {number} index */
	function get_replacer(index) {
		/**
		 * @param {any} thing
		 * @param {JavaScriptTag} js
		 */
		return function replacer(thing, js) {
			if (typeof thing?.then === 'function') {
				const id = promise_id++;

				// without this, promises inside a library's promise can be sent before it and get lost
				const promise = Promise.resolve(thing)
					.then(/** @param {any} data */ (data) => ({ data }))
					.catch(
						/** @param {any} error */ async (error) => ({
							error: await handle_error_and_jsonify(event, state, error)
						})
					)
					.then(
						/**
						 * @param {{ data?: any; error?: any }} result
						 */
						async ({ data, error }) => {
							let str;
							try {
								str = devalue.uneval(error ? [, error] : [data], replacer);
							} catch (serialization_error) {
								error = await handle_error_and_jsonify(
									event,
									state,
									capture_error(() =>
										e.load_promise_not_serializable(
											{ id: /** @type {string} */ (event.route.id) },
											{ cause: serialization_error }
										)
									)
								);
								str = devalue.uneval([, error], replacer);
							}

							return {
								index,
								str: `${global}.resolve(${id}, (app, defer) => ${str})`
							};
						}
					);

				iterator.add(promise);

				return defer(js, id);
			}

			return transport_replacer(thing, js);
		};
	}

	const strings = /** @type {string[]} */ ([]);

	return {
		set_max_nodes(i) {
			max_nodes = i;
		},

		add_node(i, node) {
			try {
				if (!node) {
					strings[i] = 'null';
					return;
				}

				/** @type {any} */
				const payload = { type: 'data', data: node.data, uses: serialize_uses(node) };
				if (node.slash) payload.slash = node.slash;

				strings[i] = devalue.uneval(payload, get_replacer(i));
			} catch (/** @type {any} */ error) {
				error.path = error.path.slice(1);
				throw_devalue_error(event, error);
			}
		},

		get_data(csp) {
			const open = `<script${csp.script_needs_nonce ? ` nonce="${csp.nonce}"` : ''}>`;
			const close = `</script>\n`;

			return {
				data: `[${compact(max_nodes > -1 ? strings.slice(0, max_nodes) : strings).join(',')}]`,
				chunks:
					promise_id > 1
						? iterator.iterate(({ index, str }) => {
								if (max_nodes > -1 && index >= max_nodes) {
									return '';
								}

								return open + str + close;
							})
						: null
			};
		}
	};
}

/**
 * If the serialized data contains promises, `chunks` will be an
 * async iterable containing their resolutions
 * @param {import('@sveltejs/kit').RequestEvent} event
 * @param {import('types').RequestState} state
 * @returns {import('./types.js').ServerDataSerializerJson}
 */
export function server_data_serializer_json(event, state) {
	let promise_id = 1;

	const iterator = create_async_iterator();

	const reducers = {
		...encoders,
		/** @param {any} thing */
		Promise: (thing) => {
			if (typeof thing?.then !== 'function') {
				return;
			}

			const id = promise_id++;

			/** @type {'data' | 'error'} */
			let key = 'data';

			// without this, promises inside a library's promise can be sent before it and get lost
			const promise = Promise.resolve(thing)
				.catch(
					/** @param {any} error */ async (error) => {
						key = 'error';
						return handle_error_and_jsonify(event, state, error);
					}
				)
				.then(
					/** @param {any} value */
					async (value) => {
						let str;
						try {
							str = devalue.stringify(value, reducers);
						} catch (serialization_error) {
							const error = await handle_error_and_jsonify(
								event,
								state,
								capture_error(() =>
									e.load_promise_not_serializable(
										{ id: /** @type {string} */ (event.route.id) },
										{ cause: serialization_error }
									)
								)
							);

							key = 'error';
							str = devalue.stringify(error, reducers);
						}

						return `{"type":"chunk","id":${id},"${key}":${str}}\n`;
					}
				);

			iterator.add(promise);

			return id;
		}
	};

	const strings = /** @type {string[]} */ ([]);

	return {
		add_node(i, node) {
			try {
				if (!node) {
					strings[i] = 'null';
					return;
				}

				if (node.type === 'error' || node.type === 'skip') {
					strings[i] = JSON.stringify(node);
					return;
				}

				strings[i] =
					`{"type":"data","data":${devalue.stringify(node.data, reducers)},"uses":${JSON.stringify(
						serialize_uses(node)
					)}${node.slash ? `,"slash":${JSON.stringify(node.slash)}` : ''}}`;
			} catch (/** @type {any} */ error) {
				error.path = 'data' + error.path;
				throw_devalue_error(event, error);
			}
		},

		get_data() {
			return {
				data: `{"type":"data","nodes":[${strings.join(',')}]}\n`,
				chunks: promise_id > 1 ? iterator.iterate() : null
			};
		}
	};
}

/**
 * Whether `value` only contains JSON-like data, in which case serializing it has no side effects
 * @param {any} value
 * @param {Set<object>} [seen]
 * @returns {boolean}
 */
export function is_plain_data(value, seen = new Set()) {
	if (typeof value === 'function' || typeof value === 'symbol') return false;
	if (typeof value !== 'object' || value === null || seen.has(value)) return true;
	if ('then' in value) return false;

	seen.add(value);

	if (Array.isArray(value)) {
		for (let i = 0; i < value.length; i += 1) {
			// a sparse array can be very long, so leave it to the serializer
			if (!(i in value) || !is_plain_data(value[i], seen)) return false;
		}

		return true;
	}

	const proto = Object.getPrototypeOf(value);
	if (proto !== Object.prototype && proto !== null) return value instanceof Date;

	if (Object.getOwnPropertySymbols(value).length > 0) return false;

	return Object.keys(value).every((key) => {
		// don't run getters, a `transport` encoder may handle this object without reading them
		const { get, value: item } = /** @type {PropertyDescriptor} */ (
			Object.getOwnPropertyDescriptor(value, key)
		);
		return key !== '__proto__' && !get && is_plain_data(item, seen);
	});
}

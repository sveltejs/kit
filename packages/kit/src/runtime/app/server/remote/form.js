/** @import { RemoteFormInput, RemoteForm, RemoteFormInvalidField } from '$app/server' */
/** @import { InternalRemoteFormIssue, MaybePromise, HasNonOptionalBoolean, RemoteFormInternals } from 'types' */
/** @import { StandardSchemaV1 } from '@standard-schema/spec' */
import { get_request_store } from '@sveltejs/kit/internal/server';
import {
	create_field_proxy,
	split_path,
	deep_set,
	normalize_issue,
	flatten_issues,
	parse_form_key,
	group_formdata,
	coerce_form_value
} from '../../../form-utils.js';
import { get_cache, get_implicit_lookup, run_remote_function } from './shared.js';
import { ActionFailure, ValidationError } from '@sveltejs/kit/internal';
import { DEV } from 'esm-env';
import * as e from '../../../../messages/server-errors.js';

/**
 * Creates a form object that can be spread onto a `<form>` element.
 *
 * See [Remote functions](https://svelte.dev/docs/kit/remote-functions#form) for full documentation.
 *
 * @template Output
 * @overload
 * @param {() => MaybePromise<Output>} fn
 * @returns {RemoteForm<void, Output>}
 * @since 2.27
 */
/**
 * Creates a form object that can be spread onto a `<form>` element.
 *
 * See [Remote functions](https://svelte.dev/docs/kit/remote-functions#form) for full documentation.
 *
 * @template {RemoteFormInput} Input
 * @template Output
 * @overload
 * @param {'unchecked'} validate
 * @param {(data: Input, issue: RemoteFormInvalidField<Input>) => MaybePromise<Output>} fn
 * @returns {RemoteForm<Input, Output>}
 * @since 2.27
 */
/**
 * Creates a form object that can be spread onto a `<form>` element.
 *
 * See [Remote functions](https://svelte.dev/docs/kit/remote-functions#form) for full documentation.
 *
 * @template {StandardSchemaV1<RemoteFormInput, Record<string, any>>} Schema
 * @template Output
 * @overload
 * @param {true extends HasNonOptionalBoolean<StandardSchemaV1.InferInput<Schema>> ? 'Error: Boolean fields in form schemas that accept false must be optional (e.g. `v.optional(v.boolean(), false)`) because checkbox inputs do not send a false value when unchecked.' : Schema} validate
 * @param {(data: StandardSchemaV1.InferOutput<Schema>, issue: RemoteFormInvalidField<StandardSchemaV1.InferInput<Schema>>) => MaybePromise<Output>} fn
 * @returns {RemoteForm<StandardSchemaV1.InferInput<Schema>, Output>}
 * @since 2.27
 */
/**
 * @template {RemoteFormInput} Input
 * @template Output
 * @param {any} validate_or_fn
 * @param {(data_or_issue: any, issue?: any) => MaybePromise<Output>} [maybe_fn]
 * @returns {RemoteForm<Input, Output>}
 * @since 2.27
 */
/*@__NO_SIDE_EFFECTS__*/
// @ts-ignore we don't want to prefix `fn` with an underscore, as that will be user-visible
export function form(validate_or_fn, maybe_fn) {
	/** @type {any} */
	const fn = maybe_fn ?? validate_or_fn;

	/** @type {StandardSchemaV1 | null} */
	const schema =
		!maybe_fn || validate_or_fn === 'unchecked' ? null : /** @type {any} */ (validate_or_fn);

	/**
	 * @param {string | number | boolean} [key]
	 */
	function create_instance(key) {
		const instance = /** @type {RemoteForm<Input, Output>} */ ({});

		instance.method = 'POST';

		Object.defineProperty(instance, 'enhance', {
			value: () => {
				return { action: instance.action, method: instance.method };
			}
		});

		/** @type {RemoteFormInternals} */
		const __ = {
			type: 'form',
			name: '',
			id: '',
			fn: async (data, meta, form_data) => {
				const output =
					/** @type {{ submission: true, input?: Record<string, any>, issues?: InternalRemoteFormIssue[], result: Output }} */ ({});

				// make it possible to differentiate between user submission and programmatic `field.set(...)` updates
				output.submission = true;

				const { event, state } = get_request_store();
				const validated = await schema?.['~standard'].validate(data);

				if (meta.validate_only) {
					return validated?.issues?.map((issue) => normalize_issue(issue, true)) ?? [];
				}

				if (validated?.issues !== undefined) {
					handle_issues(output, validated.issues, form_data, __.id);
				} else {
					if (validated !== undefined) {
						data = validated.value;
					}

					const issue = create_issues();

					try {
						output.result = await run_remote_function(
							event,
							state,
							true,
							() => data,
							(data) => (!maybe_fn ? fn() : fn(data, issue))
						);

						if (DEV && output.result instanceof ActionFailure) {
							e.remote_form_fail();
						}
					} catch (error) {
						if (error instanceof ValidationError) {
							handle_issues(output, error.issues, form_data, __.id);
						} else if (DEV && error instanceof ActionFailure) {
							e.remote_form_fail(undefined, { cause: error });
						} else {
							throw error;
						}
					}
				}

				// We don't need to care about args or deduplicating calls, because uneval results are only relevant in full page reloads
				// where only one form submission is active at the same time
				if (!event.isRemoteRequest) {
					const cache = get_cache(__, state);
					cache[''] ??= output;

					// register under the client-side action id so the output is serialized
					// into the page, allowing the hydrated client to restore `result`/`issues`/`input`
					get_implicit_lookup(__, state)[__.key ? `${__.id}/${__.key}` : __.id] = () => cache[''];
				}

				return output;
			}
		};

		Object.defineProperty(instance, '__', { value: __ });

		Object.defineProperty(instance, 'action', {
			get: () => {
				const { event, state } = get_request_store();
				const search = new URLSearchParams(state.prerendering ? '' : event.url.search);
				search.delete('/remote');

				const query = search.toString();
				const action_id = __.key ? `${__.id}/${encodeURIComponent(__.key)}` : __.id;

				return `?${query ? `${query}&` : ''}/remote=${action_id}`;
			},
			enumerable: true
		});

		Object.defineProperty(instance, 'fields', {
			get() {
				// the form instance is created once per module and shared across requests,
				// so the current request's state has to be resolved at access time
				return create_field_proxy({
					form_id: __.id,
					get: () => get_cache(__, get_request_store().state)?.['']?.input ?? {},
					set: (path, value) => {
						const cache = get_cache(__, get_request_store().state);
						const entry = cache[''];

						if (entry?.submission) {
							// don't override a submission
							return;
						}

						if (path.length === 0) {
							(cache[''] ??= {}).input = value;
							return;
						}

						const input = entry?.input ?? {};
						deep_set(input, path.map(String), value);
						(cache[''] ??= {}).input = input;
					},
					get_issues: () =>
						flatten_issues(get_cache(__, get_request_store().state)?.['']?.issues ?? []),
					get_touched: () => ({}),
					get_dirty: () => ({})
				});
			}
		});

		Object.defineProperty(instance, 'result', {
			get() {
				try {
					return get_cache(__, get_request_store().state)?.['']?.result;
				} catch {
					return undefined;
				}
			}
		});

		// On the server, pending is always 0
		Object.defineProperty(instance, 'pending', {
			get: () => 0
		});

		Object.defineProperty(instance, 'submitted', {
			get: () => false
		});

		Object.defineProperty(instance, 'preflight', {
			// preflight is a noop on the server
			value: () => instance
		});

		Object.defineProperty(instance, 'validate', {
			value: () => {
				e.server_api_unavailable({ name: 'form.validate()' });
			}
		});

		Object.defineProperty(instance, 'submit', {
			value: () => {
				e.server_api_unavailable({ name: 'form.submit()' });
			}
		});

		Object.defineProperty(instance, 'element', {
			get: () => null
		});

		if (key == undefined) {
			Object.defineProperty(instance, 'for', {
				/** @type {RemoteForm<any, any>['for']} */
				value: (key) => {
					const { state } = get_request_store();
					const cache_key = __.id + '|' + JSON.stringify(key);
					/** @type {RemoteForm<Input, Output> & { __: RemoteFormInternals }} */
					let instance = (state.remote.forms ??= new Map()).get(cache_key);

					if (!instance) {
						instance = /** @type {RemoteForm<Input, Output> & { __: RemoteFormInternals }} */ (
							create_instance(key)
						);
						instance.__.id = __.id;
						instance.__.key = JSON.stringify(key);
						instance.__.name = __.name;

						state.remote.forms.set(cache_key, instance);
					}

					return instance;
				}
			});
		}

		return instance;
	}

	return create_instance();
}

/**
 * @param {{ issues?: InternalRemoteFormIssue[], input?: Record<string, any>, result: any }} output
 * @param {readonly StandardSchemaV1.Issue[]} issues
 * @param {FormData | null} form_data - null if the form is progressively enhanced
 * @param {string} form_id - hash/name of the form
 */
function handle_issues(output, issues, form_data, form_id) {
	output.issues = issues.map((issue) => normalize_issue(issue, true));

	// if it was a progressively-enhanced submission, we don't need
	// to return the input — it's already there
	if (form_data) {
		output.input = {};

		for (const [field_name, entries] of group_formdata(form_data)) {
			const field = parse_form_key(form_id, field_name);
			const path = split_path(field.name);

			// redact sensitive fields
			if (path.some((part) => part.startsWith('_'))) continue;

			const values = entries.filter((value) => typeof value === 'string');
			const value = field.is_array ? values : values[0];

			deep_set(
				/** @type {Record<string, any>} */ (output.input),
				path,
				// an emptied number input stays empty, rather than showing its `.as(...)` default
				value === '' ? value : coerce_form_value(field.type, value)
			);
		}
	}
}

/**
 * Creates an invalid function that can be used to imperatively mark form fields as invalid
 * @returns {RemoteFormInvalidField<any>}
 */
function create_issues() {
	return /** @type {RemoteFormInvalidField<any>} */ (
		new Proxy(
			/** @param {string} message */
			(message) => {
				return create_issue(message);
			},
			{
				get(target, prop) {
					if (typeof prop === 'symbol') return /** @type {any} */ (target)[prop];

					return create_issue_proxy(prop, []);
				}
			}
		)
	);

	/**
	 * @param {string} message
	 * @param {(string | number)[]} path
	 * @returns {StandardSchemaV1.Issue}
	 */
	function create_issue(message, path = []) {
		return {
			message,
			path
		};
	}

	/**
	 * Creates a proxy that builds up a path and returns a function to create an issue
	 * @param {string | number} key
	 * @param {(string | number)[]} path
	 */
	function create_issue_proxy(key, path) {
		const new_path = [...path, key];

		/**
		 * @param {string} message
		 * @returns {StandardSchemaV1.Issue}
		 */
		const issue_func = (message) => create_issue(message, new_path);

		return new Proxy(issue_func, {
			get(target, prop) {
				if (typeof prop === 'symbol') return /** @type {any} */ (target)[prop];

				// Handle array access like invalid.items[0]
				if (/^\d+$/.test(prop)) {
					return create_issue_proxy(parseInt(prop, 10), new_path);
				}

				// Handle property access like invalid.field.nested
				return create_issue_proxy(prop, new_path);
			}
		});
	}
}

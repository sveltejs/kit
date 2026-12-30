/** @import { InternalRequestOptions, RequestState } from 'types' */

/** Per-request caches and context flags — never carried into a fork. */
function transient_fields() {
	return {
		headers: {},
		remote: {
			data: null,
			explicit: null,
			implicit: null,
			forms: null,
			requested: null,
			ignored: null,
			batches: null,
			live_iterators: null
		},
		is_in_remote_function: false,
		is_in_remote_form_or_command: false,
		is_in_remote_query: false,
		is_in_remote_prerender: false,
		is_in_render: false,
		is_in_server_load: false
	};
}

/**
 * @param {InternalRequestOptions} options
 * @returns {RequestState}
 */
export function create_request_state(options) {
	// every field is initialized up front so the object shape stays stable
	return {
		getClientAddress: options.getClientAddress,
		platform: options.platform,
		read: options.read,
		check_feature: options.check_feature,
		track: undefined,
		emulator: options.emulator,
		prerendering: options.prerendering,
		prerender_default: undefined,
		error: false,
		depth: 0,
		rerouted_url: null,
		...transient_fields()
	};
}

/**
 * @param {RequestState} state
 * @returns {RequestState}
 */
export function fork_state_for_subrequest(state) {
	return {
		...state,
		...transient_fields(),
		depth: state.depth + 1
	};
}

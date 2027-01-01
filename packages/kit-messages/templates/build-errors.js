/** @import { ThrowOptions } from '@sveltejs/kit-messages/build' */
import { throw_error } from '@sveltejs/kit-messages/build';

/**
 * DESCRIPTION
 * @param {VALUES} _values
 * @param {ThrowOptions} [options]
 * @returns {never}
 */
export function CODE(_values, options) {
	throw_error('CODE', MESSAGE(_values), options, CODE);
}

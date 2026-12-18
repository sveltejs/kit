import { warn } from '@sveltejs/kit-messages/build';

/**
 * DESCRIPTION
 * @param {VALUES} _values
 */
export function CODE(_values) {
	warn('CODE', MESSAGE(_values));
}

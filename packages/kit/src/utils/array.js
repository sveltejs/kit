/**
 * Removes nullish values from an array.
 *
 * @template T
 * @param {Array<T>} arr
 */
export function compact(arr) {
	return arr.filter(/** @returns {val is NonNullable<T>} */ (val) => val != null);
}

/**
 * `strings.join(separator)`, built with `+`. `Array#join` copies every string into a new flat
 * string, whereas `+` links them into a rope that is copied once, when the final string is read
 * (e.g. encoded into the response body). Use it for large strings that end up inside a larger
 * string, so they aren't copied at every level
 * @param {string[]} strings
 * @param {string} separator
 */
export function join(strings, separator) {
	let result = strings[0] ?? '';
	for (let i = 1; i < strings.length; i += 1) {
		result += separator + (strings[i] ?? '');
	}
	return result;
}

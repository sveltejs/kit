/**
 * @typedef {{ cause?: unknown; stackless?: boolean }} ThrowOptions
 */

/**
 * @param {string} code
 * @param {string} message
 * @param {ThrowOptions | undefined} options
 * @param {Function} caller the generated helper, omitted from the stack
 * @returns {never}
 */
export function throw_error(code, message, options, caller) {
	const error = new Error(
		`${code}\n${message}\nhttps://svelte.dev/e/kit/${code}`,
		options?.cause === undefined ? undefined : { cause: options.cause }
	);
	error.name = 'SvelteKit error';

	if (options?.stackless) error.stack = '';
	else Error.captureStackTrace(error, caller);

	throw error;
}

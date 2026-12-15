export class NonRetryableError extends Error {
	/**
	 * @param {string} message
	 * @param {string} [name]
	 */
	constructor(message, name = 'NonRetryableError') {
		super(message);
		this.name = name;
	}
}

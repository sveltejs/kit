import { expect, test } from 'vitest';
import { init_transport, uneval } from './transport.js';

class Vector {
	/**
	 * @param {number} x
	 * @param {number} y
	 */
	constructor(x, y) {
		this.x = x;
		this.y = y;
	}
}

test('uneval uses the transporters of the latest init_transport call', () => {
	const vector = new Vector(1, 2);

	init_transport({
		Vector: {
			encode: (value) => value instanceof Vector && [value.x, value.y],
			decode: ([x, y]) => new Vector(x, y)
		}
	});
	expect(uneval({ vector })).toBe('{vector:app.decode("Vector", [1,2])}');

	init_transport({});
	expect(() => uneval({ vector })).toThrow('Cannot stringify arbitrary non-POJOs');
});

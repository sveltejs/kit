import * as devalue from 'devalue';
import { expect, test } from 'vitest';
import { init_transport, replacer } from './transport.js';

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

test('returns a string when called by the uneval of devalue 5', () => {
	init_transport({
		Vector: {
			encode: (value) => value instanceof Vector && [value.x, value.y],
			decode: ([x, y]) => new Vector(x, y)
		}
	});

	// devalue 5 passes a nested `uneval` where devalue 6 passes the `js` tag
	const nested_uneval = /** @type {any} */ ((/** @type {any} */ value) => devalue.uneval(value));

	expect(replacer(new Vector(30, 40), nested_uneval)).toBe('app.decode("Vector", [30,40])');
});

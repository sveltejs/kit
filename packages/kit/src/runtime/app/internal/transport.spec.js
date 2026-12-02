import { expect, test, vi } from 'vitest';

// devalue 5 passes replacers a nested `uneval` where devalue 6 passes the `js` tag
vi.mock('devalue', async (original) => {
	const devalue = /** @type {typeof import('devalue')} */ (await original());

	return {
		...devalue,
		/**
		 * @param {any} value
		 * @param {(value: any, uneval: (value: any) => string) => string | void} replacer
		 */
		uneval: (value, replacer) => replacer(value, devalue.uneval) ?? devalue.uneval(value)
	};
});

const transport = await import('./transport.js');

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

test('serializes transported values when devalue 5 is loaded', () => {
	transport.init_transport({
		Vector: {
			encode: (value) => value instanceof Vector && [value.x, value.y],
			decode: ([x, y]) => new Vector(x, y)
		}
	});

	expect(transport.uneval(new Vector(30, 40))).toBe('app.decode("Vector", [30,40])');
});

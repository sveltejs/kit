import { expect, test } from 'vitest';
import { join } from './array.js';

test.each([[[]], [['a']], [['a', 'b', 'c']], [['', 'b', '']], [new Array(2)]])(
	'join(%j) gives the same result as Array#join',
	(strings) => {
		expect(join(strings, ', ')).toBe(strings.join(', '));
	}
);

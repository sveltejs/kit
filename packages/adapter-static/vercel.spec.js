import { assert, describe, test } from 'vitest';
import { escape_src } from './vercel.js';

describe('escape_src', () => {
	test('matches prerendered paths literally', () => {
		for (const path of ['/account/x|.*', '/blog/(a)[b]{1}+?', '/a$', '/a\\/b', '/^a']) {
			const regex = new RegExp(`^${escape_src(path)}$`);
			assert.ok(regex.test(path), path);
		}

		const regex = new RegExp(`^${escape_src('/account/x|.*')}$`);
		assert.notOk(regex.test('/'));
		assert.notOk(regex.test('/_app/immutable/entry/start.js'));
	});

	test('does not end with `$` or contain `\\/`', () => {
		assert.equal(escape_src('/a$'), '/a\\x24');
		assert.equal(escape_src('/a\\/b'), '/a\\x5c/b');
	});
});

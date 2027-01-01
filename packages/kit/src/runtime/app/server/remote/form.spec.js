import { expect, test } from 'vitest';
import { with_request_store } from '@sveltejs/kit/internal/server';
import { form } from './form.js';

test('non-enhanced submissions that fail validation return coerced input', async () => {
	const remote = form(
		{
			'~standard': {
				version: 1,
				vendor: 'test',
				validate: () => ({ issues: [{ message: 'too short', path: ['title'] }] })
			}
		},
		() => 'unreachable'
	);
	const internals = /** @type {any} */ (remote).__;
	internals.id = 'hash/save';

	const form_data = new FormData();
	form_data.append('title/hash/save', 'hi');
	form_data.append('n:age/hash/save', '42');
	form_data.append('n:empty/hash/save', '');
	form_data.append('b:agree/hash/save', 'on');
	form_data.append('n:scores[]/hash/save', '1');
	form_data.append('n:scores[]/hash/save', '2.5');

	const store = /** @type {any} */ ({
		event: { isRemoteRequest: true },
		state: { remote: {} }
	});

	const output = await with_request_store(store, () => internals.fn({}, {}, form_data));

	expect(output.input).toEqual({
		title: 'hi',
		age: 42,
		empty: '',
		agree: true,
		scores: [1, 2.5]
	});
});

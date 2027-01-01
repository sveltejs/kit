import { query } from '$app/server';
import { error } from '@sveltejs/kit';

export const get_value = query('unchecked', (fail) => {
	if (fail) error(404, 'App not found');
	return 'hello';
});

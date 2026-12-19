import { error } from '@sveltejs/kit';

/** @type {import('./$types').PageLoad} */
export function load({ params }) {
	if (params.id === 'missing') error(404, 'missing');
	return { id: params.id };
}

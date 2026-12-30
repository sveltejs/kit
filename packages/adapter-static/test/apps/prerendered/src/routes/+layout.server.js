import { read } from '$app/server';
import file from './data.txt?url&no-inline';

/** @type {import('./$types').LayoutServerLoad} */
export async function load({ fetch, route }) {
	const response = await fetch(file);
	const missing = route.id === null ? await fetch('/missing.json') : null;

	return {
		read: await read(file).text(),
		fetched: await response.text(),
		missing: missing?.status,
		route_id: route.id
	};
}

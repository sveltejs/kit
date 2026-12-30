import { read } from '$app/server';
import file from './data.txt?url&no-inline';

/** @type {import('./$types').LayoutServerLoad} */
export async function load({ fetch }) {
	const response = await fetch(file);

	return {
		read: await read(file).text(),
		fetched: await response.text()
	};
}

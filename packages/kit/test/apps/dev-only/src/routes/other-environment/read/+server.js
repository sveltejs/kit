import { read } from '$app/server';
import binary from './file.bin?url';
import logo from './logo.svg?no-inline';
import changes from './changes.txt?url';

/** @type {import('./$types').RequestHandler} */
export function GET({ url }) {
	if (url.searchParams.has('changes')) return read(changes);
	return read(url.searchParams.has('svg') ? logo : binary);
}

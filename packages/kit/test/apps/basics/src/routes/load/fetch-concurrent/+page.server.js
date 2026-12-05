import { pair, remove } from './coordination.js';

/** @type {import('./$types').PageServerLoad} */
export async function load({ url, fetch }) {
	const id = url.searchParams.get('id') ?? '';
	const mode = url.searchParams.get('mode');

	if (mode === 'load') {
		const gate = pair(id);
		gate.ready.resolve(undefined);
		await gate.rendering.promise;
		remove(id);

		if (url.searchParams.has('relative')) {
			try {
				await globalThis.fetch('/relative');
			} catch (error) {
				return { id, mode, text: String(error) };
			}
		}

		const response = await (url.searchParams.has('global') ? globalThis.fetch : fetch)(
			'data:text/plain,loaded'
		);
		return { id, mode, text: await response.text() };
	}

	if (mode === 'render') await pair(id).ready.promise;
	return { id, mode, text: 'rendered' };
}

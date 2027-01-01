import { getRequestEvent } from '$app/server';

/** @type {import('./$types').LayoutServerLoad} */
export async function load() {
	await new Promise((resolve) => setTimeout(resolve, 20));
	getRequestEvent().tracing.current.setAttribute('custom.load', 'layout');
}

export const prerender = true;

/** @type {import('./$types').PageLoad} */
export async function load({ fetch }) {
	const bytes = await (await fetch('/load/fetch-binary/bytes')).bytes();
	const blob = await (await fetch('/load/fetch-binary/blob')).blob();

	// Mutating the returned bytes must not change the prerendered dependency.
	return { bytes: [...bytes.reverse()], blob: [...new Uint8Array(await blob.arrayBuffer())] };
}

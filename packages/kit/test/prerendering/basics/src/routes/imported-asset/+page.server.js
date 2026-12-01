import image from './image.png';

export const prerender = true;

/** @type {import('./$types').PageServerLoad} */
export async function load({ fetch }) {
	// the URL stays root-relative outside the rendered markup, so the server can still fetch it
	const response = await fetch(image);
	return { size: (await response.arrayBuffer()).byteLength };
}

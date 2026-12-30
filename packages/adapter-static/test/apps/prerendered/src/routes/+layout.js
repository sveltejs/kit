export const prerender = true;

/** @type {import('./$types').LayoutLoad} */
export async function load({ data, fetch }) {
	const res = await fetch('/endpoint/implicit.json');
	return { ...data, answer_from_api: (await res.json()).answer };
}

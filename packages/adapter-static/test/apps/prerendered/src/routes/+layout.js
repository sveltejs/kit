export const prerender = true;

/** @type {import('./$types').LayoutLoad} */
export async function load({ data, fetch }) {
	const res = await fetch('/endpoint/implicit.json');
	return { ...data, fetched: (await res.json()).answer };
}

/** @type {import('./$types').PageLoad} */
export async function load({ fetch, params }) {
	const response = await fetch(`/navigation-lifecycle/on-navigate-preload/count?id=${params.id}`);
	return { id: params.id, value: await response.text() };
}

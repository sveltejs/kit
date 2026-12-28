/** @type {import('@sveltejs/kit').Load} */
export async function load({ fetch }) {
	const response = await fetch('/_application.json');
	return await response.json();
}

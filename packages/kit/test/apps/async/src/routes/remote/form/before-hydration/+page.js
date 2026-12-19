/** @type {import('./$types').PageLoad} */
export async function load({ fetch }) {
	// the test holds this request in the browser, so that it decides when the page hydrates
	if (typeof window !== 'undefined') await fetch('/remote/form/before-hydration/hold');
}

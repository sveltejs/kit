/** @type {import('@sveltejs/kit').Load} */
export async function load({ url, fetch }) {
	const endpoint = url.origin + '/load/serialization-post.json';

	/** @param {string} [body] */
	function post(body) {
		const request = new Request(endpoint, {
			method: 'POST',
			headers: body ? { 'content-type': 'text/plain' } : undefined,
			body
		});
		return fetch(request);
	}

	// Serialize the bodyless POST last. During hydration it can resolve first,
	// but it must not consume either a hashed response or the GET response.
	const [a, b, empty, get] = await Promise.all([post('x'), post('y'), post(), fetch(endpoint)]);

	return { a: await a.text(), b: await b.text(), get: await get.text(), empty: await empty.text() };
}

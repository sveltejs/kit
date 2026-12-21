/** @type {import("./$types").PageLoad} */
export async function load({ fetch, url }) {
	const headers = { 'x-foo': 'a' };
	if (url.searchParams.has('update')) {
		await fetch(url.pathname, { method: 'POST', headers });
	}

	const r1 = await fetch(url.pathname, { headers }).then((r) => r.json());

	const r2 = await fetch(url.pathname, {
		headers: {
			'x-foo': 'b'
		}
	}).then((r) => r.json());

	return {
		a: r1,
		b: r2
	};
}

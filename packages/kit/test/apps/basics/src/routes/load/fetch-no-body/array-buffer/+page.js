/** @type {import("./$types").PageLoad} */
export async function load({ fetch }) {
	const response = await fetch('/load/fetch-no-body/endpoint');
	const buffer = await response.arrayBuffer();

	return {
		ok: response.ok,
		size: buffer.byteLength
	};
}

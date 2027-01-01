/** @type {import('./$types').PageServerLoad} */
export function load({ setHeaders }) {
	async function late() {
		await new Promise((resolve) => setTimeout(resolve, 50));
		setHeaders({ 'x-late': 'true' });
		return 'streamed value';
	}

	return { late: late() };
}

export function load() {
	return {
		promise: new Promise((_, reject) => {
			setTimeout(() => reject(new Error('rejected without csr')), 10);
		})
	};
}

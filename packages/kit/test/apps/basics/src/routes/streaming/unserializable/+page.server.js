export function load() {
	return {
		invalid: Promise.resolve({ nested: Promise.resolve('nested'), fn: () => {} }),
		later: new Promise((fulfil) => setTimeout(() => fulfil('later'), 100))
	};
}

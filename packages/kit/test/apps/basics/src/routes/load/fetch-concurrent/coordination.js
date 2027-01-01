/** @type {Map<string, ReturnType<typeof create_pair>>} */
const requests = new Map();

function create_pair() {
	return {
		ready: Promise.withResolvers(),
		rendering: Promise.withResolvers()
	};
}

/** @param {string} id */
export function pair(id) {
	let value = requests.get(id);
	if (!value) requests.set(id, (value = create_pair()));
	return value;
}

/** @param {string} id */
export function remove(id) {
	requests.delete(id);
}

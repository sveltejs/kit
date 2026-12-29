export const prerender = true;

class Model {
	get slug() {
		return 'getter';
	}
}

export function entries() {
	return [...['what?', 'c#', '100%', 'a%20b', 'a@b'].map((slug) => ({ slug })), new Model()];
}

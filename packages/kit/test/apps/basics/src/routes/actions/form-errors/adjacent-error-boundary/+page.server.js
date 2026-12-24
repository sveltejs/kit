import { error } from '@sveltejs/kit';

/**
 * @satisfies {import('./$types').Actions}
 */
export const actions = {
	default: async () => {
		error(502, 'something went wrong');
	}
};

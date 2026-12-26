import { query } from '$app/server';
import { redirect } from '@sveltejs/kit';

export const batch_redirect = query.batch('unchecked', (args) => {
	// same-page hash redirect so the page component survives the `goto`
	// and the test can observe whether the batched promises settle
	const location = '/remote/batch-redirect#redirected';
	if (args.includes('handler')) redirect(307, location);

	return (arg) => {
		if (arg === 'resolver') redirect(303, location);
		return arg;
	};
});

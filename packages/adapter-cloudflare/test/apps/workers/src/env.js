import { defineEnvVars } from '@sveltejs/kit/env';

export const variables = defineEnvVars({
	FOO: {},
	// the name of the assets binding, which is not an environment variable
	ASSETS: { schema: (value) => value }
});

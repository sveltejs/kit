import { defineEnvVars } from '@sveltejs/kit/env';

export const variables = defineEnvVars({
	PUBLIC_DYNAMIC: {
		public: true
	},
	PUBLIC_STATIC: {
		public: true,
		static: true
	},
	PRIVATE_STATIC: {
		public: false,
		static: true
	}
});

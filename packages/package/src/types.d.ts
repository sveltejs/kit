export interface Options {
	cwd: string;
	input: string;
	output: string;
	preserve_output: boolean;
	types: boolean;
	tsconfig?: string;
	config: {
		alias?: Record<string, string>;
		/** @deprecated SvelteKit 2 had this, which we still support */
		files?: {
			/** @deprecated SvelteKit 2 had this, which we still support */
			lib?: string;
		};
	};
}

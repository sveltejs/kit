import type { EntryGenerator } from './$types';

/** @type {import('./$types').EntryGenerator} */
export const entries: EntryGenerator = () => {
	return [{ slug: 'whatever', notSpecific: 'specific' }];
};

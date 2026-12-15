import type { EntryGenerator } from './$types';

export const entries: EntryGenerator = () => {
	return [{ slug: 'whatever', notSpecific: 'specific' }];
};

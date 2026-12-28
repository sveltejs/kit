import { Foo } from '#lib';

export const load = () => ({ foo: new Foo('Loaded') });

export const actions = {
	default: () => ({ foo: new Foo('Submitted') })
};

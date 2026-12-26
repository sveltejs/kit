import { Foo } from '#lib';

export const load = () => {
	return {
		immediate: new Foo('Loaded'),
		foo: Promise.resolve(new Foo('It works'))
	};
};

export const actions = {
	default: () => ({ foo: new Foo('Submitted') })
};

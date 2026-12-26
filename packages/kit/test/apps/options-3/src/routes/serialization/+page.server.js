import { Foo } from '#lib';

export const load = () => {
	return {
		foo: new Foo('It works')
	};
};

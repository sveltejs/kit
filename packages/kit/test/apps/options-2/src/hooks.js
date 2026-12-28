import { Foo } from '#lib';

/** @type {import("@sveltejs/kit/hooks").Transport} */
export const transport = {
	Foo: {
		encode: (value) => value instanceof Foo && [value.message],
		decode: ([message]) => new Foo(message)
	}
};

/** @type {import('@sveltejs/kit/hooks').Reroute} */
export const reroute = ({ url }) => {
	// `/otherapp` is as long as `/basepath`, so slicing it off would lead to `/hello`
	if (url.pathname === '/basepath/reroute-outside-base') return '/otherapp/hello';
};

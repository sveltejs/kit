import { Foo } from '#lib';

export const prerender = true;

export const load = () => ({ foo: Promise.resolve(new Foo('It works')) });

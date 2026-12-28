import { query } from '$app/server';
import { Foo } from '#lib';

export const get_foo = query(() => new Foo('Queried'));

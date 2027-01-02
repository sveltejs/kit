import { query } from '$app/server';

export const get_first = query(() => 'first');
export const get_thing = query('unchecked', (/** @type {string} */ name) => `${name}'s thing`);

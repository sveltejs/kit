import { browser } from '$app/env';
import { block_load, pause } from '../control.js';

/** @type {import('./$types').PageLoad} */
export const load = async ({ params }) => {
	if (browser && params.slug !== 'b' && block_load) await pause('load');
};

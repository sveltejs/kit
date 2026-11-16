import worker from './worker.js';

/**
 * what a custom worker imports during dev, where nothing replaces the import
 * @type {NonNullable<typeof worker.fetch>}
 */
export const fetch = (request, env, ctx) => worker.fetch(request, env, ctx);

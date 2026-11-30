import worker from './worker.js';

// what a custom worker imports during dev, where nothing replaces the import
export const fetch = /** @type {NonNullable<typeof worker.fetch>} */ (worker.fetch);

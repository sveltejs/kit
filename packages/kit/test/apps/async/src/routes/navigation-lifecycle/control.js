/** @type {Map<string, () => void>} */
const pending = new Map();

export let block_load = false;

export function block() {
	block_load = true;
}

/** @param {string} stage */
export function pause(stage) {
	console.log(`${stage} pending`);
	return new Promise((resolve) => pending.set(stage, () => resolve(undefined)));
}

/** @param {string} stage */
export function resume(stage) {
	pending.get(stage)?.();
	pending.delete(stage);
}

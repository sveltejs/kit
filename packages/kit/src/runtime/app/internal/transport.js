/** @import { Transport } from '@sveltejs/kit/hooks' */
/** @import { UnevalReplacer } from 'devalue' */
import * as devalue from 'devalue';
import { DEV } from 'esm-env';

/** @type {(thing: any) => string} */
export let uneval = () => {
	throw new Error(DEV ? 'called uneval before init_transport' : '');
};

/** @type {(data: any) => string} */
export let stringify = () => {
	throw new Error(DEV ? 'called stringify before init_transport' : '');
};

/** @type {(data: string) => any} */
export let parse = () => {
	throw new Error(DEV ? 'called parse before init_transport' : '');
};

/** @type {Record<string, (data: any) => any>} */
export let encoders = {};

/** @type {Record<string, (data: any) => any>} */
export let decoders = {};

export let has_custom_transporters = false;

/** @type {boolean | undefined} */
let legacy_uneval;

/**
 * Whether a replacer was called by `devalue` 5, which passes it a nested `uneval`
 * and expects a string back, rather than the `js` tag `devalue` 6 passes.
 *
 * A server build can load the app's copy of `devalue` instead of ours, and
 * that copy is `devalue` 5 when the app has a version of Svelte older than 5.59.2.
 *
 * TODO remove once https://github.com/vitejs/vite/issues/24218 is fixed
 * @param {any} js
 * @returns {boolean}
 */
export function is_legacy_uneval(js) {
	if (legacy_uneval === undefined) {
		try {
			// the `js` tag throws unless it's used as a tagged template
			legacy_uneval = typeof js(0) === 'string';
		} catch {
			legacy_uneval = false;
		}
	}

	return legacy_uneval;
}

/**
 * Turns a value with a custom transporter into an `app.decode(...)` call
 * @type {UnevalReplacer}
 */
export function replacer(thing, js) {
	for (const key of Object.keys(encoders)) {
		const encoded = encoders[key](thing);
		if (encoded) {
			if (is_legacy_uneval(js)) {
				const uneval = /** @type {(value: any) => string} */ (/** @type {unknown} */ (js));
				return /** @type {any} */ (`app.decode(${uneval(key)}, ${uneval(encoded)})`);
			}

			return js`app.decode(${key}, ${encoded})`;
		}
	}
}

/**
 *
 * @param {Transport} transport
 */
export function init_transport(transport) {
	const transporters = Object.entries(transport);

	has_custom_transporters = transporters.length > 0;

	encoders = Object.fromEntries(transporters.map(([k, v]) => [k, v.encode]));
	decoders = Object.fromEntries(transporters.map(([k, v]) => [k, v.decode]));

	uneval = (data) => devalue.uneval(data, replacer);
	stringify = (data) => devalue.stringify(data, encoders);
	parse = (data) => devalue.parse(data, decoders);
}

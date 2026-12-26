/** @import { Transport } from '@sveltejs/kit/hooks' */
/** @import { UnevalReplacer } from 'devalue' */
import * as devalue from 'devalue';
import { BROWSER, DEV } from 'esm-env';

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

/**
 * `Object.keys(encoders)`, computed once rather than for every value a replacer is called with
 * @type {string[]}
 */
let encoder_keys = [];

/** @type {Record<string, (data: any) => any>} */
export let decoders = {};

export let has_custom_transporters = false;

/**
 * Whether we're running with `devalue` 5, which passes `uneval` replacers a nested
 * `uneval` and expects a string back, rather than the `js` tag `devalue` 6 passes.
 *
 * A server build can load the app's copy of `devalue` instead of ours, and
 * that copy is `devalue` 5 when the app has a version of Svelte older than 5.59.2.
 *
 * TODO remove once https://github.com/vitejs/vite/issues/24218 is fixed
 */
export let is_devalue_5 = false;

/**
 * Turns a value with a custom transporter into an `app.decode(...)` call
 * @type {UnevalReplacer}
 */
export let replacer = (thing, js) => {
	for (const key of encoder_keys) {
		const encoded = encoders[key](thing);
		if (encoded) {
			return js`app.decode(${key}, ${encoded})`;
		}
	}
};

/**
 * The `devalue` 5 equivalent of `replacer`
 * @param {unknown} thing
 * @param {(value: any) => string} uneval
 */
function devalue_5_replacer(thing, uneval) {
	for (const key of encoder_keys) {
		const encoded = encoders[key](thing);
		if (encoded) {
			return `app.decode(${uneval(key)}, ${uneval(encoded)})`;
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
	encoder_keys = Object.keys(encoders);
	decoders = Object.fromEntries(transporters.map(([k, v]) => [k, v.decode]));

	if (!BROWSER) {
		devalue.uneval({}, (_, js) => {
			try {
				// the `js` tag throws unless it's used as a tagged template
				is_devalue_5 = typeof (/** @type {any} */ (js)(0)) === 'string';
			} catch {
				is_devalue_5 = false;
			}
		});

		if (is_devalue_5) {
			replacer = /** @type {any} */ (devalue_5_replacer);
		}
	}

	uneval = (data) => devalue.uneval(data, replacer);
	stringify = (data) => devalue.stringify(data, encoders);
	parse = (data) => devalue.parse(data, decoders);
}

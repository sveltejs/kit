/** @type {typeof import('./runtime.js').negotiateEncoding} */
export function negotiateEncoding(header, variants) {
	if (!header || !(variants.br || variants.gz)) return;

	/** @type {Map<string, number>} */
	const weights = new Map();

	for (const part of header.toLowerCase().split(',')) {
		const [coding, ...params] = part.split(';');
		let weight = 1;

		for (const param of params) {
			const [name, value] = param.split('=');
			if (name.trim() === 'q') weight = parseFloat(value) || 0;
		}

		weights.set(coding.trim(), weight);
	}

	/** @param {string} coding */
	const weight = (coding) => weights.get(coding) ?? weights.get('*') ?? 0;

	const br = variants.br ? weight('br') : 0;
	const gzip = variants.gz ? weight('gzip') : 0;

	if (gzip > br) return 'gz';
	if (br > 0) return 'br';
}

/** @type {typeof import('./runtime.js').forwardedAddress} */
export function forwardedAddress({ header, value, depth, envPrefix }) {
	if (value == null) {
		throw new Error(
			`Address header was specified with ${envPrefix}ADDRESS_HEADER=${header} but is absent from request`
		);
	}

	if (header !== 'x-forwarded-for') return value;

	const addresses = value.split(',');

	if (depth < 1) {
		throw new Error(`${envPrefix}XFF_DEPTH must be a positive integer`);
	}

	if (depth > addresses.length) {
		throw new Error(
			`${envPrefix}XFF_DEPTH is ${depth}, but only found ${addresses.length} addresses`
		);
	}

	return addresses[addresses.length - depth].trim();
}

// same logic as `relative_pathname` in `packages/kit/src/utils/url.js`
/** @type {typeof import('./runtime.js').trailingSlashLocation} */
export function trailingSlashLocation(pathname) {
	// the pathname may be decoded, and a `Location` header can only contain Latin-1 characters,
	// so encode the segment, leaving existing escapes such as `%25` intact
	const segment = /** @type {string} */ (pathname.replace(/\/$/, '').split('/').at(-1))
		.split('%')
		.map(encodeURI)
		.join('%');

	// The prefix prevents a colon in the segment from being interpreted as a URL scheme.
	return pathname.endsWith('/') ? `../${segment}` : `./${segment}/`;
}

/** @type {typeof import('./runtime.js').createEnv} */
export function createEnv(env, prefix, variables) {
	if (prefix) {
		for (const name in env) {
			if (name.startsWith(prefix) && !Object.hasOwn(variables, name.slice(prefix.length))) {
				throw new Error(
					`You should change envPrefix (${prefix}) to avoid conflicts with existing environment variables — unexpectedly saw ${name}`
				);
			}
		}
	}

	return (name) => {
		const value = env[prefix + name];
		if (value === undefined) return;

		return variables[name](value, (expected) => {
			throw new Error(
				`Invalid value for environment variable ${prefix + name}: ${JSON.stringify(value)} (expected ${expected})`
			);
		});
	};
}

/** @type {typeof import('./runtime.js').header} */
export const header = (value) => value.toLowerCase();

/** @type {typeof import('./runtime.js').integer} */
export const integer =
	(min, max = Infinity) =>
	(value, fail) => {
		const number = /^\d+$/.test(value) ? Number(value) : NaN;
		if (Number.isSafeInteger(number) && number >= min && number <= max) return number;
		return fail(
			`an integer ${max === Infinity ? `of at least ${min}` : `between ${min} and ${max}`}`
		);
	};

/** @type {typeof import('./runtime.js').origin} */
export const origin = (value, fail) => {
	const url = URL.parse(value.trim());
	if (url?.protocol === 'http:' || url?.protocol === 'https:') return url.origin;
	return fail("an http:// or https:// URL, e.g. 'https://my.site'");
};

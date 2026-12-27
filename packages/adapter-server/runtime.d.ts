/**
 * Picks the precompressed variant of a file to respond with, from the `Accept-Encoding`
 * request header and the variants that exist. Brotli wins a tie.
 *
 * @returns the variant's file extension, or `undefined` for the uncompressed file
 */
export function negotiateEncoding(
	header: string | null | undefined,
	variants: { br?: unknown; gz?: unknown }
): 'br' | 'gz' | undefined;

/**
 * The client address that a trusted proxy put in the header named by `ADDRESS_HEADER`.
 * For `x-forwarded-for`, it is the address `XFF_DEPTH` places from the right.
 */
export function forwardedAddress(options: {
	/** The lowercased name of the header */
	header: string;
	/** The value of the header on this request */
	value: string | null | undefined;
	/** The value of `XFF_DEPTH` */
	depth: number;
	/** The adapter's `envPrefix`, which error messages name the variables with */
	envPrefix: string;
}): string;

/**
 * The relative `Location` that redirects `pathname` to its other trailing-slash form:
 * `/a/b/` to `../b`, and `/a/b` to `./b/`.
 */
export function trailingSlashLocation(pathname: string): string;

/** Parses the text of a variable, or calls `fail` with a description of what it should have been */
export type Parser<T> = (value: string, fail: (expected: string) => never) => T;

/**
 * Creates the function that reads an adapter's environment variables. It returns the parsed
 * value, or `undefined` if the variable is not set.
 *
 * Throws if `env` has a variable that starts with `prefix` but is not one of `variables`.
 */
export function createEnv<T>(
	env: Record<string, string | undefined>,
	/** The adapter's `envPrefix` */
	prefix: string,
	/** The parser of each variable, by its name without the prefix */
	variables: { [K in keyof T]-?: Parser<T[K]> }
): <K extends keyof T & string>(name: K) => T[K] | undefined;

/** The name of a header, lowercased */
export const header: Parser<string>;

/** An integer from `min` through `max`, written in digits only */
export const integer: (min: number, max?: number) => Parser<number>;

/** The origin of an `http:` or `https:` URL, without any path, query or hash */
export const origin: Parser<string>;

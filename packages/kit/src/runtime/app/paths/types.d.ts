import { RouteId, RouteParams } from '$app/types';

type StripSearchOrHash<T extends string> = T extends `${infer U}?${string}`
	? U
	: T extends `${infer U}#${string}`
		? U
		: T;

/**
 * The parameters of `resolve`. A route id requires a second `params` argument when the
 * route has parameters; a pathname takes none.
 *
 * The `/${string}` check is deliberately non-distributive: unlike a naked `T extends`,
 * `[T] extends [...]` does not turn the result into a union of tuples. That matters for
 * pathnames, which are commonly held in a variable typed as the full `Path` union — a
 * `[pathname: 'a'] | [pathname: 'b']` target can never be satisfied by a single
 * argument whose type is `'a' | 'b'`, so distributing would reject valid calls.
 */
export type ResolveArgs<T> = [T] extends [`/${string}`]
	? StripSearchOrHash<T> extends infer U extends RouteId
		? RouteParams<U> extends Record<string, never>
			? [route: T]
			: [route: T, params: RouteParams<U>]
		: [never]
	: [pathname: T];

import { RouteId, RouteParams } from '$app/types';

type StripSearchOrHash<T extends string> = T extends `${infer U}?${string}`
	? U
	: T extends `${infer U}#${string}`
		? U
		: T;

/** The members of `T` that are route ids without params */
type StaticRoute<T> = T extends `/${string}`
	? StripSearchOrHash<T> extends infer U extends RouteId
		? RouteParams<U> extends Record<string, never>
			? T
			: never
		: never
	: never;

// pathnames, and route ids without params, each share one tuple: an argument whose type is a
// union of 26 or more of them is not assignable to a union of one tuple per member
export type ResolveArgs<
	T,
	Static = StaticRoute<T>,
	Pathname = Exclude<T, `/${string}`>
> = T extends `/${string}`
	? StripSearchOrHash<T> extends infer U extends RouteId
		? RouteParams<U> extends Record<string, never>
			? [route: Static]
			: [route: T, params: RouteParams<U>]
		: [never]
	: [pathname: Pathname];

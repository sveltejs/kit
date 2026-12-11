/** @typedef {import('$app/paths/types.js').ResolveArgs<'/parsed/[id=number]'>} ParsedResolveArgs */

/** @type {ParsedResolveArgs} */
const _valid = ['/parsed/[id=number]', { id: 2 }];

/** @type {ParsedResolveArgs} */
// @ts-expect-error id must be a number
const _invalid_string = ['/parsed/[id=number]', { id: '2' }];

/** @type {ParsedResolveArgs} */
// @ts-expect-error id must be a number
const _invalid_boolean = ['/parsed/[id=number]', { id: true }];

/**
 * `true` when two types are identical (assignability alone cannot tell a tuple of a
 * union apart from a union of tuples, since each is assignable to the other).
 *
 * @template A, B
 * @typedef {(<T>() => T extends A ? 1 : 2) extends (<T>() => T extends B ? 1 : 2) ? true : false} Equals
 */

/** @typedef {import('$app/paths/types.js').ResolveArgs<'a' | 'foo/bar'>} PathnameUnionResolveArgs */

// a union of one tuple per pathname stops accepting a union typed argument at 26 members
/** @type {Equals<PathnameUnionResolveArgs, [pathname: 'a' | 'foo/bar']>} */
const _pathname_union_is_one_tuple = true;

/** @typedef {import('$app/paths/types.js').ResolveArgs<'/plain' | '/plain/nested'>} StaticUnionResolveArgs */
/** @type {Equals<StaticUnionResolveArgs, [route: '/plain' | '/plain/nested']>} */
const _static_route_union_is_one_tuple = true;

/** @type {import('$app/paths/types.js').ResolveArgs<'/plain' | '/parsed/[id=number]'>} */
// @ts-expect-error one of the routes needs params
const _static_or_dynamic = [/** @type {'/plain' | '/parsed/[id=number]'} */ ('/plain')];

/** @type {import('$app/paths/types.js').ResolveArgs<'a' | '/parsed/[id=number]'>} */
// @ts-expect-error the route needs params
const _pathname_or_dynamic = [/** @type {'a' | '/parsed/[id=number]'} */ ('a')];

/** @typedef {'/parsed/[id=number]' | '/required/[regularParam=boolean]'} TwoDynamicRoutes */
/** @type {import('$app/paths/types.js').ResolveArgs<TwoDynamicRoutes>} */
// @ts-expect-error the params belong to the other route
const _other_route_params = [
	/** @type {TwoDynamicRoutes} */ ('/parsed/[id=number]'),
	{ regularParam: true }
];

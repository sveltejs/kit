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

// pathnames are commonly held in a variable whose type is the generated `Path` union —
// a table of contents, a CMS field, a command map. `ResolveArgs` must therefore describe
// a pathname union with ONE tuple instead of one tuple per member: with the distributed
// form there is no single argument shape that matches, and `resolve(path)` starts failing
// once the union covers many routes (it becomes visible somewhere around 26 literals,
// where TypeScript stops inferring `T` and falls back to the constraint)
/** @type {Equals<PathnameUnionResolveArgs, [pathname: 'a' | 'foo/bar']>} */
const _pathname_union_is_one_tuple = true;

// route ids keep distributing per member, because whether a second `params` argument is
// required depends on the individual route
/** @typedef {import('$app/paths/types.js').ResolveArgs<'/parsed/[id=number]'>} ParsedRouteResolveArgs */
/** @type {Equals<ParsedRouteResolveArgs, [route: '/parsed/[id=number]', params: { id: number }]>} */
const _route_id_keeps_params = true;

void _pathname_union_is_one_tuple;
void _route_id_keeps_params;

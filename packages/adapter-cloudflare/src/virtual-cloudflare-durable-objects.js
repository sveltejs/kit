// used as a method key, so it has to be a symbol
export const onHibernate = Symbol('onHibernate');

// classes call this in a static block, so throwing would fail the build on import
export function retryable() {}

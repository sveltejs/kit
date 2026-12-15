export function onHibernate() {
	throw new Error('Cannot use cloudflare:durable-objects outside the Workers runtime');
}

// classes call this in a static block, so throwing would fail the build on import
export function retryable() {}

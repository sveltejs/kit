export function httpServerHandler() {
	throw new Error('Cannot use cloudflare:node outside the Workers runtime');
}

export function handleAsNodeRequest() {
	throw new Error('Cannot use cloudflare:node outside the Workers runtime');
}

export function connectHandler() {
	throw new Error('Cannot use cloudflare:node outside the Workers runtime');
}

export function handleAsNodeConnection() {
	throw new Error('Cannot use cloudflare:node outside the Workers runtime');
}

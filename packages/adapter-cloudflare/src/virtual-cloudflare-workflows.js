export function NonRetryableError() {
	throw new Error('Cannot use cloudflare:workflows outside the Workers runtime');
}

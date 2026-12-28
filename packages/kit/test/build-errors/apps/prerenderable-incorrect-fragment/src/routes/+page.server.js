import process from 'node:process';

export function load() {
	return { href: process.env.PRERENDER_LINK ?? 'foo#missing' };
}

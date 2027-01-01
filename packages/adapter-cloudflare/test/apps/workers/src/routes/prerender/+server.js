import { connect } from 'cloudflare:sockets';
import { env } from 'cloudflare:workers';

export function GET() {
	const errors = [];
	try {
		env.KV.get('key');
	} catch (e) {
		errors.push(String(e));
	}
	try {
		connect('localhost:5432');
	} catch (e) {
		errors.push(String(e));
	}
	return new Response(errors.join('\n'));
}

export const prerender = true;

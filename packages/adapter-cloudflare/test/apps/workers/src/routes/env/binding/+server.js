import { ASSETS } from '$app/env/private';

export function GET() {
	return new Response(typeof ASSETS);
}

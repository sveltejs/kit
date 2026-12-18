import { read } from '$app/server';
import asset from 'virtual:server-only-data';

export async function GET() {
	return new Response(await read(asset).text());
}

import { read } from '$app/server';
// @ts-expect-error virtual module
import asset from 'virtual:server-only-data';

export async function GET() {
	return new Response(await read(asset).text());
}

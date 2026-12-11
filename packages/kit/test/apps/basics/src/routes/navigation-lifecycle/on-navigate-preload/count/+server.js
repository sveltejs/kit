export function GET() {
	return new Response(crypto.randomUUID(), { headers: { 'cache-control': 'no-store' } });
}

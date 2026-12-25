export function GET() {
	return new Response(new Uint8Array([0, 255, 128]), {
		headers: { 'content-type': 'application/octet-stream' }
	});
}

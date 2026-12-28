export const config = { read: '/read/supported' };

// a static import would move `read` into a shared chunk
export async function GET() {
	return (await import('../+server.js')).GET();
}

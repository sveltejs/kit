import { handler, routes } from './build/handler.js';

const server = Bun.serve({
	port: 0,
	routes,
	async fetch(request, bun_server) {
		if (new URL(request.url).pathname === '/custom') {
			return new Response('handled before SvelteKit');
		}

		const response = await handler(request, bun_server);
		response.headers.set('x-custom-server', 'true');
		return response;
	}
});

console.log(server.url.href);

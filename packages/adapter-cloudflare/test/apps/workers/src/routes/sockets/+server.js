import { open, runtime } from 'conditions-dep/sockets';

export async function GET({ url }) {
	const socket = open(url.searchParams.get('address'));
	await socket.opened;
	return new Response(socket.readable, { headers: { 'x-runtime': runtime } });
}

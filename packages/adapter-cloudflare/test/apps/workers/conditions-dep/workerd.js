import { connect } from 'cloudflare:sockets';

export const runtime = typeof connect === 'function' && 'workerd';

import { connect } from 'cloudflare:sockets';

export const open = connect;
export const runtime = 'workerd';

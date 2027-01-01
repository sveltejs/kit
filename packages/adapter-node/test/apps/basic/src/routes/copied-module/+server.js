import data from './data.cjs';

export const GET = () => new Response(data.message);

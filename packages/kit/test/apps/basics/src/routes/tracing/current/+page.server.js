import { trace } from '@opentelemetry/api';
import { getRequestEvent } from '$app/server';

/** @type {import('./$types').PageServerLoad} */
export async function load({ fetch, tracing }) {
	await fetch('/headers/echo');

	await trace.getTracer('test').startActiveSpan('user', async (span) => {
		await new Promise((resolve) => setTimeout(resolve, 10));
		getRequestEvent().tracing.current.setAttribute('custom.load', 'page');
		tracing.current.setAttribute('custom.argument', true);
		span.end();
	});
}

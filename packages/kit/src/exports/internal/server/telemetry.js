/** @import { Span, Tracer, SpanStatusCode, PropagationAPI, ContextAPI } from '@opentelemetry/api' */
/** @import { RecordSpan } from 'types' */
import { HttpError, Redirect } from '../shared.js';
import { noop_span } from '../../../telemetry.js';
import * as e from '../../../messages/server-errors.js';

// Import this module by its bare specifier so bundled and external code share its state.

/** @type {Promise<{ current_span: symbol, tracer: Tracer, SpanStatusCode: typeof SpanStatusCode, propagation: PropagationAPI, context: ContextAPI }> | null} */
export let otel = null;

/** @typedef {{ span: Span, parent: SpanEntry | undefined }} SpanEntry */

/** @type {() => SpanEntry | undefined} */
let read_current_entry = () => undefined;

/**
 * The innermost span opened by `record_span` inside `root`. Unlike `trace.getActiveSpan()`, this is
 * never a span that the app started itself. Returns `root` if we're not inside it, because code
 * shared between requests can run in the context of a request other than the one `root` belongs to
 * @param {Span} root
 * @returns {Span}
 */
export function get_current_span(root) {
	const current = read_current_entry();

	for (let entry = current; entry; entry = entry.parent) {
		if (entry.span === root) return /** @type {SpanEntry} */ (current).span;
	}

	return root;
}

/**
 * The caller passes in `import('@opentelemetry/api')` so the import lives behind
 * `__SVELTEKIT_SERVER_TRACING_ENABLED__` in the bundled runtime and is eliminated
 * from builds with tracing disabled, where the package may not be installed.
 * @param {Promise<typeof import('@opentelemetry/api')>} api
 * @returns {void}
 */
export function init_tracing(api) {
	otel ??= api
		.then((module) => {
			const current_span = module.createContextKey('sveltekit.current_span');
			read_current_entry = () =>
				/** @type {SpanEntry | undefined} */ (module.context.active().getValue(current_span));

			return {
				current_span,
				tracer: module.trace.getTracer('sveltekit'),
				propagation: module.propagation,
				context: module.context,
				SpanStatusCode: module.SpanStatusCode
			};
		})
		.catch(() => e.tracing_api_missing());
}

/** @type {RecordSpan} */
export async function record_span({ name, attributes, fn }) {
	if (otel === null) {
		return fn(noop_span);
	}

	const { SpanStatusCode, context, current_span, tracer } = await otel;

	return tracer.startActiveSpan(name, { attributes }, async (span) => {
		try {
			const entry = { span, parent: read_current_entry() };
			return await context.with(context.active().setValue(current_span, entry), () => fn(span));
		} catch (error) {
			if (error instanceof HttpError) {
				span.setAttributes({
					[`${name}.result.type`]: 'known_error',
					[`${name}.result.status`]: error.status,
					[`${name}.result.message`]: error.body.message
				});
				if (error.status >= 500) {
					span.recordException({
						name: 'HttpError',
						message: error.body.message
					});
					span.setStatus({
						code: SpanStatusCode.ERROR,
						message: error.body.message
					});
				}
			} else if (error instanceof Redirect) {
				span.setAttributes({
					[`${name}.result.type`]: 'redirect',
					[`${name}.result.status`]: error.status,
					[`${name}.result.location`]: error.location
				});
			} else if (error instanceof Error) {
				span.setAttributes({
					[`${name}.result.type`]: 'unknown_error'
				});
				span.recordException({
					name: error.name,
					message: error.message,
					// conditional so this compiles under consumers' `exactOptionalPropertyTypes`
					...(error.stack !== undefined && { stack: error.stack })
				});
				span.setStatus({
					code: SpanStatusCode.ERROR,
					message: error.message
				});
			} else {
				span.setAttributes({
					[`${name}.result.type`]: 'unknown_error'
				});
				span.setStatus({ code: SpanStatusCode.ERROR });
			}

			throw error;
		} finally {
			span.end();
		}
	});
}

/** @import {SpanExporter} from '@opentelemetry/sdk-trace' */
/** @import {SpanData} from '../../../types' */
import { NodeSDK } from '@opentelemetry/sdk-node';
import { SimpleSpanProcessor } from '@opentelemetry/sdk-trace';
import fs from 'node:fs';
import { PRIVATE_DYNAMIC } from '$app/env/private';
import { PUBLIC_DYNAMIC } from '$app/env/public';

// @ts-expect-error test-only state shared with the endpoint
globalThis.instrumentation_env = { PRIVATE_DYNAMIC, PUBLIC_DYNAMIC };

/** @implements {SpanExporter} */
class FilesystemSpanExporter {
	#path;

	/** @param {string} path */
	constructor(path) {
		fs.rmSync(path, { force: true });
		this.#path = path;
	}

	/** @param {import('@opentelemetry/sdk-trace').ReadableSpan[]} spans */
	export(spans) {
		// spans have circular references so they can't be naively json-ified
		const serialized_spans = spans.map((span) => {
			const span_context = span.spanContext();
			/** @type {SpanData} */
			const span_data = {
				name: span.name,
				status: span.status,
				start_time: span.startTime,
				end_time: span.endTime,
				// @ts-ignore we do not care if the attribute value is undefined
				attributes: span.attributes,
				// @ts-ignore we do not care if the attribute value is undefined
				links: span.links,
				trace_id: span_context.traceId,
				span_id: span_context.spanId,
				parent_span_id: span.parentSpanContext?.spanId
			};
			return JSON.stringify(span_data);
		});

		fs.appendFileSync(this.#path, serialized_spans.join('\n') + '\n');
	}
	shutdown() {
		return Promise.resolve();
	}
}

const filesystemSpanExporter = new FilesystemSpanExporter('test/spans.jsonl');
const spanProcessor = new SimpleSpanProcessor({ exporter: filesystemSpanExporter });
export const sdk = new NodeSDK({
	spanProcessors: [spanProcessor]
});
sdk.start();

import { retryable } from 'cloudflare:durable-objects';
import { EmailMessage } from 'cloudflare:email';
import { httpServerHandler } from 'cloudflare:node';
import { PipelineTransformationEntrypoint } from 'cloudflare:pipelines';
import * as sockets from 'cloudflare:sockets';
import { NonRetryableError } from 'cloudflare:workflows';

class Counter {
	static {
		retryable(this.prototype.reset);
	}

	reset() {}
}

export function GET() {
	return Response.json({
		durable: typeof Counter,
		email: typeof EmailMessage,
		node: typeof httpServerHandler,
		pipeline: typeof PipelineTransformationEntrypoint,
		sockets: typeof sockets.connect,
		workflow: typeof NonRetryableError
	});
}

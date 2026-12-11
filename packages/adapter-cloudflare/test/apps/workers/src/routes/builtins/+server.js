import { retryable } from 'cloudflare:durable-objects';
import { EmailMessage } from 'cloudflare:email';
import { httpServerHandler } from 'cloudflare:node';
import { PipelineTransformationEntrypoint } from 'cloudflare:pipelines';
import * as sockets from 'cloudflare:sockets';
import { NonRetryableError } from 'cloudflare:workflows';

export function GET() {
	return Response.json({
		durable: typeof retryable,
		email: new EmailMessage('from@example.com', 'to@example.com', 'body').from,
		node: typeof httpServerHandler,
		pipeline: typeof PipelineTransformationEntrypoint,
		sockets: typeof sockets.connect,
		workflow: new NonRetryableError('example').name
	});
}

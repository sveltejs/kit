import * as durable_objects from 'cloudflare:durable-objects';
import * as email from 'cloudflare:email';
import * as node from 'cloudflare:node';
import * as pipelines from 'cloudflare:pipelines';
import * as sockets from 'cloudflare:sockets';
import * as workers from 'cloudflare:workers';
import * as workflows from 'cloudflare:workflows';

// evaluated during route analysis
class Counter extends workers.DurableObject {
	static {
		durable_objects.retryable(this.prototype.reset);
	}

	reset() {}
}

export function GET() {
	return Response.json({
		'cloudflare:durable-objects': Object.keys(durable_objects),
		'cloudflare:email': Object.keys(email),
		'cloudflare:node': Object.keys(node),
		'cloudflare:pipelines': Object.keys(pipelines),
		'cloudflare:sockets': Object.keys(sockets),
		'cloudflare:workers': Object.keys(workers),
		'cloudflare:workflows': Object.keys(workflows)
	});
}

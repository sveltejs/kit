export function PipelineTransformationEntrypoint() {
	throw new Error('Cannot use cloudflare:pipelines outside the Workers runtime');
}

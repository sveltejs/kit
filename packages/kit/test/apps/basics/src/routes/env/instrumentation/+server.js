import { PRIVATE_DYNAMIC } from '$app/env/private';
import { PUBLIC_DYNAMIC } from '$app/env/public';

export function GET() {
	return Response.json({
		// @ts-expect-error test-only state set by instrumentation
		instrumentation: globalThis.instrumentation_env,
		app: { PRIVATE_DYNAMIC, PUBLIC_DYNAMIC }
	});
}

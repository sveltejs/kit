import { PRIVATE_STATIC } from '$app/env/private';
import { PUBLIC_STATIC } from '$app/env/public';

export function load() {
	return {
		PRIVATE_STATIC,
		PUBLIC_STATIC
	};
}

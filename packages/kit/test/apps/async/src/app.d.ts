declare global {
	interface Window {
		__recomputations: number;
	}

	namespace App {
		interface Locals {
			nested_redirect_user?: { name: string } | null;
		}
	}
}

export {};

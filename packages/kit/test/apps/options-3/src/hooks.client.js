export function init() {
	// @ts-expect-error these are defined in app.html
	document.documentElement.dataset.globals = [ready, defer, deferred, element].join();
}

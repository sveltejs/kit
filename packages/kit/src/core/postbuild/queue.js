/** @param {number} concurrency */
export function queue(concurrency) {
	/** @type {Array<() => any>} */
	const tasks = [];
	const { promise, resolve, reject } = /** @type {PromiseWithResolvers<void>} */ (
		Promise.withResolvers()
	);

	let current = 0;
	let closed = false;

	promise.catch(() => {
		// this is necessary in case a catch handler is never added
		// to the done promise by the user
	});

	async function dequeue() {
		if (current >= concurrency) return;

		const task = tasks.shift();

		if (task) {
			current += 1;

			try {
				await task();
			} catch (error) {
				reject(error);
			}

			current -= 1;
			void dequeue();
		} else if (current === 0) {
			closed = true;
			resolve();
		}
	}

	return {
		/** @param {() => any} fn */
		add: (fn) => {
			if (closed) throw new Error('Cannot add tasks to a queue that has ended');

			tasks.push(fn);
			void dequeue();
		},

		done: () => {
			if (current === 0) {
				closed = true;
				resolve();
			}

			return promise;
		}
	};
}

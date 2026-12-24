// a comment to delete
export const x = true;
export class Counter {
	count = $state(0);
	double = $derived(this.count * 2);
}

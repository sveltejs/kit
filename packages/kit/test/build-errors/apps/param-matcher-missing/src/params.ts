import { defineParams } from '@sveltejs/kit/params';

export const params = defineParams({
	number: (param) => {
		if (/^\d+$/.test(param)) return param;
	}
});

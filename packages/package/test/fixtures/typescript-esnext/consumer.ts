import type { ComponentProps } from 'svelte';
import { Plain, Test2 } from 'test-library';

const js: ComponentProps<typeof Plain> = { foo: true };
const ts: ComponentProps<typeof Test2> = { foo: false };

// @ts-expect-error the JSDoc prop is a boolean
js.foo = 'wrong';
// @ts-expect-error the TypeScript prop is a boolean
ts.foo = 'wrong';

declare const instance: ReturnType<typeof Plain>;
const foo: boolean = instance.getFoo();
// @ts-expect-error the return type isn't any
const wrong: string = instance.getFoo();

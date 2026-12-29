import type { Props } from './foo';
declare const Plain: import('svelte').Component<Props, {
    getFoo: () => boolean;
}, ''>;
type Plain = ReturnType<typeof Plain>;
export default Plain;

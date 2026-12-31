<script>
	import { add } from './add.wasm';
	import image from './image.svg';
	import worker from './worker.js?worker&url';
</script>

<img src={image} alt="" />
<a href={worker}>worker</a>
<p>1 + 2 = {add(1, 2)}</p>

<script>
	import { add } from './add.wasm';
	import image from './image.svg';
</script>

<img src={image} alt="" />
<p>1 + 2 = {add(1, 2)}</p>

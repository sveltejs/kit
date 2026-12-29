await Bun.build({
	entrypoints: ['./custom-server.js'],
	target: 'bun',
	compile: {
		outfile: 'custom-server',
		assets: ['./build/client', './build/prerendered']
	}
});

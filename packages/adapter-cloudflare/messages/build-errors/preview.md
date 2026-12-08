## cloudflare_preview_build_missing

> Deployment config not found at `%file%`, did you run `build` first?

`vite preview` runs the Worker that a previous production build created. That build also writes the deployment config (`.wrangler/deploy/config.json`), which tells the Cloudflare Vite plugin where to find the Worker. Run `vite build` (usually `npm run build`) before `vite preview`, from the same project root.

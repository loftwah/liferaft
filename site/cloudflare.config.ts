import { bindings, defineConfig } from "cf/config";

export default defineConfig({
	worker: {
		name: "liferaft-loftwah",
		compatibilityDate: "2026-11-12",
		entrypoint: "worker.mjs",
		workersDev: false,
		previewUrls: false,
		assets: {
			runWorkerFirst: true,
		},
		domains: [
			"liferaft.loftwah.com",
		],
		env: {
			ASSETS: bindings.assets(),
		},
	},
});

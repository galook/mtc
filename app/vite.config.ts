import { defineConfig } from 'vite';
import { trees } from './server/canopy.ts';
import { film } from './server/film.ts';
import { geo } from './server/geo.ts';
export default defineConfig({ plugins: [trees(), geo(), film()], server: { host: 'localhost' }, worker: { format: 'es' }, build: { target: 'es2023', chunkSizeWarningLimit: 4000 }, optimizeDeps: { include: ['three/webgpu', 'three/tsl', 'maplibre-gl'] } });

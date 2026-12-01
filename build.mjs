import { cp, mkdir } from 'node:fs/promises';

const output = new URL('./dist/', import.meta.url);
await mkdir(output, { recursive: true });
await mkdir(new URL('./assets/', output), { recursive: true });
await cp(new URL('./index.html', import.meta.url), new URL('./index.html', output));
await cp(new URL('./history-data.js', import.meta.url), new URL('./history-data.js', output));
await cp(new URL('./reporting.js', import.meta.url), new URL('./reporting.js', output));
await cp(new URL('./pptx-renderer.js', import.meta.url), new URL('./pptx-renderer.js', output));
await cp(new URL('./assets/', import.meta.url), new URL('./assets/', output), { recursive: true });
await cp(new URL('./node_modules/pptxgenjs/dist/pptxgen.bundle.js', import.meta.url), new URL('./assets/pptxgen.bundle.js', output));

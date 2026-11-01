import { cp, mkdir, writeFile } from 'node:fs/promises';

const output = new URL('./dist/', import.meta.url);
await mkdir(output, { recursive: true });
await cp(new URL('./index.html', import.meta.url), new URL('./index.html', output));
await cp(new URL('./history-data.js', import.meta.url), new URL('./history-data.js', output));
await cp(new URL('./assets/', import.meta.url), new URL('./assets/', output), { recursive: true });
await writeFile(new URL('./_routes.json', output), JSON.stringify({
  version: 1,
  include: ['/api', '/history-data.js'],
  exclude: []
}, null, 2) + '\n');

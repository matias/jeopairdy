import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { mkdirSync, writeFileSync } from 'node:fs';
mkdirSync('dist', { recursive: true });
for (const name of ['main', 'preload', 'display', 'phone']) {
  const web = ['display', 'phone'].includes(name);
  await build({
    entryPoints: ['src/' + name + (web ? '.tsx' : '.ts')],
    bundle: true,
    tsconfig: 'tsconfig.json',
    jsx: 'automatic',
    platform: web ? 'browser' : 'node',
    external: web ? [] : ['electron', 'bufferutil', 'utf-8-validate'],
    outfile: 'dist/' + name + (web ? '.js' : '.cjs'),
    loader: { '.ttf': 'dataurl', '.otf': 'dataurl' },
    define: {
      LOCAL_AUDIO: JSON.stringify(pathToFileURL('../public/jeopardy/').href),
      'process.env.NODE_ENV': '"production"',
    },
  });
  if (web)
    writeFileSync(
      'dist/' + name + '.html',
      `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta http-equiv="Content-Security-Policy" content="default-src 'self'; img-src 'self' data:; font-src 'self' data:; media-src 'self' file:; style-src 'self' 'unsafe-inline'; connect-src 'self' ws:"><title>Jeopairdy</title><link rel="stylesheet" href="${name}.css"><div id="root"></div><script src="${name}.js"></script></html>`,
    );
}

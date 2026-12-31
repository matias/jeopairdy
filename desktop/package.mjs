import manifest from './package.json' with { type: 'json' };
import { createRequire } from 'node:module';
import {
  cpSync,
  existsSync,
  mkdirSync,
  renameSync,
  writeFileSync,
  copyFileSync,
} from 'node:fs';
import { execFileSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
const require = createRequire(import.meta.url);
if (process.platform !== 'darwin') throw Error('Package on macOS');
const source = resolve(dirname(require('electron')), '../..');
const directory = process.env.JEOPAIRDY_RELEASE_DIR || 'release';
const output = resolve(directory, 'Jeopairdy.app');
const pkg = output + '.new';
if (existsSync(pkg)) throw Error('An unfinished build exists at ' + pkg);
mkdirSync(directory, { recursive: true });
execFileSync('ditto', [source, pkg]);
const contents = pkg + '/Contents',
  resources = contents + '/Resources',
  info = contents + '/Info.plist';
renameSync(
  resources + '/default_app.asar',
  resolve(directory, 'default_app.asar'),
);
renameSync(contents + '/MacOS/Electron', contents + '/MacOS/Jeopairdy');
const iconset = resolve(directory, 'Jeopairdy.iconset');
mkdirSync(iconset, { recursive: true });
for (const size of [16, 32, 128, 256, 512]) {
  for (const scale of [1, 2]) {
    const pixels = String(size * scale);
    const file =
      'icon_' + size + 'x' + size + (scale === 2 ? '@2x' : '') + '.png';
    execFileSync('sips', [
      '-z',
      pixels,
      pixels,
      'assets/Jeopairdy.png',
      '--out',
      resolve(iconset, file),
    ]);
  }
}
execFileSync('iconutil', [
  '-c',
  'icns',
  iconset,
  '-o',
  resources + '/Jeopairdy.icns',
]);
for (const [k, v] of Object.entries({
  CFBundleIconFile: 'Jeopairdy.icns',
  CFBundleIdentifier: 'app.jeopairdy.desktop',
  CFBundleName: 'Jeopairdy',
  CFBundleExecutable: 'Jeopairdy',
  CFBundleDisplayName: 'Jeopairdy',
  CFBundleVersion: manifest.version,
  CFBundleShortVersionString: manifest.version,
  NSLocalNetworkUsageDescription:
    'Host Jeopairdy and connect nearby players on your Wi-Fi network.',
})) {
  execFileSync('plutil', ['-replace', k, '-string', v, info]);
}
cpSync('dist', resources + '/app', { recursive: true });
writeFileSync(
  resources + '/app/package.json',
  JSON.stringify({
    name: 'Jeopairdy',
    main: 'main.cjs',
    version: manifest.version,
  }),
);
for (const file of ['LICENSE', 'LICENSES.chromium.html'])
  copyFileSync(resolve(source, '..', file), resources + '/' + file);
execFileSync('codesign', ['--force', '--deep', '--sign', '-', pkg]);
execFileSync('codesign', ['--verify', '--deep', '--strict', pkg]);
if (existsSync(output)) renameSync(output, output + '.previous-' + Date.now());
renameSync(pkg, output);
console.log(output);

import { execFileSync } from 'node:child_process';
import {
  mkdtempSync,
  mkdirSync,
  symlinkSync,
  renameSync,
  rmSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
const directory = resolve(process.env.JEOPAIRDY_RELEASE_DIR || 'release');
const stage = mkdtempSync(join(directory, '.dmg-'));
const volume = join(stage, 'volume');
const filename = 'Jeopairdy-' + process.arch + '.dmg';
const image = join(stage, filename);
try {
  mkdirSync(volume);
  execFileSync('ditto', [
    join(directory, 'Jeopairdy.app'),
    join(volume, 'Jeopairdy.app'),
  ]);
  symlinkSync('/Applications', join(volume, 'Applications'));
  execFileSync(
    'hdiutil',
    [
      'create',
      '-volname',
      'Jeopairdy',
      '-srcfolder',
      volume,
      '-format',
      'UDZO',
      '-fs',
      'HFS+',
      image,
    ],
    { stdio: 'inherit' },
  );
  execFileSync('hdiutil', ['verify', image], { stdio: 'inherit' });
  renameSync(image, join(directory, filename));
  console.log(join(directory, filename));
} finally {
  rmSync(stage, { recursive: true, force: true });
}

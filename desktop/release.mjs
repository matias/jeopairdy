import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import manifest from './package.json' with { type: 'json' };

const [mode, id, existing, ...extra] = process.argv.slice(2);
if (process.platform !== 'darwin') throw Error('Run on macOS.');
if (
  extra.length ||
  (mode === '--resume'
    ? !id || !existing
    : (mode && mode !== '--sign-only') || id)
)
  throw Error(
    'Usage: node release.mjs [--sign-only | --resume SUBMISSION_ID IMAGE.dmg]',
  );
const profile = process.env.JEOPAIRDY_NOTARY_PROFILE || 'Jeopairdy';
const run = (tool, ...args) => execFileSync(tool, args, { stdio: 'inherit' });
const read = (tool, ...args) =>
  execFileSync(tool, args, {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'inherit'],
  });
const notary = (action, target) =>
  JSON.parse(
    read(
      'xcrun',
      'notarytool',
      action,
      target,
      '--keychain-profile',
      profile,
      '--output-format',
      'json',
    ),
  );

function identity() {
  const requested = process.env.JEOPAIRDY_SIGN_IDENTITY;
  const identities = read(
    'security',
    'find-identity',
    '-v',
    '-p',
    'codesigning',
  )
    .split('\n')
    .map((line) =>
      line.match(/\b([A-F0-9]{40}) "((?:Developer ID Application: )[^"]+)"/i),
    )
    .filter(
      (m) => m && (!requested || m[1] === requested || m[2] === requested),
    );
  if (identities.length !== 1)
    throw Error(
      'Select one valid Developer ID Application certificate with JEOPAIRDY_SIGN_IDENTITY.',
    );
  console.log('Signing with', identities[0][2]);
  return identities[0][1];
}
function build() {
  const certificate = identity();
  const root = resolve(process.env.JEOPAIRDY_RELEASE_DIR || 'release');
  mkdirSync(root, { recursive: true });
  const dir = mkdtempSync(join(root, 'signed-' + manifest.version + '-'));
  process.env.JEOPAIRDY_RELEASE_DIR = dir;
  console.log('Release directory', dir);
  run('pnpm', 'test');
  run('pnpm', 'package');
  const app = join(dir, 'Jeopairdy.app');
  const frameworks = join(app, 'Contents/Frameworks');
  const sign = (path, ...args) =>
    run(
      'codesign',
      '--force',
      '--timestamp',
      '--sign',
      certificate,
      ...args,
      path,
    );
  const runtime = ['--options', 'runtime'];
  // Sign leaf code before its enclosing framework, then helpers and the app.
  const electron = join(frameworks, 'Electron Framework.framework/Versions/A');
  for (const file of readdirSync(join(electron, 'Libraries')).filter((f) =>
    f.endsWith('.dylib'),
  ))
    sign(join(electron, 'Libraries', file), ...runtime);
  sign(join(electron, 'Helpers/chrome_crashpad_handler'), ...runtime);
  sign(
    join(frameworks, 'Squirrel.framework/Versions/A/Resources/ShipIt'),
    ...runtime,
  );
  const bundles = readdirSync(frameworks);
  for (const file of bundles.filter((f) => f.endsWith('.framework')))
    sign(join(frameworks, file), ...runtime);
  for (const file of [
    ...bundles
      .filter((f) => f.endsWith('.app'))
      .map((f) => join(frameworks, f)),
    app,
  ])
    sign(file, ...runtime, '--entitlements', 'assets/entitlements.plist');
  run('codesign', '--verify', '--deep', '--strict', app);
  run('node', 'dmg.mjs');
  const image = join(dir, 'Jeopairdy-' + process.arch + '.dmg');
  sign(image);
  run('codesign', '--verify', '--strict', image);
  return image;
}
function finish(submission, image) {
  console.log('Submission', submission, 'for', image);
  console.log(
    'Resume with: pnpm --dir desktop release:mac --resume',
    submission,
    JSON.stringify(image),
  );
  run(
    'xcrun',
    'notarytool',
    'wait',
    submission,
    '--keychain-profile',
    profile,
    '--timeout',
    '30m',
  );
  const { status } = notary('info', submission);
  if (status !== 'Accepted')
    throw Error(
      'Notarization status: ' +
        status +
        '. Inspect with xcrun notarytool log ' +
        submission +
        ' -p ' +
        profile,
    );
  run('xcrun', 'stapler', 'staple', image);
  run('xcrun', 'stapler', 'validate', image);
  run('codesign', '--verify', '--strict', image);
  run('hdiutil', 'verify', image);
  run(
    'spctl',
    '--assess',
    '--type',
    'open',
    '--context',
    'context:primary-signature',
    '--verbose=4',
    image,
  );
  run('shasum', '-a', '256', image);
  console.log('Notarized DMG', image);
}
if (mode === '--resume') finish(id, resolve(existing));
else {
  const image = build();
  if (mode === '--sign-only') console.log('Signed only', image);
  else {
    const submission = notary('submit', image);
    if (!submission.id) throw Error('Missing Apple submission ID.');
    writeFileSync(
      image + '.submission.json',
      JSON.stringify(submission, null, 2),
    );
    finish(submission.id, image);
  }
}

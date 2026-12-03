// Builds native/matching and copies the shared library to native/matching/matching.node.
import { spawnSync } from 'node:child_process';
import { copyFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const crateDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'native', 'matching');
const libraryByPlatform = {
  linux: 'libseleto_matching.so',
  darwin: 'libseleto_matching.dylib',
  win32: 'seleto_matching.dll',
};
const library = libraryByPlatform[process.platform];
if (!library) {
  console.error(`Unsupported platform: ${process.platform}`);
  process.exit(1);
}

const targetDir = process.env.CARGO_TARGET_DIR ?? join(crateDir, 'target');
const build = spawnSync('cargo', ['build', '--release', '--locked'], {
  cwd: crateDir,
  stdio: 'inherit',
  env: { ...process.env, CARGO_TARGET_DIR: targetDir },
});
if (build.status !== 0) process.exit(build.status ?? 1);

copyFileSync(join(targetDir, 'release', library), join(crateDir, 'matching.node'));
console.log('native/matching/matching.node ready');

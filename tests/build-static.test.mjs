import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { execFileSync, spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const ownerManifestName = '.dist-build-manifest.json';
const ownerId = 'kabul-art-static-output-v1';

function createCleanCheckout() {
  const fixture = mkdtempSync(join(tmpdir(), 'kabul-art-static-build-'));
  const trackedPaths = execFileSync('git', ['ls-files', '-z'], {
    cwd: root,
    encoding: 'utf8',
  }).split('\0').filter(Boolean);

  for (const relativePath of trackedPaths) {
    const source = join(root, relativePath);
    const destination = join(fixture, relativePath);
    mkdirSync(dirname(destination), { recursive: true });
    copyFileSync(source, destination);
  }
  return fixture;
}

function runBuild(fixture) {
  return spawnSync(process.execPath, ['scripts/build-static.mjs'], {
    cwd: fixture,
    encoding: 'utf8',
  });
}

function assertBuildSucceeded(result) {
  assert.equal(result.status, 0, result.stderr || result.stdout);
  assert.match(result.stdout, /Static build complete:/);
}

function digest(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

function withCheckout(run) {
  const fixture = createCleanCheckout();
  try {
    run(fixture);
  } finally {
    rmSync(fixture, { recursive: true, force: true });
  }
}

test('static build handles clean and pre-created empty publish directories', (t) => {
  t.test('clean checkout without dist or manifest', () => withCheckout((fixture) => {
    assert.equal(existsSync(join(fixture, 'dist')), false);
    assert.equal(existsSync(join(fixture, ownerManifestName)), false);
    assertBuildSucceeded(runBuild(fixture));
    assert.ok(existsSync(join(fixture, 'dist/index.html')));
    assert.ok(existsSync(join(fixture, ownerManifestName)));
  }));

  t.test('empty publish directory created by the build host', () => withCheckout((fixture) => {
    mkdirSync(join(fixture, 'dist'));
    assertBuildSucceeded(runBuild(fixture));
    assert.ok(existsSync(join(fixture, 'dist/index.html')));
    assert.ok(existsSync(join(fixture, ownerManifestName)));
  }));
});

test('static build supports consecutive reproducible builds', () => withCheckout((fixture) => {
  assertBuildSucceeded(runBuild(fixture));
  const manifestPath = join(fixture, ownerManifestName);
  const firstManifest = readFileSync(manifestPath);
  const firstIndex = readFileSync(join(fixture, 'dist/index.html'));

  assertBuildSucceeded(runBuild(fixture));
  assert.deepEqual(readFileSync(manifestPath), firstManifest);
  assert.deepEqual(readFileSync(join(fixture, 'dist/index.html')), firstIndex);
}));

test('static build replaces stale output only when the ownership manifest verifies it', () => withCheckout((fixture) => {
  assertBuildSucceeded(runBuild(fixture));
  const manifestPath = join(fixture, ownerManifestName);
  const staleFile = join(fixture, 'dist/retired-generated-page.html');
  const staleBytes = Buffer.from('<!doctype html><title>Retired generated page</title>\n');
  writeFileSync(staleFile, staleBytes);
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  manifest.files['retired-generated-page.html'] = digest(staleBytes);
  writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);

  assertBuildSucceeded(runBuild(fixture));
  assert.equal(existsSync(staleFile), false);
  assert.equal(
    Object.hasOwn(JSON.parse(readFileSync(manifestPath, 'utf8')).files, 'retired-generated-page.html'),
    false,
  );
}));

test('static build preserves output when an ownership manifest is missing or mismatched', (t) => {
  t.test('missing manifest with nonempty dist', () => withCheckout((fixture) => {
    assertBuildSucceeded(runBuild(fixture));
    const indexPath = join(fixture, 'dist/index.html');
    const originalIndex = readFileSync(indexPath);
    rmSync(join(fixture, ownerManifestName));

    const result = runBuild(fixture);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /exists without its ownership manifest/);
    assert.deepEqual(readFileSync(indexPath), originalIndex);
  }));

  t.test('manifest digest mismatch', () => withCheckout((fixture) => {
    assertBuildSucceeded(runBuild(fixture));
    const manifestPath = join(fixture, ownerManifestName);
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
    manifest.files['index.html'] = '0'.repeat(64);
    writeFileSync(manifestPath, JSON.stringify(manifest));

    const result = runBuild(fixture);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /Generated file was modified: index\.html/);
    assert.ok(existsSync(join(fixture, 'dist/index.html')));
  }));
});

test('static build refuses to replace unrelated files in dist without a manifest', () => withCheckout((fixture) => {
  const distPath = join(fixture, 'dist');
  mkdirSync(distPath);
  const unrelatedPath = join(distPath, 'owner-notes.txt');
  writeFileSync(unrelatedPath, 'Keep this user-owned file.\n');

  const result = runBuild(fixture);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /exists without its ownership manifest and contains files/);
  assert.equal(readFileSync(unrelatedPath, 'utf8'), 'Keep this user-owned file.\n');
  assert.deepEqual(readdirSync(distPath), ['owner-notes.txt']);
}));

test('production output manifest and approved artwork status survive a clean build', () => withCheckout((fixture) => {
  assertBuildSucceeded(runBuild(fixture));
  const distPath = join(fixture, 'dist');
  const manifest = JSON.parse(readFileSync(join(fixture, ownerManifestName), 'utf8'));
  assert.equal(manifest.owner, ownerId);
  assert.ok(Object.keys(manifest.files).length > 50);
  for (const [filePath, expectedDigest] of Object.entries(manifest.files)) {
    assert.equal(digest(readFileSync(join(distPath, filePath))), expectedDigest, filePath);
  }

  for (const [slug, image] of [
    ['golden-horizon', 'abstract-2-canvas.png'],
    ['amber-drift', 'amber-drift.png'],
    ['still-waters', 'still-waters.png'],
    ['ivory-harmony', 'ivory-harmony.webp'],
    ['earth-harmony', 'earth-harmony-set.webp.png'],
    ['liminal-equilibrium', 'liminal-equilibrium.png'],
  ]) {
    const html = readFileSync(join(distPath, `${slug}.html`), 'utf8');
    assert.ok(html.includes(image), `${slug} must publish its approved original`);
  }
  for (const slug of ['veiled-memories', 'echoes-of-dawn', 'quiet-horizon', 'velvet-silence', 'midnight-bloom']) {
    const html = readFileSync(join(distPath, `${slug}.html`), 'utf8');
    assert.match(html, /data-artwork-status="photo-pending"/);
    assert.match(html, /Photography coming soon/);
    assert.match(html, /purchase requests paused until original photography is verified/i);
    assert.doesNotMatch(html, /\bdata-add-to-cart\b/);
  }
}));

import {
  closeSync,
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  readdirSync,
  realpathSync,
  renameSync,
  rmdirSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { createHash, randomUUID } from 'node:crypto';
import { dirname, isAbsolute, join, posix, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = realpathSync(fileURLToPath(new URL('../', import.meta.url)));
const DIST = join(ROOT, 'dist');
const OWNER_MANIFEST = join(ROOT, '.dist-build-manifest.json');
const LOCK_FILE = join(ROOT, '.dist-build.lock');
const JOURNAL_FILE = join(ROOT, '.dist-build-journal.json');
const OWNER_ID = 'kabul-art-static-output-v1';
const JOURNAL_OWNER_ID = 'kabul-art-static-promotion-v1';
const STAGE_PREFIX = '.dist-build-stage-';
const BACKUP_PREFIX = '.dist-build-backup-';
const CANONICAL_ORIGIN = 'https://kabulart.ca';

const NON_ARTWORK_PAGES = [
  'index.html',
  'checkout.html',
  '404.html',
  'shipping-returns.html',
  'privacy-policy.html',
  'terms.html',
];
const PUBLIC_IMAGE_DIRECTORIES = ['images/Logo', 'images/optimized', 'images/paintings'];
const PUBLIC_IMAGE_EXTENSIONS = new Set([
  '.avif',
  '.gif',
  '.ico',
  '.jpeg',
  '.jpg',
  '.png',
  '.svg',
  '.webp',
]);
const PUBLIC_SUPPORT_FILES = [
  'styles.css',
  'script.js',
  'sitemap.xml',
  'robots.txt',
  '_redirects',
];
const ARTWORK_PAGE_FILES = discoverArtworkPageFiles();
const EXPECTED_ARTWORK_SLUGS = ARTWORK_PAGE_FILES.map((file) => file.slice(0, -5));
const PUBLIC_PAGES = [...NON_ARTWORK_PAGES, ...ARTWORK_PAGE_FILES];
const PUBLIC_ASSETS = discoverPublicAssets();
const PUBLIC_FILES = [
  ...PUBLIC_PAGES,
  ...PUBLIC_SUPPORT_FILES,
  ...PUBLIC_ASSETS,
].sort();
const PUBLIC_FILE_SET = new Set(PUBLIC_FILES);
const EXPECTED_SITEMAP_NON_ARTWORK_PATHS = [
  '',
  'shipping-returns.html',
  'privacy-policy.html',
  'terms.html',
];
const EXPECTED_SITEMAP_URLS = [
  ...EXPECTED_SITEMAP_NON_ARTWORK_PATHS.map((path) => `${CANONICAL_ORIGIN}/${path}`),
  ...EXPECTED_ARTWORK_SLUGS.map((slug) => `${CANONICAL_ORIGIN}/${slug}.html`),
];
const HTML_REFERENCE_PATTERN =
  /\b(src|href|poster|srcset|data-image|data-main-image|data-lightbox-src|data-gallery-src)\s*=\s*(["'])(.*?)\2/gi;
const LOCAL_REFERENCE_EXTENSIONS = new Set([
  '.avif',
  '.css',
  '.gif',
  '.html',
  '.ico',
  '.jpeg',
  '.jpg',
  '.js',
  '.otf',
  '.png',
  '.svg',
  '.ttf',
  '.webp',
  '.woff',
  '.woff2',
]);

function fail(message) {
  throw new Error(message);
}

function isWithin(parent, candidate) {
  const pathFromParent = relative(parent, candidate);
  return (
    pathFromParent === '' ||
    (pathFromParent !== '..' &&
      !pathFromParent.startsWith(`..${sep}`) &&
      !isAbsolute(pathFromParent))
  );
}

function assertDirectory(path, label) {
  const stat = lstatSync(path);
  if (stat.isSymbolicLink() || !stat.isDirectory()) {
    fail(`${label} is not a regular directory.`);
  }
  if (!isWithin(ROOT, realpathSync(path))) {
    fail(`${label} resolves outside the repository.`);
  }
}

function assertSafeSourceFile(relativePath) {
  const parts = relativePath.split('/');
  if (
    isAbsolute(relativePath) ||
    parts.some((part) => part === '' || part === '.' || part === '..')
  ) {
    fail(`Invalid allowlist path: ${relativePath}`);
  }

  let currentPath = ROOT;
  for (const [index, part] of parts.entries()) {
    currentPath = join(currentPath, part);
    let stat;
    try {
      stat = lstatSync(currentPath);
    } catch (error) {
      if (error.code === 'ENOENT') {
        fail(`Required public file is missing: ${relativePath}`);
      }
      throw error;
    }

    if (stat.isSymbolicLink()) {
      fail(`Symbolic links are not allowed in public sources: ${relativePath}`);
    }
    if (index < parts.length - 1 && !stat.isDirectory()) {
      fail(`Public source path component is not a directory: ${relativePath}`);
    }
    if (index === parts.length - 1 && !stat.isFile()) {
      fail(`Required public source is not a regular file: ${relativePath}`);
    }
  }

  const realPath = realpathSync(currentPath);
  if (!isWithin(ROOT, realPath)) {
    fail(`Public source resolves outside the repository: ${relativePath}`);
  }
  return currentPath;
}

function discoverArtworkPageFiles() {
  const pages = [];
  for (const entry of readdirSync(ROOT, { withFileTypes: true })) {
    if (!entry.name.endsWith('.html')) continue;
    if (entry.isSymbolicLink()) {
      fail(`Symbolic links are not allowed for HTML sources: ${entry.name}`);
    }
    if (!entry.isFile()) continue;

    const html = readFileSync(join(ROOT, entry.name), 'utf8');
    const bodyAttributes = html.match(/<body\b([^>]*)>/i)?.[1] || '';
    const slug = bodyAttributes.match(/\bdata-artwork-slug\s*=\s*(["'])(.*?)\1/i)?.[2];
    const artworkStatus = bodyAttributes.match(/\bdata-artwork-status\s*=\s*(["'])(.*?)\1/i)?.[2] || 'available';
    const photoPending = artworkStatus === 'photo-pending';
    const jsonLdScripts = [...html.matchAll(
      /<script\b[^>]*type\s*=\s*(["'])application\/ld\+json\1[^>]*>([\s\S]*?)<\/script\s*>/gi,
    )];
    const schemaRecords = [];
    for (const [, , source] of jsonLdScripts) {
      try {
        const parsed = JSON.parse(source);
        schemaRecords.push(...(Array.isArray(parsed['@graph']) ? parsed['@graph'] : [parsed]));
      } catch (error) {
        fail(`Invalid JSON-LD in ${entry.name}: ${error.message}`);
      }
    }
    const artworkSchema = schemaRecords.find((record) => {
      const types = Array.isArray(record?.['@type']) ? record['@type'] : [record?.['@type']];
      return types.includes('Product') && types.includes('VisualArtwork');
    });

    if (!slug) {
      if (artworkSchema) {
        fail(`Artwork structured data is missing data-artwork-slug: ${entry.name}`);
      }
      continue;
    }
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) || entry.name !== `${slug}.html`) {
      fail(`Artwork slug must match its lowercase HTML filename: ${entry.name} (${slug})`);
    }
    if (!artworkSchema) {
      fail(`Artwork page is missing Product/VisualArtwork structured data: ${entry.name}`);
    }

    const canonicalTag = [...html.matchAll(/<link\b[^>]*>/gi)]
      .map(([tag]) => tag)
      .find((tag) => /\brel\s*=\s*(["'])canonical\1/i.test(tag));
    const canonical = canonicalTag?.match(/\bhref\s*=\s*(["'])(.*?)\1/i)?.[2];
    if (canonical !== `${CANONICAL_ORIGIN}/${entry.name}` || artworkSchema.url !== canonical) {
      fail(`Artwork canonical and structured-data URLs must match ${entry.name}.`);
    }
    const offer = Array.isArray(artworkSchema.offers)
      ? artworkSchema.offers[0]
      : artworkSchema.offers;
    if (
      !artworkSchema.name ||
      !artworkSchema.description ||
      (!photoPending && !artworkSchema.image) ||
      !offer ||
      !Number.isFinite(Number(offer.price)) ||
      Number(offer.price) <= 0 ||
      offer.priceCurrency !== 'CAD' ||
      !offer.availability
    ) {
      fail(`Artwork page has incomplete structured product data: ${entry.name}`);
    }
    if (photoPending && offer.availability !== 'https://schema.org/OutOfStock') {
      fail(`Photo-pending artwork must not be offered for purchase: ${entry.name}`);
    }
    pages.push(entry.name);
  }
  if (pages.length === 0) fail('No public artwork pages were discovered.');
  return pages.sort();
}

function discoverPublicAssets() {
  const assets = [];
  const visit = (directory) => {
    const directoryPath = join(ROOT, ...directory.split('/'));
    assertDirectory(directoryPath, `Public image directory ${directory}`);
    for (const entry of readdirSync(directoryPath, { withFileTypes: true })) {
      const relativePath = `${directory}/${entry.name}`;
      const fullPath = join(directoryPath, entry.name);
      const stat = lstatSync(fullPath);
      if (stat.isSymbolicLink()) {
        fail(`Symbolic links are not allowed in public image assets: ${relativePath}`);
      }
      if (stat.isDirectory()) {
        visit(relativePath);
      } else if (stat.isFile()) {
        const extension = entry.name.slice(entry.name.lastIndexOf('.')).toLowerCase();
        if (!PUBLIC_IMAGE_EXTENSIONS.has(extension)) {
          fail(`Unsupported file in public image directory: ${relativePath}`);
        }
        assets.push(relativePath);
      } else {
        fail(`Unexpected non-file public image asset: ${relativePath}`);
      }
    }
  };

  for (const directory of PUBLIC_IMAGE_DIRECTORIES) visit(directory);
  return assets.sort();
}

function hash(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

function listOutputTree(directory, relativeDirectory = '') {
  const files = [];
  const directories = [];

  for (const entry of readdirSync(directory, { withFileTypes: true }).sort((a, b) =>
    a.name.localeCompare(b.name),
  )) {
    const relativePath = relativeDirectory
      ? `${relativeDirectory}/${entry.name}`
      : entry.name;
    const fullPath = join(directory, entry.name);
    const stat = lstatSync(fullPath);

    if (stat.isSymbolicLink()) {
      fail(`Unexpected symbolic link in generated output: ${relativePath}`);
    }
    if (stat.isDirectory()) {
      directories.push(relativePath);
      const nested = listOutputTree(fullPath, relativePath);
      files.push(...nested.files);
      directories.push(...nested.directories);
    } else if (stat.isFile()) {
      files.push(relativePath);
    } else {
      fail(`Unexpected non-file output: ${relativePath}`);
    }
  }

  return { files, directories };
}

function expectedDirectories(filePaths) {
  const directories = new Set();
  for (const filePath of filePaths) {
    let directory = dirname(filePath);
    while (directory !== '.') {
      directories.add(directory.split(sep).join('/'));
      directory = dirname(directory);
    }
  }
  return [...directories].sort();
}

function readManifestAt(path, optional = false) {
  if (!existsSync(path)) {
    if (optional) return null;
    fail(`Ownership manifest is missing: ${path}`);
  }
  const stat = lstatSync(path);
  if (stat.isSymbolicLink() || !stat.isFile()) {
    fail(`Ownership manifest is not a regular file: ${path}`);
  }

  let manifest;
  try {
    manifest = JSON.parse(readFileSync(path, 'utf8'));
  } catch (error) {
    fail(`Ownership manifest is invalid at ${path}: ${error.message}`);
  }
  if (
    manifest.owner !== OWNER_ID ||
    !manifest.files ||
    typeof manifest.files !== 'object' ||
    Array.isArray(manifest.files)
  ) {
    fail(`Ownership manifest is not recognized at ${path}.`);
  }
  for (const [filePath, digest] of Object.entries(manifest.files)) {
    if (
      !isSafeOwnedOutputPath(filePath) ||
      typeof digest !== 'string' ||
      !/^[a-f0-9]{64}$/.test(digest)
    ) {
      fail(`Unexpected ownership-manifest entry at ${path}: ${filePath}`);
    }
  }
  return manifest;
}

function isSafeOwnedOutputPath(filePath) {
  if (
    typeof filePath !== 'string' ||
    isAbsolute(filePath) ||
    filePath.includes('\\') ||
    posix.normalize(filePath) !== filePath
  ) {
    return false;
  }
  const parts = filePath.split('/');
  if (parts.some((part) => part === '' || part === '.' || part === '..')) return false;

  if (parts.length === 1) {
    return (
      NON_ARTWORK_PAGES.includes(filePath) ||
      PUBLIC_SUPPORT_FILES.includes(filePath) ||
      (/^[a-z0-9]+(?:-[a-z0-9]+)*\.html$/.test(filePath) &&
        !/(?:^|\/)(?:admin|login|dashboard|add-painting|edit-painting|artwork-template)(?:[-.]|$)/i.test(filePath))
    );
  }

  const directory = parts.slice(0, -1).join('/');
  const extension = filePath.slice(filePath.lastIndexOf('.')).toLowerCase();
  return (
    PUBLIC_IMAGE_DIRECTORIES.some((publicDirectory) =>
      directory === publicDirectory || directory.startsWith(`${publicDirectory}/`),
    ) &&
    PUBLIC_IMAGE_EXTENSIONS.has(extension)
  );
}

function verifyOwnedTree(directory, manifest) {
  assertDirectory(directory, 'Generated output');
  const tree = listOutputTree(directory);
  const actualFiles = tree.files.sort();
  const expectedFiles = Object.keys(manifest.files).sort();
  if (JSON.stringify(actualFiles) !== JSON.stringify(expectedFiles)) {
    fail('Generated file set differs from its ownership manifest.');
  }

  const actualDirectories = tree.directories.sort();
  if (
    JSON.stringify(actualDirectories) !==
    JSON.stringify(expectedDirectories(expectedFiles))
  ) {
    fail('Generated output contains unexpected directories.');
  }

  let totalBytes = 0;
  for (const filePath of expectedFiles) {
    const bytes = readFileSync(join(directory, ...filePath.split('/')));
    if (hash(bytes) !== manifest.files[filePath]) {
      fail(`Generated file was modified: ${filePath}`);
    }
    totalBytes += bytes.length;
  }
  return { files: actualFiles, totalBytes };
}

function removeVerifiedTree(directory, manifest) {
  verifyOwnedTree(directory, manifest);
  const ownedFiles = Object.keys(manifest.files).sort();
  for (const filePath of ownedFiles) {
    unlinkSync(join(directory, ...filePath.split('/')));
  }
  for (const directoryPath of expectedDirectories(ownedFiles).reverse()) {
    rmdirSync(join(directory, ...directoryPath.split('/')));
  }
  rmdirSync(directory);
}

function localReferencePath(rawReference, sourceFile) {
  const reference = rawReference.trim();
  if (
    !reference ||
    reference.startsWith('#') ||
    reference.startsWith('//') ||
    /^(?:[a-z][a-z\d+.-]*:)/i.test(reference)
  ) {
    return null;
  }

  let pathname;
  try {
    pathname = decodeURIComponent(reference.split(/[?#]/, 1)[0]);
  } catch {
    fail(`Invalid URL encoding in ${sourceFile}: ${reference}`);
  }
  if (!pathname || pathname === '/') return 'index.html';

  const normalized = posix.normalize(pathname.replace(/^\/+/, ''));
  if (normalized === '..' || normalized.startsWith('../')) {
    fail(`Local reference escapes the public root in ${sourceFile}: ${reference}`);
  }
  const extension = normalized.slice(normalized.lastIndexOf('.')).toLowerCase();
  if (!LOCAL_REFERENCE_EXTENSIONS.has(extension)) return null;
  return normalized;
}

function addLocalReference(references, rawReference, sourceFile) {
  const path = localReferencePath(rawReference, sourceFile);
  if (path) references.push({ path, sourceFile, rawReference });
}

function validateSourceReferences(sourceBytes) {
  const references = [];

  for (const sourceFile of PUBLIC_PAGES) {
    const html = sourceBytes.get(sourceFile).toString('utf8');
    for (const match of html.matchAll(HTML_REFERENCE_PATTERN)) {
      const attribute = match[1].toLowerCase();
      const values =
        attribute === 'srcset'
          ? match[3].split(',').map((candidate) => candidate.trim().split(/\s+/, 1)[0])
          : [match[3]];
      for (const value of values) {
        addLocalReference(references, value, sourceFile);
      }
    }
  }

  const css = sourceBytes.get('styles.css').toString('utf8');
  for (const match of css.matchAll(/url\(\s*(['"]?)(.*?)\1\s*\)/gi)) {
    addLocalReference(references, match[2], 'styles.css');
  }

  const javascript = sourceBytes.get('script.js').toString('utf8');
  const imagePathPattern =
    /\/?images\/[a-z0-9_.%/ -]+\.(?:avif|gif|png|jpe?g|webp|svg|ico)(?:[?#][^\s"'`<>]*)?/gi;
  for (const match of javascript.matchAll(imagePathPattern)) {
    addLocalReference(references, match[0], 'script.js');
  }

  for (const { path, sourceFile, rawReference } of references) {
    if (!PUBLIC_FILE_SET.has(path)) {
      fail(`Referenced public file is not allowlisted: ${sourceFile} -> ${rawReference}`);
    }
    if (!sourceBytes.has(path)) {
      fail(`Referenced local file is missing: ${sourceFile} -> ${rawReference} (${path})`);
    }
  }
}

function decodeXmlText(value) {
  const invalidEntity = value.replace(
    /&(?:amp|lt|gt|quot|apos|#\d+|#x[0-9a-f]+);/gi,
    '',
  );
  if (invalidEntity.includes('&')) {
    fail(`Sitemap location contains an invalid XML entity: ${value}`);
  }
  return value.replace(
    /&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi,
    (entity, name) => {
      const normalized = name.toLowerCase();
      if (normalized === 'amp') return '&';
      if (normalized === 'lt') return '<';
      if (normalized === 'gt') return '>';
      if (normalized === 'quot') return '"';
      if (normalized === 'apos') return "'";
      const codePoint = normalized.startsWith('#x')
        ? Number.parseInt(normalized.slice(2), 16)
        : Number.parseInt(normalized.slice(1), 10);
      if (!Number.isInteger(codePoint) || codePoint < 0 || codePoint > 0x10ffff) {
        fail(`Sitemap location contains an invalid XML character reference: ${entity}`);
      }
      return String.fromCodePoint(codePoint);
    },
  );
}

function validateSitemap(xml) {
  const urlsetMatches = [...xml.matchAll(/<urlset\b([^>]*)>([\s\S]*?)<\/urlset\s*>/gi)];
  if (urlsetMatches.length !== 1) {
    fail(`Expected one sitemap urlset; found ${urlsetMatches.length}.`);
  }
  const [, attributes, body] = urlsetMatches[0];
  const namespace = attributes.match(/\bxmlns\s*=\s*(["'])(.*?)\1/i)?.[2];
  if (namespace !== 'http://www.sitemaps.org/schemas/sitemap/0.9') {
    fail('sitemap.xml has a missing or incorrect sitemap namespace.');
  }

  const urlNodes = [...body.matchAll(/<url(?:\s[^>]*)?>([\s\S]*?)<\/url\s*>/gi)];
  const allLocations = [...body.matchAll(/<loc(?:\s[^>]*)?>([\s\S]*?)<\/loc\s*>/gi)];
  const locations = [];
  for (const [, urlNode] of urlNodes) {
    const locs = [...urlNode.matchAll(/<loc(?:\s[^>]*)?>([\s\S]*?)<\/loc\s*>/gi)];
    if (locs.length !== 1) {
      fail(`Each sitemap url must contain exactly one loc; found ${locs.length}.`);
    }
    locations.push(decodeXmlText(locs[0][1].trim()));
  }
  if (allLocations.length !== urlNodes.length) {
    fail('sitemap.xml contains a loc outside a url entry or an unrecognized url entry.');
  }

  const duplicates = locations.filter((url, index) => locations.indexOf(url) !== index);
  if (duplicates.length) {
    fail(`sitemap.xml contains duplicate locations: ${[...new Set(duplicates)].join(', ')}`);
  }

  for (const location of locations) {
    let parsed;
    try {
      parsed = new URL(location);
    } catch {
      fail(`Invalid sitemap location: ${location}`);
    }
    if (
      parsed.origin !== CANONICAL_ORIGIN ||
      parsed.protocol !== 'https:' ||
      parsed.username ||
      parsed.password ||
      parsed.search ||
      parsed.hash
    ) {
      fail(`Sitemap location is not a canonical HTTPS URL: ${location}`);
    }
  }

  const actualSet = new Set(locations);
  const expectedSet = new Set(EXPECTED_SITEMAP_URLS);
  const missing = [...expectedSet].filter((url) => !actualSet.has(url));
  const additional = [...actualSet].filter((url) => !expectedSet.has(url));
  if (missing.length || additional.length || locations.length !== EXPECTED_SITEMAP_URLS.length) {
    fail(
      `Sitemap URL set mismatch. Missing: ${missing.join(', ') || 'none'}; ` +
        `additional: ${additional.join(', ') || 'none'}; ` +
        `expected ${EXPECTED_SITEMAP_URLS.length}, found ${locations.length}.`,
    );
  }
  return {
    locations,
    artworkCount: EXPECTED_ARTWORK_SLUGS.length,
    expectedCount: EXPECTED_SITEMAP_URLS.length,
  };
}

function readCurrentOwnedBuild() {
  const manifest = readManifestAt(OWNER_MANIFEST, true);
  const distExists = existsSync(DIST);
  if (!manifest && !distExists) return null;
  if (!manifest && distExists) {
    assertDirectory(DIST, 'Generated output');
    if (readdirSync(DIST).length === 0) {
      // Some build hosts create an empty publish directory before running the
      // command. An empty directory has no user files or generated ownership
      // to preserve, so remove only that directory and start a clean build.
      rmdirSync(DIST);
      return null;
    }
    fail('dist/ exists without its ownership manifest and contains files; refusing replacement.');
  }
  if (!distExists) {
    fail('dist/ and its ownership manifest do not match; refusing replacement.');
  }
  verifyOwnedTree(DIST, manifest);
  return manifest;
}

function safeTransactionPath(name, prefix, token) {
  if (name !== `${prefix}${token}`) {
    fail(`Invalid build-transaction path in journal: ${name}`);
  }
  const path = join(ROOT, name);
  if (!isWithin(ROOT, path)) fail(`Build-transaction path escapes repository: ${name}`);
  return path;
}

function readJournal() {
  if (!existsSync(JOURNAL_FILE)) return null;
  const stat = lstatSync(JOURNAL_FILE);
  if (stat.isSymbolicLink() || !stat.isFile()) {
    fail('Build recovery journal is not a regular file; refusing recovery.');
  }
  let journal;
  try {
    journal = JSON.parse(readFileSync(JOURNAL_FILE, 'utf8'));
  } catch (error) {
    fail(`Build recovery journal is invalid; refusing recovery: ${error.message}`);
  }
  if (
    journal.owner !== JOURNAL_OWNER_ID ||
    typeof journal.token !== 'string' ||
    !/^[a-f0-9-]{36}$/.test(journal.token) ||
    journal.stageName !== `${STAGE_PREFIX}${journal.token}` ||
    journal.backupName !== `${BACKUP_PREFIX}${journal.token}` ||
    typeof journal.hadPrevious !== 'boolean' ||
    !/^[a-f0-9]{64}$/.test(journal.newManifestHash) ||
    (journal.oldManifestHash !== null &&
      !/^[a-f0-9]{64}$/.test(journal.oldManifestHash))
  ) {
    fail('Build recovery journal is not recognized; refusing recovery.');
  }
  return journal;
}

function removeManifestIfHash(path, expectedHash) {
  if (!existsSync(path)) return;
  const stat = lstatSync(path);
  if (stat.isSymbolicLink() || !stat.isFile() || hash(readFileSync(path)) !== expectedHash) {
    fail(`Refusing to remove an unrecognized manifest: ${path}`);
  }
  unlinkSync(path);
}

function cleanupStage(stagePath, expectedManifestHash = null, partialFiles = [], partialHashes = {}) {
  if (!existsSync(stagePath)) return;
  assertDirectory(stagePath, 'Build staging directory');
  const publicPath = join(stagePath, 'public');
  const stageManifestPath = join(stagePath, 'manifest.json');
  const entries = readdirSync(stagePath).sort();
  if (entries.some((entry) => !['manifest.json', 'public'].includes(entry))) {
    fail(`Build staging directory contains unexpected entries: ${stagePath}`);
  }

  if (existsSync(publicPath)) {
    if (existsSync(stageManifestPath)) {
      const manifest = readManifestAt(stageManifestPath);
      if (expectedManifestHash && hash(readFileSync(stageManifestPath)) !== expectedManifestHash) {
        fail('Build staging manifest differs from the recorded transaction.');
      }
      removeVerifiedTree(publicPath, manifest);
    } else {
      assertDirectory(publicPath, 'Partial build output');
      const tree = listOutputTree(publicPath);
      const knownFiles = [...partialFiles].sort();
      if (JSON.stringify(tree.files.sort()) !== JSON.stringify(knownFiles)) {
        fail('Partial staging output contains unrecognized files; preserving it.');
      }
      if (
        JSON.stringify(tree.directories.sort()) !==
        JSON.stringify(expectedDirectories(knownFiles))
      ) {
        fail('Partial staging output contains unrecognized directories; preserving it.');
      }
      for (const filePath of knownFiles) {
        const path = join(publicPath, ...filePath.split('/'));
        if (hash(readFileSync(path)) !== partialHashes[filePath]) {
          fail(`Partial staging file changed; preserving it: ${filePath}`);
        }
        unlinkSync(path);
      }
      for (const directoryPath of expectedDirectories(knownFiles).reverse()) {
        rmdirSync(join(publicPath, ...directoryPath.split('/')));
      }
      rmdirSync(publicPath);
    }
  }

  if (existsSync(stageManifestPath)) {
    if (!expectedManifestHash || hash(readFileSync(stageManifestPath)) !== expectedManifestHash) {
      fail(`Unrecognized staging manifest; preserving ${stageManifestPath}`);
    }
    readManifestAt(stageManifestPath);
    unlinkSync(stageManifestPath);
  }
  if (readdirSync(stagePath).length !== 0) {
    fail(`Build staging directory is not empty after owned-file cleanup: ${stagePath}`);
  }
  rmdirSync(stagePath);
}

function cleanupBackup(backupPath, expectedManifestHash) {
  if (!existsSync(backupPath)) return;
  assertDirectory(backupPath, 'Build backup directory');
  const outputPath = join(backupPath, 'public');
  const manifestPath = join(backupPath, 'manifest.json');
  const entries = readdirSync(backupPath).sort();
  if (entries.some((entry) => !['manifest.json', 'public'].includes(entry))) {
    fail(`Build backup directory contains unexpected entries: ${backupPath}`);
  }

  if (existsSync(outputPath)) {
    if (!existsSync(manifestPath)) {
      fail(`Build backup has output without its manifest; preserving ${backupPath}`);
    }
    const manifest = readManifestAt(manifestPath);
    if (hash(readFileSync(manifestPath)) !== expectedManifestHash) {
      fail('Build backup manifest differs from the previous ownership manifest.');
    }
    removeVerifiedTree(outputPath, manifest);
    unlinkSync(manifestPath);
  } else if (existsSync(manifestPath)) {
    if (hash(readFileSync(manifestPath)) !== expectedManifestHash) {
      fail('Build backup manifest is unrecognized; preserving it.');
    }
    readManifestAt(manifestPath);
    unlinkSync(manifestPath);
  }

  if (readdirSync(backupPath).length !== 0) {
    fail(`Build backup directory is not empty after owned-file cleanup: ${backupPath}`);
  }
  rmdirSync(backupPath);
}

function checkOwnedTree(directory, manifest) {
  try {
    return { valid: true, result: verifyOwnedTree(directory, manifest) };
  } catch (error) {
    return { valid: false, error };
  }
}

function recoverInterruptedBuild(journal = readJournal()) {
  if (!journal) return;
  const stagePath = safeTransactionPath(journal.stageName, STAGE_PREFIX, journal.token);
  const backupPath = safeTransactionPath(journal.backupName, BACKUP_PREFIX, journal.token);
  const stageManifestPath = join(stagePath, 'manifest.json');
  const backupManifestPath = join(backupPath, 'manifest.json');
  const backupOutputPath = join(backupPath, 'public');
  const stageManifest = existsSync(stageManifestPath)
    ? readManifestAt(stageManifestPath)
    : null;
  const currentManifest = readManifestAt(OWNER_MANIFEST, true);
  const backupManifest = existsSync(backupManifestPath)
    ? readManifestAt(backupManifestPath)
    : null;
  const currentManifestHash = existsSync(OWNER_MANIFEST)
    ? hash(readFileSync(OWNER_MANIFEST))
    : null;

  if (
    currentManifest &&
    currentManifestHash === journal.newManifestHash &&
    existsSync(DIST) &&
    checkOwnedTree(DIST, currentManifest).valid
  ) {
    if (journal.hadPrevious && existsSync(backupOutputPath)) {
      cleanupBackup(backupPath, journal.oldManifestHash);
    } else if (existsSync(backupPath)) {
      cleanupBackup(backupPath, journal.oldManifestHash);
    }
    cleanupStage(stagePath, journal.newManifestHash);
    unlinkSync(JOURNAL_FILE);
    console.log('Recovered a completed static build promotion.');
    return;
  }

  if (stageManifest) {
    const stagePublicPath = join(stagePath, 'public');
    if (existsSync(stagePublicPath)) verifyOwnedTree(stagePublicPath, stageManifest);
  }

  if (journal.hadPrevious) {
    if (!journal.oldManifestHash) {
      fail('Recovery journal is missing its previous manifest hash.');
    }
    const oldManifest =
      backupManifest ||
      (currentManifestHash === journal.oldManifestHash ? currentManifest : null);
    if (!oldManifest) {
      fail('Previous ownership manifest is unavailable; preserving recovery files.');
    }
    if (
      backupManifest &&
      hash(readFileSync(backupManifestPath)) !== journal.oldManifestHash
    ) {
      fail('Previous backup manifest hash does not match the recovery journal.');
    }

    if (existsSync(backupOutputPath)) {
      verifyOwnedTree(backupOutputPath, oldManifest);
      if (existsSync(DIST)) {
        if (
          currentManifestHash === journal.oldManifestHash &&
          checkOwnedTree(DIST, oldManifest).valid
        ) {
          cleanupBackup(backupPath, journal.oldManifestHash);
        } else {
          const newManifest = stageManifest ||
            (currentManifestHash === journal.newManifestHash ? currentManifest : null);
          if (!newManifest) {
            fail('Current dist/ cannot be identified safely; preserving recovery files.');
          }
          const currentCheck = checkOwnedTree(DIST, newManifest);
          if (!currentCheck.valid) {
            fail(
              `Current dist/ is neither the old nor staged build: ${currentCheck.error.message}`,
            );
          }
          removeVerifiedTree(DIST, newManifest);
          if (currentManifestHash === journal.newManifestHash) {
            removeManifestIfHash(OWNER_MANIFEST, journal.newManifestHash);
          }
          renameSync(backupOutputPath, DIST);
        }
      } else {
        renameSync(backupOutputPath, DIST);
      }
    } else if (!existsSync(DIST)) {
      fail('Previous dist/ and backup are both missing; preserving recovery files.');
    }

    if (existsSync(DIST)) verifyOwnedTree(DIST, oldManifest);
    if (currentManifestHash === journal.newManifestHash) {
      removeManifestIfHash(OWNER_MANIFEST, journal.newManifestHash);
    }
    if (!existsSync(OWNER_MANIFEST)) {
      if (!existsSync(backupManifestPath)) {
        fail('Previous ownership manifest is unavailable; preserving recovery files.');
      }
      renameSync(backupManifestPath, OWNER_MANIFEST);
    }
    const restoredManifest = readManifestAt(OWNER_MANIFEST);
    if (hash(readFileSync(OWNER_MANIFEST)) !== journal.oldManifestHash) {
      fail('Restored ownership manifest hash differs from the previous build.');
    }
    verifyOwnedTree(DIST, restoredManifest);
  } else {
    if (existsSync(DIST)) {
      const newManifest =
        stageManifest ||
        (currentManifestHash === journal.newManifestHash ? currentManifest : null);
      if (!newManifest) {
        fail('Unowned dist/ appeared during recovery; preserving it.');
      }
      const currentCheck = checkOwnedTree(DIST, newManifest);
      if (!currentCheck.valid) {
        fail(`Current dist/ cannot be removed safely: ${currentCheck.error.message}`);
      }
      removeVerifiedTree(DIST, newManifest);
    }
    if (currentManifestHash === journal.newManifestHash) {
      removeManifestIfHash(OWNER_MANIFEST, journal.newManifestHash);
    } else if (existsSync(OWNER_MANIFEST)) {
      fail('Unrecognized ownership manifest during recovery; preserving it.');
    }
  }

  cleanupStage(stagePath, journal.newManifestHash);
  cleanupBackup(backupPath, journal.oldManifestHash);
  unlinkSync(JOURNAL_FILE);
  console.log('Rolled back an interrupted static build promotion to the prior state.');
}

function processIsAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    if (error.code === 'ESRCH') return false;
    if (error.code === 'EPERM') return true;
    throw error;
  }
}

function acquireBuildLock() {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const token = randomUUID();
    const contents = `${JSON.stringify({
      owner: JOURNAL_OWNER_ID,
      pid: process.pid,
      token,
    })}\n`;
    let descriptor;
    try {
      descriptor = openSync(LOCK_FILE, 'wx', 0o600);
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
      const stat = lstatSync(LOCK_FILE);
      if (stat.isSymbolicLink() || !stat.isFile()) {
        fail('Build lock is not a regular file; refusing to continue.');
      }
      let existing;
      try {
        existing = JSON.parse(readFileSync(LOCK_FILE, 'utf8'));
      } catch (parseError) {
        fail(`Build lock is invalid; inspect it before retrying: ${parseError.message}`);
      }
      if (
        existing.owner !== JOURNAL_OWNER_ID ||
        !Number.isInteger(existing.pid) ||
        existing.pid < 1 ||
        typeof existing.token !== 'string'
      ) {
        fail('Build lock is not recognized; refusing to remove it.');
      }
      if (processIsAlive(existing.pid)) {
        fail(`Another static build is active (PID ${existing.pid}); refusing concurrent build.`);
      }
      unlinkSync(LOCK_FILE);
      continue;
    }

    try {
      writeFileSync(descriptor, contents);
    } finally {
      closeSync(descriptor);
    }
    return { token, contents };
  }
  fail('Could not acquire the static build lock after stale-lock recovery.');
}

function releaseBuildLock(lock) {
  if (!existsSync(LOCK_FILE)) {
    fail('Build lock disappeared before release; inspect build state.');
  }
  const stat = lstatSync(LOCK_FILE);
  if (
    stat.isSymbolicLink() ||
    !stat.isFile() ||
    readFileSync(LOCK_FILE, 'utf8') !== lock.contents
  ) {
    fail('Build lock changed during execution; refusing to remove it.');
  }
  unlinkSync(LOCK_FILE);
}

function validateSourceSet() {
  if (new Set(PUBLIC_FILES).size !== PUBLIC_FILES.length) {
    fail('The public file allowlist contains duplicate paths.');
  }

  const sourceBytes = new Map();
  for (const relativePath of PUBLIC_FILES) {
    const sourcePath = assertSafeSourceFile(relativePath);
    sourceBytes.set(relativePath, readFileSync(sourcePath));
  }
  validateSourceReferences(sourceBytes);
  const sitemap = validateSitemap(sourceBytes.get('sitemap.xml').toString('utf8'));
  return { sourceBytes, sitemap };
}

function writeStageManifest(path, manifest) {
  writeFileSync(path, `${JSON.stringify(manifest, null, 2)}\n`, {
    flag: 'wx',
    mode: 0o600,
  });
}

function buildStage(sourceBytes, token) {
  const stageName = `${STAGE_PREFIX}${token}`;
  const stagePath = join(ROOT, stageName);
  const publicPath = join(stagePath, 'public');
  const manifestPath = join(stagePath, 'manifest.json');
  mkdirSync(stagePath);
  mkdirSync(publicPath);

  const copiedHashes = {};
  const createdFiles = [];
  let stageManifestHash = null;
  try {
    for (const relativePath of PUBLIC_FILES) {
      const outputPath = join(publicPath, ...relativePath.split('/'));
      mkdirSync(dirname(outputPath), { recursive: true });
      copyFileSync(assertSafeSourceFile(relativePath), outputPath);
      createdFiles.push(relativePath);
      const outputBytes = readFileSync(outputPath);
      if (!outputBytes.equals(sourceBytes.get(relativePath))) {
        fail(`Source changed while building; staged file differs: ${relativePath}`);
      }
      copiedHashes[relativePath] = hash(outputBytes);
    }

    const manifest = { owner: OWNER_ID, files: copiedHashes };
    writeStageManifest(manifestPath, manifest);
    stageManifestHash = hash(readFileSync(manifestPath));
    const summary = verifyOwnedTree(publicPath, manifest);
    return {
      token,
      stageName,
      stagePath,
      publicPath,
      manifestPath,
      manifest,
      manifestHash: stageManifestHash,
      summary,
      copiedHashes,
      createdFiles,
    };
  } catch (error) {
    try {
      cleanupStage(stagePath, stageManifestHash, createdFiles, copiedHashes);
    } catch (cleanupError) {
      throw new Error(
        `${error.message}; staging cleanup was blocked: ${cleanupError.message}`,
        { cause: error },
      );
    }
    throw error;
  }
}

function writePromotionJournal(journal) {
  writeFileSync(JOURNAL_FILE, `${JSON.stringify(journal, null, 2)}\n`, {
    flag: 'wx',
    mode: 0o600,
  });
}

function promoteStage(stage, previousManifest) {
  const backupName = `${BACKUP_PREFIX}${stage.token}`;
  const backupPath = join(ROOT, backupName);
  const backupOutputPath = join(backupPath, 'public');
  const backupManifestPath = join(backupPath, 'manifest.json');
  const oldManifestHash = previousManifest ? hash(readFileSync(OWNER_MANIFEST)) : null;
  const journal = {
    owner: JOURNAL_OWNER_ID,
    token: stage.token,
    stageName: stage.stageName,
    backupName,
    hadPrevious: Boolean(previousManifest),
    oldManifestHash,
    newManifestHash: stage.manifestHash,
  };

  if (existsSync(backupPath)) {
    fail(`Build backup path already exists; preserving it: ${backupPath}`);
  }
  writePromotionJournal(journal);

  try {
    if (previousManifest) {
      mkdirSync(backupPath);
      copyFileSync(OWNER_MANIFEST, backupManifestPath);
      renameSync(DIST, backupOutputPath);
      removeManifestIfHash(OWNER_MANIFEST, oldManifestHash);
    }
    renameSync(stage.publicPath, DIST);
    renameSync(stage.manifestPath, OWNER_MANIFEST);
    const currentManifest = readManifestAt(OWNER_MANIFEST);
    verifyOwnedTree(DIST, currentManifest);
    if (hash(readFileSync(OWNER_MANIFEST)) !== stage.manifestHash) {
      fail('Promoted ownership manifest differs from the verified staged manifest.');
    }
  } catch (error) {
    try {
      recoverInterruptedBuild(journal);
    } catch (recoveryError) {
      throw new Error(
        `Static build promotion failed: ${error.message}; ` +
          `automatic rollback is incomplete: ${recoveryError.message}. ` +
          'Recovery data was preserved.',
        { cause: error },
      );
    }
    throw error;
  }

  try {
    cleanupBackup(backupPath, oldManifestHash);
    cleanupStage(stage.stagePath, stage.manifestHash);
    unlinkSync(JOURNAL_FILE);
  } catch (error) {
    throw new Error(
      `Static build was promoted and verified, but owned recovery cleanup failed: ${error.message}. ` +
        'The next build will inspect the recovery journal.',
      { cause: error },
    );
  }
}

function main() {
  const startedAt = process.hrtime.bigint();
  const lock = acquireBuildLock();
  try {
    recoverInterruptedBuild();
    const { sourceBytes, sitemap } = validateSourceSet();
    const previousManifest = readCurrentOwnedBuild();
    const stage = buildStage(sourceBytes, randomUUID());
    promoteStage(stage, previousManifest);

    const elapsedMs = Number(process.hrtime.bigint() - startedAt) / 1e6;
    console.log(`Static build complete: ${stage.summary.files.length} files in dist/`);
    console.log(
      `Public pages: ${PUBLIC_PAGES.length} (${EXPECTED_ARTWORK_SLUGS.length} artwork pages)`,
    );
    console.log(`Image/logo assets: ${PUBLIC_ASSETS.length}`);
    console.log(`Supporting files: ${PUBLIC_SUPPORT_FILES.length}`);
    console.log(
      `Sitemap URLs: ${sitemap.locations.length} (${sitemap.artworkCount} artwork URLs)`,
    );
    console.log(`Output size: ${stage.summary.totalBytes} bytes`);
    console.log(`Build time: ${elapsedMs.toFixed(1)} ms`);
  } finally {
    releaseBuildLock(lock);
  }
}

try {
  main();
} catch (error) {
  console.error(`Static build failed: ${error.message}`);
  process.exitCode = 1;
}

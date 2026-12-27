import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const dist = join(root, 'dist');
const readOutput = (file) => readFileSync(join(dist, file), 'utf8');

test('every discovered artwork page has matching canonical product data and a sitemap URL', () => {
  const pages = readdirSync(dist).filter((file) => file.endsWith('.html'));
  const artworkPages = pages.filter((file) =>
    /<body\b[^>]*\bdata-artwork-slug=/i.test(readOutput(file)),
  );
  const sitemap = readOutput('sitemap.xml');
  const sitemapUrls = [...sitemap.matchAll(/<loc>(.*?)<\/loc>/g)].map(([, url]) => url);

  assert.ok(artworkPages.length > 0, 'at least one artwork page must be built');
  assert.equal(new Set(sitemapUrls).size, sitemapUrls.length, 'sitemap URLs must be unique');

  for (const file of artworkPages) {
    const html = readOutput(file);
    const slug = html.match(/<body\b[^>]*\bdata-artwork-slug=["']([^"']+)["']/i)?.[1];
    const canonical = html.match(/<link\b[^>]*\brel=["']canonical["'][^>]*\bhref=["']([^"']+)["']/i)?.[1];
    const jsonLd = html.match(
      /<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script\s*>/i,
    )?.[1];

    assert.ok(slug, `${file} must declare its artwork slug`);
    assert.equal(file, `${slug}.html`);
    assert.ok(canonical, `${file} must declare a canonical URL`);
    assert.ok(jsonLd, `${file} must include JSON-LD`);

    const parsed = JSON.parse(jsonLd);
    const records = Array.isArray(parsed['@graph']) ? parsed['@graph'] : [parsed];
    const artwork = records.find((record) => {
      const types = Array.isArray(record['@type']) ? record['@type'] : [record['@type']];
      return types.includes('Product') && types.includes('VisualArtwork');
    });
    const offer = Array.isArray(artwork?.offers) ? artwork.offers[0] : artwork?.offers;

    assert.ok(artwork, `${file} must have Product and VisualArtwork types`);
    assert.equal(artwork.url, canonical);
    assert.equal(offer?.priceCurrency, 'CAD');
    assert.ok(Number(offer?.price) > 0);
    assert.ok(offer?.availability);
    assert.ok(sitemapUrls.includes(canonical), `${canonical} must appear in sitemap.xml`);
  }
});

test('primary navigation has one consistent collection and commission destination', () => {
  const pages = readdirSync(dist).filter((file) => file.endsWith('.html'));
  const menuPages = pages.filter((file) => /id=["']nav-menu["']/i.test(readOutput(file)));
  const expectedLabels = ['Home', 'Gallery', 'Collections', 'Commissions', 'About', 'Contact'];

  assert.ok(menuPages.length > 0);
  for (const file of menuPages) {
    const html = readOutput(file);
    const menu = html.match(/<ul\b[^>]*\bid=["']nav-menu["'][^>]*>([\s\S]*?)<\/ul>/i)?.[1];
    const links = [...(menu || '').matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)];
    const labels = links.map(([, , label]) => label.replace(/<[^>]*>/g, '').trim());
    const hrefs = Object.fromEntries(links.map(([, attrs, label]) => [
      label.replace(/<[^>]*>/g, '').trim(),
      attrs.match(/\bhref=["']([^"']+)["']/i)?.[1],
    ]));

    assert.deepEqual(labels, expectedLabels, `${file} navigation labels`);
    assert.match(hrefs.Collections, /#featured-collection$/);
    assert.match(hrefs.Commissions, /#commission$/);
  }
});

test('routing preserves the legacy 301 and uses a real branded not-found page', () => {
  const redirects = readOutput('_redirects').trim().split(/\r?\n/);
  assert.deepEqual(redirects, ['/painting-golden-horizon.html /golden-horizon.html 301']);
  const notFound = readOutput('404.html');
  assert.match(notFound, /Page Not Found/);
  assert.match(notFound, /Browse artworks/);
  assert.doesNotMatch(notFound, /window\.location\.replace/);
});

test('the public output excludes databases, build scripts, and private project files', () => {
  const visit = (directory) => {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const path = join(directory, entry.name);
      const relativePath = path.slice(dist.length + 1);
      assert.doesNotMatch(relativePath, /(?:^|\/)(?:scripts|\.git|uploads|admin)(?:\/|$)/i);
      assert.doesNotMatch(entry.name, /\.(?:db|sqlite|sqlite3|env)$/i);
      if (entry.isDirectory()) visit(path);
    }
  };
  visit(dist);
});

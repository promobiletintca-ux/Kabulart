import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';
import test from 'node:test';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const dist = join(root, 'dist');
const readOutput = (file) => readFileSync(join(dist, file), 'utf8');

const approvedArtworkPrices = [
  ['golden-horizon', 'Golden Horizon', 949],
  ['liminal-equilibrium', 'Liminal Equilibrium', 399],
  ['veiled-memories', 'Veiled Memories', 699],
  ['echoes-of-dawn', 'Echoes of Dawn', 449],
  ['quiet-horizon', 'Quiet Horizon', 329],
  ['still-waters', 'Still Waters', 299],
  ['amber-drift', 'Amber Drift', 699],
  ['velvet-silence', 'Velvet Silence', 549],
  ['midnight-bloom', 'Midnight Bloom', 599],
  ['earth-harmony', 'Earth & Harmony', 549],
  ['ivory-harmony', 'Ivory Harmony', 129],
];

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

test('approved artwork prices agree in product pages, homepage cards, and gallery data', () => {
  const homepage = readOutput('index.html');
  const script = readOutput('script.js');
  const artworkHtml = approvedArtworkPrices
    .map(([slug]) => readOutput(`${slug}.html`))
    .join('\n');

  assert.match(homepage, /"priceRange": "CAD \$129–\$949"/);

  for (const [slug, title, price] of approvedArtworkPrices) {
    const page = readOutput(`${slug}.html`);
    const jsonLd = page.match(
      /<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script\s*>/i,
    )?.[1];
    const parsed = JSON.parse(jsonLd);
    const records = Array.isArray(parsed['@graph']) ? parsed['@graph'] : [parsed];
    const artwork = records.find((record) => {
      const types = Array.isArray(record['@type']) ? record['@type'] : [record['@type']];
      return types.includes('Product');
    });
    const offer = Array.isArray(artwork.offers) ? artwork.offers[0] : artwork.offers;

    assert.equal(Number(offer.price), price, `${title} structured-data price`);
    assert.match(
      page,
      new RegExp(`class="(?:price-amount"[^>]*|price-tag")>\\$${price} CAD`),
      `${title} visible price`,
    );
    assert.match(page, new RegExp(`data-price="${price}"`), `${title} add-to-cart price`);

    const recordStart = script.indexOf(`title: '${title}',`);
    assert.notEqual(recordStart, -1, `${title} must exist in the fallback catalog`);
    const recordEnd = script.indexOf('\n        },', recordStart);
    const record = script.slice(recordStart, recordEnd);
    assert.match(
      script,
      new RegExp(`['"]${slug}['"]:\\s*${price}\\b`),
      `${title} shared price map`,
    );
    assert.match(
      record,
      new RegExp(`price:\\s*window\\.KABUL_ARTWORK_PRICES\\['${slug}'\\]`),
      `${title} gallery price`,
    );
  }

  for (const [slug, title, price] of approvedArtworkPrices.slice(0, 3)) {
    assert.match(homepage, new RegExp(`data-title="${title}" data-price="${price}"`), `${title} homepage cart price`);
    assert.match(homepage, new RegExp(`<p class="card-price">\\$${price} CAD</p>`), `${title} homepage display price`);
  }

  assert.doesNotMatch(artworkHtml, /\$(?:2,800|2,200|2,600|1,050|900|860|2,900|2,100|2,650|850)\s+CAD/);
});

test('saved carts use current artwork prices before checkout totals are calculated', () => {
  const script = readOutput('script.js');
  const checkout = readOutput('checkout.html');
  const browser = { window: {}, document: { addEventListener() {} } };
  runInNewContext(script, browser);

  const migrated = browser.window.normalizeKabulArtCart([
    { id: 'golden-horizon', title: 'Golden Horizon', price: 2800, quantity: 2 },
    { id: 'legacy-id', title: 'Liminal Equilibrium', price: 2200, quantity: 1 },
    { id: 'unlisted-item', title: 'Unlisted item', price: 75, quantity: 1 },
  ]);
  assert.equal(migrated[0].price, 949);
  assert.equal(migrated[0].quantity * migrated[0].price, 1898);
  assert.equal(migrated[1].id, 'liminal-equilibrium');
  assert.equal(migrated[1].price, 399);
  assert.equal(migrated[2].price, 75);
  assert.match(checkout, /window\.normalizeKabulArtCart\(JSON\.parse\(savedCart\)\)/);
});

test('commission cards publish all approved CAD starting prices', () => {
  const homepage = readOutput('index.html');
  const cards = [...homepage.matchAll(/<article class="pricing-card[^"]*">([\s\S]*?)<\/article>/g)]
    .map(([, card]) => card);
  const approvedTiers = [
    ['12 × 16 in', 199],
    ['16 × 20 in', 299],
    ['18 × 24 in', 399],
    ['24 × 30 in', 499],
    ['24 × 36 in', 649],
    ['30 × 40 in', 799],
    ['36 × 48 in', 1099],
  ];

  assert.equal(cards.length, approvedTiers.length);
  for (const [size, price] of approvedTiers) {
    assert.ok(
      cards.some((card) =>
        card.includes(`<h3>${size}</h3>`)
        && card.includes(`<strong>$${price.toLocaleString('en-CA')} CAD</strong>`)
        && card.includes('Commission starting price')),
      `${size} must show its approved starting price`,
    );
  }
  assert.doesNotMatch(homepage, /\$(?:400–\$600|700–\$1,000|1,200\+)\s+CAD/);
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

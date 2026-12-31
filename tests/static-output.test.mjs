import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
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
    const photoPending = /\bdata-artwork-status=["']photo-pending["']/i.test(html);
    const slug = html.match(/<body\b[^>]*\bdata-artwork-slug=["']([^"']+)["']/i)?.[1];
    const canonical = html.match(/<link\b[^>]*\brel=["']canonical["'][^>]*\bhref=["']([^"']+)["']/i)?.[1];
    const schemaRecords = [...html.matchAll(
      /<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script\s*>/gi,
    )].flatMap(([, jsonLd]) => {
      const parsed = JSON.parse(jsonLd);
      return Array.isArray(parsed['@graph']) ? parsed['@graph'] : [parsed];
    });

    assert.ok(slug, `${file} must declare its artwork slug`);
    assert.equal(file, `${slug}.html`);
    assert.ok(canonical, `${file} must declare a canonical URL`);
    assert.ok(schemaRecords.length, `${file} must include JSON-LD`);

    const artwork = schemaRecords.find((record) => {
      const types = Array.isArray(record['@type']) ? record['@type'] : [record['@type']];
      return types.includes('Product') && types.includes('VisualArtwork');
    });
    const offer = Array.isArray(artwork?.offers) ? artwork.offers[0] : artwork?.offers;
    const breadcrumbs = schemaRecords.find((record) => record['@type'] === 'BreadcrumbList');

    assert.ok(artwork, `${file} must have Product and VisualArtwork types`);
    assert.equal(artwork.url, canonical);
    assert.equal(offer?.priceCurrency, 'CAD');
    assert.ok(Number(offer?.price) > 0);
    assert.ok(offer?.availability);
    if (photoPending) {
      assert.equal(artwork.image, undefined, `${file} must not publish an unverified image`);
      assert.equal(offer.availability, 'https://schema.org/OutOfStock');
    } else {
      assert.ok(artwork.image, `${file} must publish its verified artwork image`);
    }
    assert.equal(offer?.seller?.['@id'], 'https://kabulart.ca/#organization');
    assert.equal(artwork.creator?.['@id'], 'https://kabulart.ca/#artist');
    assert.ok(sitemapUrls.includes(canonical), `${canonical} must appear in sitemap.xml`);
    assert.ok(breadcrumbs, `${file} must include BreadcrumbList data`);
    assert.deepEqual(
      breadcrumbs.itemListElement.map((item) => item.name),
      ['Home', 'Gallery', artwork.name],
      `${file} breadcrumb names`,
    );
    assert.equal(breadcrumbs.itemListElement.at(-1).item, canonical);
  }
});

test('homepage publishes linked WebSite, ArtGallery, and artist entities', () => {
  const homepage = readOutput('index.html');
  const jsonLd = homepage.match(
    /<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script\s*>/i,
  )?.[1];
  const graph = JSON.parse(jsonLd)['@graph'];
  const records = Object.fromEntries(graph.map((record) => [record['@type'], record]));

  assert.equal(records.WebSite.publisher['@id'], 'https://kabulart.ca/#organization');
  assert.equal(records.ArtGallery['@id'], 'https://kabulart.ca/#organization');
  assert.equal(records.Person['@id'], 'https://kabulart.ca/#artist');
  assert.equal(records.Person.worksFor['@id'], records.ArtGallery['@id']);
});

test('artwork galleries use responsive previews and retain full-size image sources for the viewer', () => {
  const script = readOutput('script.js');
  const artworkPages = readdirSync(dist)
    .filter((file) => file.endsWith('.html'))
    .filter((file) => /<body\b[^>]*\bdata-artwork-slug=/i.test(readOutput(file)));
  const getAttribute = (tag, name) =>
    tag.match(new RegExp(`\\b${name}=["']([^"']*)["']`, 'i'))?.[1];
  const resolvePublicAsset = (path) => join(dist, path);

  assert.match(script, /modalImage\.dataset\.fullSrc = src/);
  assert.match(script, /modalImage\.src = modalImage\.dataset\.fullSrc \|\| mainImage\.src/);

  for (const file of artworkPages) {
    const html = readOutput(file);
    if (/\bdata-artwork-status=["']photo-pending["']/i.test(html)) {
      assert.match(html, /Photography coming soon/);
      assert.doesNotMatch(html, /<img\b[^>]*\bdata-gallery-main\b/i);
      assert.doesNotMatch(html, /\bdata-add-to-cart\b/);
      continue;
    }
    const mainImage = html.match(/<img\b[^>]*\bdata-gallery-main\b[^>]*>/i)?.[0];
    const modalImage = html.match(/<img\b[^>]*\bdata-gallery-modal-image\b[^>]*>/i)?.[0];
    const thumbnails = [...html.matchAll(
      /<button\b(?=[^>]*\bclass=["'][^"']*\bthumb-btn\b)[^>]*>/gi,
    )].map(([tag]) => tag);
    const activeThumbnail = thumbnails.find((tag) => /\bactive\b/.test(getAttribute(tag, 'class') || ''));

    assert.ok(mainImage, `${file} must have a main gallery image`);
    assert.ok(modalImage, `${file} must have a viewer image`);
    assert.ok(activeThumbnail, `${file} must have an active thumbnail`);
    assert.equal(getAttribute(mainImage, 'src'), getAttribute(activeThumbnail, 'data-preview'));
    assert.equal(
      getAttribute(mainImage, 'srcset'),
      getAttribute(activeThumbnail, 'data-preview-srcset'),
      `${file} initial main image must use responsive preview candidates`,
    );
    assert.equal(getAttribute(modalImage, 'src'), getAttribute(activeThumbnail, 'data-preview'));

    for (const thumbnail of thumbnails) {
      const fullSize = getAttribute(thumbnail, 'data-image');
      const preview = getAttribute(thumbnail, 'data-preview');
      const srcset = getAttribute(thumbnail, 'data-preview-srcset');
      assert.ok(fullSize, `${file} thumbnail must retain its full-size image`);
      assert.ok(preview, `${file} thumbnail must have a preview`);
      assert.ok(srcset, `${file} thumbnail must have responsive preview candidates`);
      assert.notEqual(fullSize, preview, `${file} must use a distinct optimized preview`);
      assert.ok(existsSync(resolvePublicAsset(fullSize)), `${file} full-size image must be published`);
      for (const candidate of srcset.split(',')) {
        const path = candidate.trim().split(/\s+/)[0];
        assert.ok(existsSync(resolvePublicAsset(path)), `${file} preview candidate ${path} must be published`);
      }
    }
  }
});

test('public SEO claims align with quoted shipping and sitemap lastmod values are current', () => {
  const pages = readdirSync(dist).filter((file) => file.endsWith('.html'));
  const sitemap = readOutput('sitemap.xml');
  const currentTime = Date.now();
  const freshnessFloor = currentTime - 60 * 24 * 60 * 60 * 1000;
  const freshnessCeiling = currentTime + 24 * 60 * 60 * 1000;

  for (const file of pages) {
    const html = readOutput(file);
    assert.doesNotMatch(html, /worldwide\s+(?:shipping|delivery)|limited edition/i, file);
  }

  const recentUrls = [
    'https://kabulart.ca/',
    ...approvedArtworkPrices.map(([slug]) => `https://kabulart.ca/${slug}.html`),
  ];
  const entries = [...sitemap.matchAll(/<url>([\s\S]*?)<\/url>/g)].map(([, entry]) => entry);
  for (const url of recentUrls) {
    const entry = entries.find((candidate) => candidate.includes(`<loc>${url}</loc>`));
    const lastmod = entry?.match(/<lastmod>(\d{4}-\d{2}-\d{2})<\/lastmod>/)?.[1];
    assert.ok(lastmod, `${url} must have a sitemap lastmod`);
    const timestamp = Date.parse(`${lastmod}T00:00:00Z`);
    assert.ok(timestamp >= freshnessFloor && timestamp <= freshnessCeiling, `${url} lastmod must be current`);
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
    if (['veiled-memories', 'echoes-of-dawn', 'quiet-horizon', 'velvet-silence', 'midnight-bloom'].includes(slug)) {
      assert.match(page, /purchase(?: requests)? paused until original photography is verified/i, `${title} purchase pause`);
      assert.doesNotMatch(page, /\bdata-add-to-cart\b/);
    } else {
      assert.match(page, new RegExp(`data-price="${price}"`), `${title} add-to-cart price`);
    }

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

  for (const [slug, title, price] of approvedArtworkPrices.filter(([id]) =>
    ['golden-horizon', 'liminal-equilibrium', 'earth-harmony', 'ivory-harmony'].includes(id))) {
    const escapedTitle = title.replaceAll('&', '&amp;');
    assert.match(homepage, new RegExp(`data-title="${escapedTitle}" data-price="${price}"`), `${title} homepage cart price`);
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
    { id: 'veiled-memories', title: 'Veiled Memories', price: 699, quantity: 1 },
    { title: 'Echoes of Dawn', price: 449, quantity: 1 },
    { id: 'quiet-horizon', title: 'Quiet Horizon', price: 329, quantity: 1 },
    { id: 'velvet-silence', title: 'Velvet Silence', price: 549, quantity: 1 },
    { id: 'midnight-bloom', title: 'Midnight Bloom', price: 599, quantity: 1 },
    { id: 'unlisted-item', title: 'Unlisted item', price: 75, quantity: 1 },
  ]);
  assert.equal(migrated[0].price, 949);
  assert.equal(migrated[0].quantity * migrated[0].price, 1898);
  assert.equal(migrated[1].id, 'liminal-equilibrium');
  assert.equal(migrated[1].price, 399);
  assert.equal(migrated[2].price, 75);
  assert.equal(migrated.some((item) => item.id === 'veiled-memories'), false);
  assert.equal(migrated.some((item) => item.id === 'echoes-of-dawn'), false);
  assert.equal(migrated.some((item) => ['quiet-horizon', 'velvet-silence', 'midnight-bloom'].includes(item.id)), false);
  assert.match(checkout, /const readCart = \(\) =>/);
  assert.match(checkout, /cart = readCart\(\)/);
  assert.match(checkout, /if \(!cart.length\)/);

  const mixedDraft = browser.window.filterKabulArtPendingOrder({
    name: 'Test Buyer',
    email: 'test@example.invalid',
    message: 'Artwork order inquiry\n\n1 × Golden Horizon — $949 CAD\n1 × Veiled Memories — $699 CAD\n\nArtwork subtotal: $1,648 CAD',
  });
  assert.equal(mixedDraft.removed, true);
  assert.match(mixedDraft.order.message, /Golden Horizon/);
  assert.doesNotMatch(mixedDraft.order.message, /Veiled Memories/);
  assert.match(mixedDraft.order.message, /Artwork subtotal: \$949 CAD/);
  const pausedOnlyDraft = browser.window.filterKabulArtPendingOrder({
    message: 'Artwork order inquiry\n\n1 × Midnight Bloom — $599 CAD\n\nArtwork subtotal: $599 CAD',
  });
  assert.equal(pausedOnlyDraft.order, null);
});

test('approved product photographs match across metadata, galleries, home cards, and cart records', () => {
  const mappings = [
    ['golden-horizon', 'images/paintings/abstract-2-canvas.png'],
    ['amber-drift', 'images/paintings/amber-drift.png'],
    ['still-waters', 'images/paintings/still-waters.png'],
    ['liminal-equilibrium', 'images/paintings/liminal-equilibrium.png'],
  ];
  const script = readOutput('script.js');

  for (const [slug, source] of mappings) {
    const page = readOutput(`${slug}.html`);
    assert.match(page, new RegExp(`data-image="${source.replaceAll('.', '\\.')}"`), `${slug} full-size gallery source`);
    assert.match(page, new RegExp(`https://kabulart\\.ca/${source.replaceAll('/', '\\/').replaceAll('.', '\\.')}"`), `${slug} structured/social image`);
    const recordStart = script.indexOf(`title: '${slug === 'golden-horizon' ? 'Golden Horizon' : slug === 'amber-drift' ? 'Amber Drift' : slug === 'still-waters' ? 'Still Waters' : 'Liminal Equilibrium'}',`);
    const recordEnd = script.indexOf('\n        },', recordStart);
    assert.notEqual(recordStart, -1);
    assert.ok(script.slice(recordStart, recordEnd).includes(source), `${slug} homepage fallback source`);
  }

  const golden = readOutput('golden-horizon.html');
  assert.equal([...golden.matchAll(/class="thumb-btn(?: active)?"/g)].length, 1, 'Golden Horizon must not mix candidate alternate canvases');
  assert.doesNotMatch(golden, /golden-horizon [12]\.png|golden-horizon-detail-[12]/);
  const earth = readOutput('earth-harmony.html');
  assert.match(earth, /data-image="images\/paintings\/earth-harmony-set\.webp\.png"/);
  assert.match(earth, /data-image="images\/paintings\/earth-harmony-left\.webp"/);
  assert.match(earth, /data-image="images\/paintings\/earth-harmony-right\.webp"/);
  assert.match(earth, /earth-harmony-(?:set|left|right)-/);
  const ivory = readOutput('ivory-harmony.html');
  assert.match(ivory, /data-image="images\/paintings\/ivory-harmony\.webp"/);
  assert.match(ivory, /images\/paintings\/ivory-harmony\.webp/);
});

test('unverified artwork listings are photo-free, text-only, and unavailable for purchase', () => {
  const paused = ['veiled-memories', 'echoes-of-dawn', 'quiet-horizon', 'velvet-silence', 'midnight-bloom'];
  const script = readOutput('script.js');
  const homepage = readOutput('index.html');

  for (const slug of paused) {
    const page = readOutput(`${slug}.html`);
    assert.match(page, /data-artwork-status="photo-pending"/);
    assert.match(page, /Photography coming soon/);
    assert.match(page, /purchases paused/i);
    assert.doesNotMatch(page, /\bdata-add-to-cart\b/);
    assert.doesNotMatch(page, /(?:og:image|twitter:image)/i);
    const detail = page.match(/<section class="artwork-detail-section"[\s\S]*?<\/section>/i)?.[0] || '';
    assert.doesNotMatch(detail, /<img\b/i, `${slug} detail must be text-only`);
    const productData = JSON.parse(page.match(/<script\b[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/i)[1]);
    const product = (Array.isArray(productData['@graph']) ? productData['@graph'] : [productData])
      .find((record) => (Array.isArray(record['@type']) ? record['@type'] : [record['@type']]).includes('Product'));
    assert.equal(product.image, undefined);
    assert.equal(product.offers.availability, 'https://schema.org/OutOfStock');
  }

  assert.match(homepage, /Photography coming soon/);
  assert.doesNotMatch(homepage, /data-title="Veiled Memories" data-price="699"/);
  assert.match(script, /KABUL_PHOTO_PENDING_ARTWORK_IDS/);
  assert.match(script, /if \(window\.KABUL_PHOTO_PENDING_ARTWORK_IDS\.includes\(id\)\) return/);
  assert.match(script, /item\.status === 'photo-pending'/);
  assert.match(script, /const pausedTitles = new Set\(\['Veiled Memories', 'Echoes of Dawn', 'Quiet Horizon', 'Velvet Silence', 'Midnight Bloom'\]\)/);
  assert.match(script, /localStorage\.setItem\('pending-order', JSON\.stringify\(pendingOrder\)\)/);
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

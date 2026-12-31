window.KABUL_ARTWORK_PRICES = Object.freeze({
    'golden-horizon': 949,
    'liminal-equilibrium': 399,
    'veiled-memories': 699,
    'echoes-of-dawn': 449,
    'quiet-horizon': 329,
    'still-waters': 299,
    'amber-drift': 699,
    'velvet-silence': 549,
    'midnight-bloom': 599,
    'earth-harmony': 549,
    'ivory-harmony': 129,
});

window.KABUL_PHOTO_PENDING_ARTWORK_IDS = Object.freeze([
    'veiled-memories', 'echoes-of-dawn', 'quiet-horizon', 'velvet-silence', 'midnight-bloom',
]);

window.normalizeKabulArtCart = (items) => {
    if (!Array.isArray(items)) return [];
    const photoPendingIds = new Set(window.KABUL_PHOTO_PENDING_ARTWORK_IDS);
    return items.flatMap((item) => {
        const title = String(item.title || 'Artwork');
        const titleSlug = title.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
        const savedId = String(item.id || titleSlug);
        const id = window.KABUL_ARTWORK_PRICES[savedId] === undefined
            && window.KABUL_ARTWORK_PRICES[titleSlug] !== undefined
            ? titleSlug
            : savedId;
        if (photoPendingIds.has(id) || photoPendingIds.has(titleSlug)) return [];
        const savedPrice = Number(String(item.price || 0).replace(/[^0-9.]/g, '')) || 0;
        return [{
            id,
            title,
            price: window.KABUL_ARTWORK_PRICES[id] ?? savedPrice,
            image: String(item.image || 'images/optimized/abstract-2-canvas-640.jpg'),
            size: String(item.size || ''),
            quantity: Math.max(1, Number(item.quantity) || 1),
        }];
    });
};

window.filterKabulArtPendingOrder = (orderData) => {
    if (!orderData || typeof orderData.message !== 'string') return { order: orderData, removed: false };
    const pausedTitles = new Set(['Veiled Memories', 'Echoes of Dawn', 'Quiet Horizon', 'Velvet Silence', 'Midnight Bloom']);
    const lines = orderData.message.split('\n');
    const itemPattern = /^\s*\d+\s×\s(.+?)\s—\s\$([\d,]+)(?:\.\d{2})?\sCAD\s*$/i;
    const keptLines = lines.filter((line) => {
        const item = line.match(itemPattern);
        return !item || !pausedTitles.has(item[1].trim());
    });
    const removed = keptLines.length !== lines.length;
    if (!removed) return { order: orderData, removed: false };

    const remainingItems = keptLines.map((line) => line.match(itemPattern)).filter(Boolean);
    if (!remainingItems.length) return { order: null, removed: true };
    const subtotal = remainingItems.reduce((sum, [, , amount]) => sum + Number(amount.replaceAll(',', '')), 0);
    return {
        order: {
            ...orderData,
            message: keptLines.map((line) => line.startsWith('Artwork subtotal:')
                ? `Artwork subtotal: $${subtotal.toLocaleString('en-CA')} CAD`
                : line).join('\n'),
        },
        removed: true,
    };
};

document.addEventListener('DOMContentLoaded', () => {
    const rafThrottle = (callback) => {
        let scheduled = false;
        let latestArgs = [];

        return (...args) => {
            latestArgs = args;
            if (scheduled) return;
            scheduled = true;

            window.requestAnimationFrame(() => {
                scheduled = false;
                callback(...latestArgs);
            });
        };
    };

    let revealObserver;
    const activateReveal = (element) => element.classList.add('active');
    const observeReveals = (scope = document) => {
        const targets = scope.querySelectorAll?.('.reveal') || [];
        targets.forEach((reveal) => {
            const bounds = reveal.getBoundingClientRect();
            if (bounds.top < window.innerHeight && bounds.bottom > 0) activateReveal(reveal);
            if (revealObserver && !reveal.classList.contains('active')) revealObserver.observe(reveal);
        });
    };
    const revealHashTarget = () => {
        let targetId = '';
        try { targetId = decodeURIComponent(window.location.hash.slice(1)); } catch { return; }
        if (!targetId) return;
        const target = document.getElementById(targetId);
        if (!target) return;
        if (target.matches('.reveal')) activateReveal(target);
        target.querySelectorAll('.reveal').forEach(activateReveal);
        target.closest('section')?.querySelectorAll('.reveal').forEach(activateReveal);
    };
    const revealVisibleOnScroll = () => {
        document.querySelectorAll('.reveal:not(.active)').forEach((reveal) => {
            const bounds = reveal.getBoundingClientRect();
            if (bounds.top < window.innerHeight + 40 && bounds.bottom > 0) activateReveal(reveal);
        });
    };
    if ('IntersectionObserver' in window) {
        revealObserver = new IntersectionObserver((entries) => {
            entries.forEach((entry) => {
                if (entry.isIntersecting) {
                    activateReveal(entry.target);
                    revealObserver.unobserve(entry.target);
                }
            });
        }, { threshold: 0.05, rootMargin: '0px 0px -40px 0px' });
    }
    observeReveals();
    revealHashTarget();
    window.addEventListener('hashchange', revealHashTarget);
    window.addEventListener('scroll', revealVisibleOnScroll, { passive: true });
    window.addEventListener('resize', revealVisibleOnScroll, { passive: true });
    new MutationObserver((records) => records.forEach((record) => record.addedNodes.forEach((node) => {
        if (node.nodeType === Node.ELEMENT_NODE) {
            if (node.matches('.reveal')) {
                const bounds = node.getBoundingClientRect();
                if (bounds.top < window.innerHeight && bounds.bottom > 0) activateReveal(node);
                else revealObserver?.observe(node);
            }
            observeReveals(node);
        }
    }))).observe(document.body, { childList: true, subtree: true });
    window.setTimeout(() => document.querySelectorAll('.reveal:not(.active)').forEach(activateReveal), 3500);

    const navToggle = document.querySelector('.nav-toggle');
    const navMenu = document.getElementById('nav-menu');
    const navLinks = document.querySelectorAll('.nav-menu a');
    const sections = document.querySelectorAll('section[id]');
    const siteHeader = document.querySelector('.site-header');
    const scrollLocks = new Set();
    let menuScrollPosition = 0;

    const syncBodyScrollLock = () => {
        const shouldLock = scrollLocks.size > 0;
        document.body.classList.toggle('menu-open', scrollLocks.has('menu'));
        document.body.classList.toggle('modal-open', scrollLocks.has('artwork-modal'));
        document.body.classList.toggle('cart-open', scrollLocks.has('cart'));
        document.body.classList.toggle('lightbox-open', scrollLocks.has('lightbox'));
        document.body.style.overflow = shouldLock ? 'hidden' : '';
    };

    const lockScroll = (reason) => {
        scrollLocks.add(reason);
        syncBodyScrollLock();
    };

    const unlockScroll = (reason) => {
        scrollLocks.delete(reason);
        syncBodyScrollLock();
    };

    let sectionOffsets = [];

    const computeSectionOffsets = () => {
        sectionOffsets = Array.from(sections, (section) => ({
            id: section.getAttribute('id'),
            top: section.offsetTop,
        }));
    };

    const updateActiveLink = () => {
        let current = '';

        sectionOffsets.forEach((section) => {
            if (window.scrollY >= section.top - 220) {
                current = section.id;
            }
        });

        navLinks.forEach((link) => {
            link.classList.remove('active');
            if (link.getAttribute('href') === `#${current}`) {
                link.classList.add('active');
            }
        });
    };

    let navOverlay = null;
    const isMobileNav = () => window.innerWidth <= 768;

    const closeMenu = ({ restoreFocus = true, restoreScroll = true } = {}) => {
        if (!navToggle || !navMenu) return;
        if (!navMenu.classList.contains('active')) return;
        navMenu.classList.remove('active');
        navMenu.setAttribute('aria-hidden', String(isMobileNav()));
        navMenu.inert = isMobileNav();
        navToggle.setAttribute('aria-expanded', 'false');
        navToggle.setAttribute('aria-label', 'Open navigation');
        navOverlay?.classList.remove('active');
        navOverlay?.setAttribute('aria-hidden', 'true');
        if (navOverlay) navOverlay.inert = true;
        unlockScroll('menu');
        if (restoreScroll) {
            window.scrollTo({ top: menuScrollPosition, behavior: 'instant' });
        }
        if (restoreFocus) navToggle.focus({ preventScroll: true });
    };

    const openMenu = () => {
        if (!navToggle || !navMenu || !isMobileNav()) return;
        if (navMenu.classList.contains('active')) return;
        menuScrollPosition = window.scrollY;
        navMenu.classList.add('active');
        navMenu.setAttribute('aria-hidden', 'false');
        navMenu.inert = false;
        navToggle.setAttribute('aria-expanded', 'true');
        navToggle.setAttribute('aria-label', 'Close navigation');
        navOverlay?.classList.add('active');
        navOverlay?.setAttribute('aria-hidden', 'false');
        if (navOverlay) navOverlay.inert = false;
        lockScroll('menu');
    };

    if (navToggle && navMenu) {
        navToggle.setAttribute('aria-label', 'Open navigation');
        navOverlay = document.createElement('button');
        navOverlay.type = 'button';
        navOverlay.className = 'nav-menu-overlay';
        navOverlay.setAttribute('aria-label', 'Close navigation menu');
        navOverlay.setAttribute('aria-hidden', 'true');
        navOverlay.inert = true;
        document.body.appendChild(navOverlay);
        navMenu.setAttribute('aria-hidden', String(isMobileNav()));
        navMenu.inert = isMobileNav();
        navToggle.setAttribute('aria-expanded', 'false');

        navToggle.addEventListener('click', () => {
            const expanded = navToggle.getAttribute('aria-expanded') === 'true';
            if (expanded) {
                closeMenu();
            } else {
                openMenu();
            }
        });

        navOverlay.addEventListener('click', closeMenu);

        navMenu.querySelectorAll('a').forEach((link) => {
            link.addEventListener('click', () => {
                const targetUrl = new URL(link.href, window.location.href);
                const normalizePath = (path) =>
                    path.endsWith('/index.html') ? path.slice(0, -10) || '/' : path;
                const sameDocument =
                    targetUrl.origin === window.location.origin &&
                    normalizePath(targetUrl.pathname) === normalizePath(window.location.pathname) &&
                    targetUrl.search === window.location.search;
                const target = sameDocument && targetUrl.hash
                    ? document.getElementById(decodeURIComponent(targetUrl.hash.slice(1)))
                    : null;

                closeMenu({
                    restoreFocus: !sameDocument || !target,
                    restoreScroll: !sameDocument || !target,
                });
                if (target) {
                    window.requestAnimationFrame(() => {
                        target.setAttribute('tabindex', '-1');
                        target.focus({ preventScroll: true });
                    });
                }
            });
        });

        document.addEventListener('keydown', (event) => {
            if (!navMenu.classList.contains('active')) return;
            if (event.key === 'Escape') {
                event.preventDefault();
                closeMenu();
                return;
            }
            if (event.key !== 'Tab' || navLinks.length === 0) return;

            const activeElement = document.activeElement;
            const lastLink = navLinks[navLinks.length - 1];
            if (event.shiftKey && activeElement === navToggle) {
                event.preventDefault();
                lastLink.focus();
            } else if (!event.shiftKey && activeElement === lastLink) {
                event.preventDefault();
                navToggle.focus();
            } else if (
                activeElement !== navToggle &&
                !navMenu.contains(activeElement)
            ) {
                event.preventDefault();
                navLinks[0].focus();
            }
        });

        document.addEventListener('click', (event) => {
            if (!navMenu.classList.contains('active')) return;
            if (event.target.closest('.nav-menu, .nav-toggle')) return;
            closeMenu();
        });

        window.addEventListener('resize', () => {
            if (!isMobileNav() && navMenu.classList.contains('active')) {
                closeMenu({ restoreFocus: false });
            } else if (isMobileNav() && !navMenu.classList.contains('active')) {
                navMenu.setAttribute('aria-hidden', 'true');
                navMenu.inert = true;
            } else {
                navMenu.setAttribute('aria-hidden', 'false');
                navMenu.inert = false;
            }
        }, { passive: true });
    }

    computeSectionOffsets();
    const updateActiveLinkOnScroll = rafThrottle(updateActiveLink);
    const refreshSectionOffsets = rafThrottle(() => {
        computeSectionOffsets();
        updateActiveLink();
    });

    window.addEventListener('scroll', updateActiveLinkOnScroll, { passive: true });
    window.addEventListener('resize', refreshSectionOffsets, { passive: true });
    updateActiveLink();
    const lightbox = document.getElementById('lightbox');
    const lightboxImage = document.getElementById('lightbox-image');
    const lightboxTitle = document.getElementById('lightbox-title');
    const lightboxMedium = document.getElementById('lightbox-medium');
    const lightboxSize = document.getElementById('lightbox-size');
    const lightboxPrice = document.getElementById('lightbox-price');
    const lightboxDescription = document.getElementById('lightbox-description');
    const lightboxClose = document.querySelector('.lightbox-close');
    const searchInput = document.getElementById('search-input') || document.getElementById('gallery-search');
    const galleryAdminToggle = document.getElementById('gallery-admin-toggle');
    const galleryAdminPanel = document.getElementById('gallery-admin-panel');
    const addGalleryItem = document.getElementById('add-gallery-item');
    const galleryEditList = document.getElementById('gallery-edit-list');
    const galleryGrid = document.getElementById('gallery-grid') || document.querySelector('.projects-grid');

    const adminBgColorInput = document.getElementById('admin-bg-color');
    const adminTextColorInput = document.getElementById('admin-text-color');
    const adminAccentColorInput = document.getElementById('admin-accent-color');
    const adminButtonTextColorInput = document.getElementById('admin-button-text-color');
    const adminHeadingFontSelect = document.getElementById('admin-heading-font');
    const adminBodyFontSelect = document.getElementById('admin-body-font');
    const adminSiteLogoInput = document.getElementById('admin-site-logo');
    const adminHeroTitleInput = document.getElementById('admin-hero-title');
    const adminHeroCopyInput = document.getElementById('admin-hero-copy');
    const saveAdminThemeButton = document.getElementById('save-admin-theme');
    const resetAdminThemeButton = document.getElementById('reset-admin-theme');
    const saveAdminContentButton = document.getElementById('save-admin-content');
    const heroTitle = document.getElementById('hero-title');
    const heroCopy = document.querySelector('.hero-copy');
    const siteLogoLink = document.querySelector('.logo');
    const siteLogoImage = document.querySelector('.logo-image');

    const urlParams = new URLSearchParams(window.location.search);
    const isAdmin = urlParams.get('admin') === '1' || localStorage.getItem('kabulArtAdmin') === 'true';

    const defaultTheme = {
        bodyBg: '#111111',
        textColor: '#FFFFFF',
        accentColor: '#F5E7C6',
        buttonText: '#000000',
        headingFont: 'Playfair Display, serif',
        bodyFont: 'Inter, system-ui, sans-serif',
    };

    const defaultContent = {
        siteLogo: '',
        heroTitle: 'Original Abstract Art for Modern Interiors',
        heroCopy: 'Discover handcrafted original paintings created by Farhad. Each artwork is one of a kind, bringing texture, emotion, and timeless elegance into your home.',
    };

    const fallbackPaintings = [
        {
            title: 'Golden Horizon',
            slug: 'golden-horizon',
            medium: 'Acrylic on Canvas',
            dimensions: '48 × 36 in',
            price: window.KABUL_ARTWORK_PRICES['golden-horizon'],
            status: 'available',
            image: 'images/paintings/abstract-2-canvas.png',
            altText: 'Golden Horizon original abstract painting by Farhad',
            description: 'Golden Horizon is a luminous abstract composition layered with rich texture, warm metallic tones, and an expansive sense of movement. It is designed to bring elegance, depth, and quiet presence into contemporary interiors.',
            featured: true,
            year: '2026',
        },
        {
            title: 'Liminal Equilibrium',
            slug: 'liminal-equilibrium',
            medium: 'Oil on Canvas',
            dimensions: '16 × 20 in',
            price: window.KABUL_ARTWORK_PRICES['liminal-equilibrium'],
            status: 'available',
            image: 'images/paintings/liminal-equilibrium.png',
            altText: 'Liminal Equilibrium original abstract painting by Farhad',
            description: 'Liminal Equilibrium is an original abstract oil painting on canvas by Farhad for Kabul Art, designed to bring warmth, depth, and calm to modern interiors.',
            featured: true,
            year: '2024',
        },
        {
            title: 'Veiled Memories',
            slug: 'veiled-memories',
            medium: 'Mixed Media',
            dimensions: '30 × 40 in',
            price: window.KABUL_ARTWORK_PRICES['veiled-memories'],
            status: 'photo-pending',
            image: '',
            altText: 'Veiled Memories original abstract painting by Farhad',
            description: 'Veiled Memories is an original abstract mixed media painting by Farhad for Kabul Art, layered with translucent forms and atmospheric depth.',
            featured: true,
            year: '2024',
        },
        {
            title: 'Echoes of Dawn',
            slug: 'echoes-of-dawn',
            medium: 'Oil on canvas',
            dimensions: '20 × 24 in',
            price: window.KABUL_ARTWORK_PRICES['echoes-of-dawn'],
            status: 'photo-pending',
            image: '',
            altText: 'Echoes of Dawn original abstract oil painting on canvas by Kabul Art',
            description: 'Echoes of Dawn is an original abstract oil painting on canvas by Farhad for Kabul Art, with soft luminous forms and contemplative depth.',
            year: '2024',
        },
        {
            title: 'Quiet Horizon',
            slug: 'quiet-horizon',
            medium: 'Acrylic on canvas',
            dimensions: '18 × 24 in',
            price: window.KABUL_ARTWORK_PRICES['quiet-horizon'],
            status: 'photo-pending',
            image: '',
            altText: 'Quiet Horizon original abstract acrylic painting on canvas by Kabul Art',
            description: 'Quiet Horizon is an original abstract acrylic painting on canvas by Farhad for Kabul Art, designed to bring calm, balance, and elegance to modern interiors.',
            year: '2024',
        },
        {
            title: 'Still Waters',
            slug: 'still-waters',
            medium: 'Mixed media',
            dimensions: '16 × 20 in',
            price: window.KABUL_ARTWORK_PRICES['still-waters'],
            status: 'available',
            image: 'images/paintings/still-waters.png',
            altText: 'Still Waters original abstract mixed media painting by Kabul Art',
            description: 'Still Waters is an original abstract mixed media painting by Farhad for Kabul Art, with reflective layers and quiet depth for contemporary interiors.',
            year: '2024',
        },
        {
            title: 'Amber Drift',
            slug: 'amber-drift',
            medium: 'Acrylic on canvas',
            dimensions: '40 × 30 in',
            price: window.KABUL_ARTWORK_PRICES['amber-drift'],
            status: 'available',
            image: 'images/paintings/amber-drift.png',
            altText: 'Amber Drift original abstract acrylic painting on canvas by Kabul Art',
            description: 'Amber Drift is an original abstract acrylic painting on canvas by Farhad for Kabul Art, featuring warm golden tones and luminous movement.',
            year: '2024',
        },
        {
            title: 'Velvet Silence',
            slug: 'velvet-silence',
            medium: 'Oil on canvas',
            dimensions: '28 × 22 in',
            price: window.KABUL_ARTWORK_PRICES['velvet-silence'],
            status: 'photo-pending',
            image: '',
            altText: 'Velvet Silence original abstract oil painting on canvas by Kabul Art',
            description: 'Velvet Silence is an original abstract oil painting on canvas by Farhad for Kabul Art, with rich layered tones, stillness, and depth for modern interiors.',
            year: '2024',
        },
        {
            title: 'Midnight Bloom',
            slug: 'midnight-bloom',
            medium: 'Mixed media',
            dimensions: '34 × 28 in',
            price: window.KABUL_ARTWORK_PRICES['midnight-bloom'],
            status: 'photo-pending',
            image: '',
            altText: 'Midnight Bloom original abstract mixed media painting by Kabul Art',
            description: 'Midnight Bloom is an original abstract mixed media painting by Farhad for Kabul Art, with layered texture, shadowed forms, and quiet dramatic depth.',
            year: '2024',
        },
        {
            title: 'Earth & Harmony',
            slug: 'earth-harmony',
            medium: 'Original acrylic on stretched canvas with hand-applied raised texture',
            dimensions: '2 canvases; each 24 × 30 in; set 48 × 30 in (excluding spacing)',
            price: window.KABUL_ARTWORK_PRICES['earth-harmony'],
            status: 'available',
            image: 'images/paintings/earth-harmony-set.webp.png',
            altText: 'Earth & Harmony pair of raised-texture abstract canvases in cream and warm brown',
            description: 'A set of two unframed stretched canvases in original acrylic with hand-applied raised texture. Each canvas measures 24 × 30 inches (61 × 76.2 cm); the pair measures 48 × 30 inches excluding spacing.',
            featured: true,
        },
        {
            title: 'Ivory Harmony',
            slug: 'ivory-harmony',
            medium: 'Original acrylic on stretched canvas with hand-applied raised 3D texture',
            dimensions: '30 × 40 cm (approximately 12 × 16 in)',
            price: window.KABUL_ARTWORK_PRICES['ivory-harmony'],
            status: 'available',
            image: 'images/paintings/ivory-harmony.webp',
            altText: 'Ivory Harmony unframed black and off-white abstract canvas with raised curved texture',
            description: 'An unframed black and off-white abstract canvas in original acrylic on stretched canvas with hand-applied raised 3D texture. Dimensions are 30 × 40 cm (approximately 12 × 16 inches).',
            featured: true,
            year: '2026',
        },
    ];

    const artworkPageMap = Object.fromEntries(
        fallbackPaintings.map(({ slug }) => [slug, `${slug}.html`]),
    );

    const defaultPublicSettings = {
        hero_title: defaultContent.heroTitle,
        hero_copy: defaultContent.heroCopy,
        contact_heading: 'Commission or Purchase',
        contact_intro_title: 'Interested in a painting or custom commission?',
        contact_intro_copy: 'Send me a message and I will reply within 48 hours.',
        contact_email: '',
        contact_phone: '',
        instagram_url: '',
        facebook_url: '',
        pinterest_url: '',
        shipping_note: '',
        footer_blurb: 'Original abstract paintings in acrylic and oil.\nHandcrafted with passion.',
        footer_email: 'info@kabulart.ca',
        footer_copyright: '© 2026 Kabul Art • All Rights Reserved • Handcrafted by Farhad',
    };

    const getSavedTheme = () => {
        try {
            return JSON.parse(localStorage.getItem('kabulArtTheme')) || {};
        } catch (error) {
            return {};
        }
    };

    const getSavedContent = () => {
        try {
            return JSON.parse(localStorage.getItem('kabulArtContent')) || {};
        } catch (error) {
            return {};
        }
    };

    const applyTheme = (theme) => {
        const root = document.documentElement;
        root.style.setProperty('--body-bg', theme.bodyBg || defaultTheme.bodyBg);
        root.style.setProperty('--text-color', theme.textColor || defaultTheme.textColor);
        root.style.setProperty('--accent-color', theme.accentColor || defaultTheme.accentColor);
        root.style.setProperty('--button-text', theme.buttonText || defaultTheme.buttonText);
        root.style.setProperty('--heading-font', theme.headingFont || defaultTheme.headingFont);
        root.style.setProperty('--body-font', theme.bodyFont || defaultTheme.bodyFont);
    };

    const applyContent = (content) => {
        if (siteLogoImage) {
            siteLogoImage.alt = content.siteLogo ? content.siteLogo : 'Kabul Art Logo';
        }
        if (heroTitle) heroTitle.innerHTML = (content.heroTitle || defaultContent.heroTitle).replace(/\n/g, '<br>');
        if (heroCopy) heroCopy.textContent = content.heroCopy || defaultContent.heroCopy;
    };

    const saveThemeState = (theme) => {
        localStorage.setItem('kabulArtTheme', JSON.stringify(theme));
    };

    const saveContentState = (content) => {
        localStorage.setItem('kabulArtContent', JSON.stringify(content));
    };

    const collectThemeFromInputs = () => ({
        bodyBg: adminBgColorInput?.value || defaultTheme.bodyBg,
        textColor: adminTextColorInput?.value || defaultTheme.textColor,
        accentColor: adminAccentColorInput?.value || defaultTheme.accentColor,
        buttonText: adminButtonTextColorInput?.value || defaultTheme.buttonText,
        headingFont: adminHeadingFontSelect?.value || defaultTheme.headingFont,
        bodyFont: adminBodyFontSelect?.value || defaultTheme.bodyFont,
    });

    const collectContentFromInputs = () => ({
        siteLogo: adminSiteLogoInput?.value.trim() || defaultContent.siteLogo,
        heroTitle: adminHeroTitleInput?.value.trim() || defaultContent.heroTitle,
        heroCopy: adminHeroCopyInput?.value.trim() || defaultContent.heroCopy,
    });

    const updateAdminInputs = (theme, content) => {
        if (adminBgColorInput) adminBgColorInput.value = theme.bodyBg || defaultTheme.bodyBg;
        if (adminTextColorInput) adminTextColorInput.value = theme.textColor || defaultTheme.textColor;
        if (adminAccentColorInput) adminAccentColorInput.value = theme.accentColor || defaultTheme.accentColor;
        if (adminButtonTextColorInput) adminButtonTextColorInput.value = theme.buttonText || defaultTheme.buttonText;
        if (adminHeadingFontSelect) adminHeadingFontSelect.value = theme.headingFont || defaultTheme.headingFont;
        if (adminBodyFontSelect) adminBodyFontSelect.value = theme.bodyFont || defaultTheme.bodyFont;
        if (adminSiteLogoInput) adminSiteLogoInput.value = content.siteLogo || defaultContent.siteLogo;
        if (adminHeroTitleInput) adminHeroTitleInput.value = content.heroTitle || defaultContent.heroTitle;
        if (adminHeroCopyInput) adminHeroCopyInput.value = content.heroCopy || defaultContent.heroCopy;
    };

    const loadAdminSettings = () => {
        const theme = { ...defaultTheme, ...getSavedTheme() };
        const content = { ...defaultContent, ...getSavedContent() };
        applyTheme(theme);
        applyContent(content);
        updateAdminInputs(theme, content);
    };

    const formatCurrency = (value) => {
        const amount = Number(value);
        if (!Number.isFinite(amount)) return 'Contact for price';
        return `$${amount.toLocaleString('en-CA')} CAD`;
    };

    const formatMediumLabel = (medium = '') => {
        if (!medium) return 'Original artwork';
        return /^original\b/i.test(medium) ? medium : `Original ${medium}`;
    };

    const getArtworkPageHref = (slug = '') => artworkPageMap[slug] || 'index.html#gallery';

    const applyPublicSettings = (settings = {}) => {
        if (heroTitle && settings.hero_title) {
            heroTitle.innerHTML = settings.hero_title.replace(/\n/g, '<br>');
        }

        if (heroCopy && settings.hero_copy) {
            heroCopy.textContent = settings.hero_copy;
        }

        const contactHeading = document.querySelector('.contact-section .section-heading h2');
        const contactIntroTitle = document.querySelector('.contact-intro h3');
        const contactIntroCopy = document.querySelector('.contact-intro p:last-child');
        const footerBlurb = document.querySelector('.site-footer .footer-column p');
        const footerBottom = document.querySelector('.footer-bottom p');
        const shippingCard = Array.from(document.querySelectorAll('.store-card')).find((card) => card.querySelector('h3')?.textContent.trim() === 'Shipping Information');

        if (contactHeading && settings.contact_heading) {
            contactHeading.textContent = settings.contact_heading;
        }

        if (contactIntroTitle && settings.contact_intro_title) {
            contactIntroTitle.textContent = settings.contact_intro_title;
        }

        if (contactIntroCopy && settings.contact_intro_copy) {
            contactIntroCopy.textContent = settings.contact_intro_copy;
        }

        const emailField = document.getElementById('email');
        if (emailField && settings.contact_email) {
            emailField.placeholder = settings.contact_email;
        }

        if (shippingCard && settings.shipping_note) {
            const shippingCopy = shippingCard.querySelector('p');
            if (shippingCopy) {
                shippingCopy.textContent = settings.shipping_note;
            }
        }

        if (footerBlurb && settings.footer_blurb) {
            footerBlurb.innerHTML = settings.footer_blurb.replace(/\n/g, '<br>');
        }

        if (footerBottom && settings.footer_copyright) {
            footerBottom.textContent = settings.footer_copyright;
        }
    };

    if (urlParams.get('admin') === '1') {
        localStorage.setItem('kabulArtAdmin', 'true');
    }

    loadAdminSettings();

    const optimizedCardImages = {
        'golden-horizon': 'images/optimized/abstract-2-canvas-640.jpg',
        'liminal-equilibrium': 'images/optimized/liminal-equilibrium-640.jpg',
        'still-waters': 'images/optimized/still-waters-640.jpg',
        'amber-drift': 'images/optimized/amber-drift-640.webp',
        'earth-harmony': 'images/optimized/earth-harmony-set-480.webp',
        'ivory-harmony': 'images/optimized/ivory-harmony-360.webp',
    };

    const responsiveCardImageSets = {
        'still-waters': 'images/optimized/still-waters-480.webp 480w, images/optimized/still-waters-800.webp 800w, images/optimized/still-waters-1122.webp 1122w',
        'amber-drift': 'images/optimized/amber-drift-480.webp 480w, images/optimized/amber-drift-640.webp 640w, images/optimized/amber-drift-800.webp 800w',
        'earth-harmony': 'images/optimized/earth-harmony-set-480.webp 480w, images/optimized/earth-harmony-set-800.webp 800w, images/optimized/earth-harmony-set-1200.webp 1200w, images/optimized/earth-harmony-set-1536.webp 1536w',
        'ivory-harmony': 'images/optimized/ivory-harmony-360.webp 360w, images/optimized/ivory-harmony-640.webp 640w, images/optimized/ivory-harmony-960.webp 960w, images/optimized/ivory-harmony-1086.webp 1086w',
    };

    const getResponsiveCardImageAttributes = (slug) => {
        const srcset = responsiveCardImageSets[slug];
        return srcset ? `srcset="${srcset}" sizes="(max-width: 700px) 90vw, (max-width: 1100px) 45vw, 33vw"` : '';
    };

    // Filter Logic
    const filterGallery = () => {
        searchTerm = searchInput?.value.toLowerCase().trim() || '';
        applyGalleryFilters();
    };

    // Event Listeners
    searchInput?.addEventListener('input', filterGallery);

    document.querySelectorAll('.filter-btn').forEach((button) => {
        button.addEventListener('click', () => {
            if (button.dataset.filter === 'all') {
                document.querySelectorAll('.filter-btn').forEach((btn) => btn.classList.remove('active'));
                button.classList.add('active');
                activeFilter = 'all';
            } else {
                document.querySelector('[data-filter="all"]')?.classList.remove('active');
                button.classList.toggle('active');
                activeFilter = button.classList.contains('active') ? button.dataset.filter : 'all';
            }
            if (document.querySelectorAll('.filter-btn.active').length === 0) {
                document.querySelector('[data-filter="all"]')?.classList.add('active');
                activeFilter = 'all';
            }
            filterGallery();
        });
    });

    let activeFilter = 'all';
    let searchTerm = '';

    const getGalleryState = () => {
        const saved = localStorage.getItem('gallery-items');
        if (saved) return JSON.parse(saved);
        return Array.from(document.querySelectorAll('.projects-grid .project-card')).map((card) => ({
            id: card.dataset.title?.toLowerCase().replace(/\s+/g, '-'),
            title: card.dataset.title || 'Untitled',
            image: card.dataset.image || card.querySelector('.project-image')?.src || '',
            medium: card.dataset.medium || '',
            status: card.dataset.status || '',
            size: card.dataset.size || '',
            price: card.dataset.price || '',
            description: card.dataset.description || '',
        }));
    };

    let galleryItems = getGalleryState();

    const saveGalleryState = (items) => {
        localStorage.setItem('gallery-items', JSON.stringify(items));
    };

    const renderGalleryGrid = () => {
        if (!galleryGrid) return;
        galleryGrid.innerHTML = galleryItems.map((item) => `
            <article class="project-card reveal" data-medium="${item.medium}" data-status="${item.status}" data-title="${item.title}" data-image="${item.image}" data-size="${item.size}" data-price="${item.price}" data-description="${item.description}">
                ${item.status === 'photo-pending' ? '<div class="artwork-photo-placeholder" role="note">Photography coming soon</div>' : `<img class="project-image" src="${item.cardImage || optimizedCardImages[item.id] || item.image}" ${getResponsiveCardImageAttributes(item.id)} alt="${item.alt || `${item.title} original artwork`}" loading="lazy" decoding="async" data-lightbox-src="${item.image}">`}
                <div class="project-info">
                    <div class="painting-badges">
                        <span class="badge ${item.status === 'sold' || item.status === 'Sold' ? 'badge-sold' : 'badge-available'}">${item.status === 'photo-pending' ? 'Photography coming soon' : item.status || 'Available'}</span>
                    </div>
                    <span>${item.medium} • ${item.size}</span>
                    <h3>${item.title}</h3>
                    <p>${item.price}</p>
                    ${item.status === 'photo-pending' ? '<span class="purchase-unavailable">Purchases paused until original photography is verified.</span>' : `<button class="button small-button add-to-cart" type="button" data-title="${item.title}" data-price="${String(item.price).replace(/[^0-9]/g, '')}" data-image="${item.image}" data-size="${item.size}">Add to Cart</button>`}
                </div>
            </article>
        `).join('');
        bindGalleryCardEvents();
        applyGalleryFilters();
    };

    const getGalleryCards = () => document.querySelectorAll('.projects-grid .project-card');

    const applyGalleryFilters = () => {
        const normalizedSearch = searchTerm.trim().toLowerCase();
        getGalleryCards().forEach((card) => {
            const title = card.dataset.title?.toLowerCase() || '';
            const medium = (card.dataset.medium || '').toLowerCase();
            const status = (card.dataset.status || '').toLowerCase();
            const matchesSearch = title.includes(normalizedSearch);
            const matchesFilter = activeFilter === 'all' || medium.includes(activeFilter) || status === activeFilter;
            card.style.display = matchesSearch && matchesFilter ? '' : 'none';
        });
    };

    const bindGalleryCardEvents = () => {
        getGalleryCards().forEach((card) => {
            if (card.dataset.galleryBound === 'true') return;
            if (card.dataset.status === 'photo-pending') {
                card.dataset.galleryBound = 'true';
                return;
            }
            const image = card.querySelector('.project-image');

            card.addEventListener('click', (event) => {
                if (event.target.closest('.button, .small-button')) return;
                event.preventDefault();
                openLightbox(card);
            });

            image?.addEventListener('click', (event) => {
                event.stopPropagation();
                openLightbox(card);
            });

            card.addEventListener('keydown', (event) => {
                if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault();
                    openLightbox(card);
                }
            });

            card.setAttribute('tabindex', '0');
            card.setAttribute('role', 'button');
            card.dataset.galleryBound = 'true';
        });
    };

    const updateGalleryData = () => {
        saveGalleryState(galleryItems);
        renderGalleryEditor();
        renderGalleryGrid();
    };

    const renderGalleryEditor = () => {
        galleryEditList.innerHTML = galleryItems.map((item) => `
            <div class="gallery-edit-item" data-id="${item.id}">
                <div class="gallery-edit-fields">
                    <div class="gallery-edit-preview">
                        <img src="${item.image}" alt="${item.title}">
                        <p>${item.title}</p>
                    </div>
                    <input type="text" class="gallery-title-input" placeholder="Painting title" value="${item.title}">
                    <input type="text" class="gallery-image-input" placeholder="Image URL" value="${item.image}">
                    <input type="file" accept="image/*" class="gallery-upload-input">
                </div>
                <div class="gallery-edit-actions">
                    <button type="button" class="button secondary-button save-gallery-item">Save</button>
                    <button type="button" class="button secondary-button remove-gallery-item">Remove</button>
                </div>
            </div>
        `).join('');

        galleryEditList.querySelectorAll('.gallery-upload-input').forEach((input) => {
            input.addEventListener('change', (event) => {
                const file = event.target.files?.[0];
                const card = input.closest('.gallery-edit-item');
                if (!file || !card) return;
                const previewImage = card.querySelector('.gallery-edit-preview img');
                const reader = new FileReader();
                reader.onload = () => {
                    if (!previewImage) return;
                    previewImage.src = reader.result;
                    const itemId = card.dataset.id;
                    const item = galleryItems.find((entry) => entry.id === itemId);
                    if (item) {
                        item.image = reader.result;
                        updateGalleryData();
                    }
                };
                reader.readAsDataURL(file);
            });
        });

        galleryEditList.querySelectorAll('.save-gallery-item').forEach((btn) => {
            btn.addEventListener('click', () => {
                const card = btn.closest('.gallery-edit-item');
                if (!card) return;
                const itemId = card.dataset.id;
                const titleInput = card.querySelector('.gallery-title-input');
                const imageInput = card.querySelector('.gallery-image-input');
                const item = galleryItems.find((entry) => entry.id === itemId);
                if (!item || !titleInput || !imageInput) return;
                item.title = titleInput.value.trim() || item.title;
                item.image = imageInput.value.trim() || item.image;
                updateGalleryData();
            });
        });

        galleryEditList.querySelectorAll('.remove-gallery-item').forEach((btn) => {
            btn.addEventListener('click', () => {
                const card = btn.closest('.gallery-edit-item');
                if (!card) return;
                const itemId = card.dataset.id;
                galleryItems = galleryItems.filter((entry) => entry.id !== itemId);
                updateGalleryData();
            });
        });
    };

    const normalizePainting = (painting) => {
        const numericPrice = Number(String(painting.price ?? '').replace(/[^0-9.]/g, ''));
        const medium = painting.medium || '';
        const normalizedMedium = medium.toLowerCase();
        const normalizedStatus = (painting.status || 'available').toLowerCase();
        const slug = painting.slug || createSlugFromTitle(painting.title || '');
        const image = painting.image || (normalizedStatus === 'photo-pending' ? '' : 'images/paintings/abstract-2-canvas.png');

        return {
            id: painting.id || slug || `painting-${Date.now()}`,
            title: painting.title || 'Untitled',
            slug,
            image,
            cardImage: painting.cardImage || optimizedCardImages[slug] || image,
            medium,
            mediumKey: normalizedMedium.includes('oil') ? 'oil' : normalizedMedium.includes('mixed') ? 'mixed' : 'acrylic',
            status: normalizedStatus,
            size: painting.dimensions || painting.size || '',
            priceValue: Number.isFinite(numericPrice) ? numericPrice : 0,
            price: formatCurrency(numericPrice),
            description: painting.description || '',
            alt: painting.altText || `${painting.title || 'Artwork'} painting by Farhad`,
            featured: Boolean(painting.featured),
            year: painting.year || '',
        };
    };

    const createSlugFromTitle = (title = '') => title.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');

    const renderFeaturedCollection = (items) => {
        const collectionGrid = document.querySelector('.featured-collection-grid');
        if (!collectionGrid || !items.length) return;

        collectionGrid.innerHTML = items.map((item) => `
            <article class="collection-card">
              ${item.status === 'photo-pending' ? '<div class="artwork-photo-placeholder" role="note">Photography coming soon</div>' : `<img src="${item.cardImage || item.image}" ${getResponsiveCardImageAttributes(item.slug)} alt="${item.alt}" loading="lazy" decoding="async">`}
              <div class="collection-card-body">
                <h3>${item.title}</h3>
                <p class="card-subtitle">${formatMediumLabel(item.medium)}</p>
                <p class="card-meta">${item.size || 'Custom size'}</p>
                <p class="card-status">${item.status === 'photo-pending' ? 'Photography coming soon' : item.status === 'sold' ? 'Sold' : item.status === 'reserved' ? 'Reserved' : 'Available'}</p>
                <p class="card-price">${item.price}</p>
                <div class="painting-actions">
                  <a class="button small-button secondary-button" href="${getArtworkPageHref(item.slug)}">View Artwork</a>
                  ${item.status === 'photo-pending' ? '<span class="purchase-unavailable">Purchases paused until original photography is verified.</span>' : `<button class="button small-button add-to-cart" type="button" data-title="${item.title}" data-price="${item.priceValue}" data-image="${item.image}" data-size="${item.size}">Add to Cart</button>`}
                </div>
              </div>
            </article>
        `).join('');
    };

    const renderHomepageFeature = (item) => {
        if (!item) return;

        const featureCard = document.querySelector('#homepage-featured-artwork .painting-detail-card');
        if (!featureCard) return;

        const image = featureCard.querySelector('.painting-detail-image');
        const title = featureCard.querySelector('#painting-title');
        const metaRows = featureCard.querySelectorAll('.painting-meta div strong');
        const actionLink = featureCard.querySelector('.painting-actions .primary-button');
        const buyLink = featureCard.querySelector('.painting-actions .secondary-button');

        if (image) {
            image.src = item.image;
            image.alt = item.alt;
        }

        if (title) title.textContent = item.title;
        if (metaRows[0]) metaRows[0].textContent = item.price;
        if (metaRows[1]) metaRows[1].textContent = item.size || 'Custom size';
        if (metaRows[2]) metaRows[2].textContent = item.medium || 'Original artwork';
        if (metaRows[3]) metaRows[3].textContent = item.year || 'Current Collection';
        if (metaRows[4]) metaRows[4].textContent = item.status === 'sold' ? 'Sold' : item.status === 'reserved' ? 'Reserved' : 'Available';
        if (actionLink) actionLink.href = getArtworkPageHref(item.slug);
        if (buyLink) {
            buyLink.href = '/#contact';
            buyLink.textContent = 'Buy Now';
        }
    };

    const applyArtworkTemplate = (painting) => {
        if (!painting) return;

        const bodySlug = document.body.dataset.artworkSlug;
        if (!bodySlug) return;

        document.title = `${painting.title} | Kabul Art`;

        const mainTitle = document.querySelector('#artwork-title, .painting-detail-info h1');
        const priceTag = document.querySelector('.price-tag, .price-amount');
        const description = document.querySelector('.lightbox-description');
        const mainImage = document.querySelector('[data-gallery-main], #artwork-main, #detail-main-image');
        const modalImage = document.querySelector('[data-gallery-modal-image], #viewer-modal-image');
        const thumbButton = document.querySelector('.thumb-btn.active');
        const availabilityBadge = document.querySelector('.availability-badge');
        const detailBadges = document.querySelector('.detail-badges');
        const metaRows = document.querySelectorAll('.painting-meta div');
        const specTerms = document.querySelectorAll('.artwork-specs dt');
        const addToCart = document.querySelector('[data-add-to-cart]');
        const wishlistButton = document.querySelector('[data-wishlist-button]');

        if (mainTitle) mainTitle.textContent = painting.title;
        if (priceTag) priceTag.textContent = painting.price;
        if (description && painting.description) description.textContent = painting.description;

        const previewImage = thumbButton?.dataset.preview || painting.image;
        const previewSrcset = thumbButton?.dataset.previewSrcset;
        [mainImage, modalImage].forEach((imageNode) => {
            if (!imageNode) return;
            imageNode.src = previewImage;
            imageNode.alt = painting.alt;
        });
        if (mainImage && previewSrcset) {
            mainImage.srcset = previewSrcset;
            mainImage.sizes = '(max-width: 700px) 90vw, (max-width: 1200px) 50vw, 600px';
        }

        if (thumbButton) {
            thumbButton.dataset.image = painting.image;
            thumbButton.dataset.alt = painting.alt;
            const thumbImage = thumbButton.querySelector('img');
            if (thumbImage) thumbImage.src = previewImage;
        }

        if (availabilityBadge) {
            availabilityBadge.textContent = painting.status === 'sold' ? 'Sold' : painting.status === 'reserved' ? 'Reserved' : 'In Stock';
        }

        if (detailBadges) {
            const availability = detailBadges.querySelector('.badge');
            if (availability) {
                availability.textContent = painting.status === 'sold' ? 'Sold' : painting.status === 'reserved' ? 'Reserved' : 'Available';
                availability.className = `badge ${painting.status === 'sold' ? 'badge-sold' : 'badge-available'}`;
            }
        }

        if (metaRows.length) {
            const values = [painting.price, painting.size || 'Custom size', painting.medium || 'Original artwork', painting.year || 'Current Collection', painting.status === 'sold' ? 'Sold' : painting.status === 'reserved' ? 'Reserved' : 'Available for worldwide shipping'];
            metaRows.forEach((row, index) => {
                const strong = row.querySelector('strong');
                if (strong && values[index]) strong.textContent = values[index];
            });
        }

        if (specTerms.length) {
            const valuesByLabel = {
                medium: painting.medium || 'Original artwork',
                dimensions: painting.size || 'Custom size',
                year: painting.year || 'Current Collection',
                availability: painting.status === 'sold' ? 'Sold' : painting.status === 'reserved' ? 'Reserved' : 'Available',
            };

            specTerms.forEach((term) => {
                const key = term.textContent.trim().toLowerCase();
                const valueNode = term.nextElementSibling;
                if (valueNode && valuesByLabel[key]) {
                    valueNode.textContent = valuesByLabel[key];
                }
            });
        }

        if (addToCart) {
            addToCart.dataset.id = painting.slug;
            addToCart.dataset.title = painting.title;
            addToCart.dataset.price = String(painting.priceValue);
            addToCart.dataset.image = painting.image;
            addToCart.dataset.size = painting.size || '';
        }

        if (wishlistButton) {
            wishlistButton.dataset.artworkId = painting.slug;
        }
    };

    const hydratePublicSite = () => {
        let paintingsData = fallbackPaintings.map(normalizePainting);
        let settingsData = defaultPublicSettings;

        applyPublicSettings(settingsData);

        if (galleryGrid) {
            galleryItems = paintingsData.map((item) => ({
                id: item.id,
                title: item.title,
                image: item.image,
                alt: item.alt,
                medium: item.mediumKey,
                status: item.status,
                size: item.size,
                price: item.price,
                description: item.description,
            }));
            renderGalleryGrid();
        }

        renderFeaturedCollection(paintingsData.filter((item) => item.featured || item.status === 'available'));
        renderHomepageFeature(paintingsData.find((item) => item.featured) || paintingsData[0]);

        const artworkSlug = document.body.dataset.artworkSlug;
        if (artworkSlug) {
            const matchingPainting = paintingsData.find((item) => item.slug === artworkSlug);
            if (matchingPainting && matchingPainting.status !== 'photo-pending') {
                applyArtworkTemplate(matchingPainting);
            }
        }
    };

    const addNewGalleryItem = () => {
        const newItem = {
            id: `painting-${Date.now()}`,
            title: 'New Painting',
            image: 'images/paintings/abstract-2-canvas.png',
            medium: 'Acrylic',
            status: 'Available',
            size: '16" × 20"',
            price: '$750',
            description: 'New painting added via gallery editor.',
        };
        galleryItems.push(newItem);
        updateGalleryData();
    };

    const adminBadge = document.getElementById('admin-badge');
    if (!isAdmin) {
        if (galleryAdminToggle) {
            galleryAdminToggle.classList.add('hidden');
            galleryAdminToggle.style.display = 'none';
        }
        if (galleryAdminPanel) {
            galleryAdminPanel.classList.add('hidden');
        }
        if (adminBadge) {
            adminBadge.classList.add('hidden');
        }
    } else if (adminBadge) {
        adminBadge.classList.remove('hidden');
    }

    const closeGalleryEditor = document.getElementById('close-gallery-editor');

    const setAdminEditorState = (isOpen) => {
        galleryAdminPanel?.classList.toggle('hidden', !isOpen);
        adminBadge?.classList.toggle('admin-active', isOpen);
        if (adminBadge) {
            adminBadge.textContent = isOpen ? 'Editing Gallery' : 'Admin Mode';
        }
    };

    if (galleryAdminToggle && galleryAdminPanel && isAdmin) {
        galleryAdminToggle.addEventListener('click', () => {
            const isPanelOpen = galleryAdminPanel.classList.contains('hidden');
            setAdminEditorState(isPanelOpen);
        });
    }

    if (closeGalleryEditor && isAdmin) {
        closeGalleryEditor.addEventListener('click', () => {
            setAdminEditorState(false);
        });
    }

    if (addGalleryItem && isAdmin) {
        addGalleryItem.addEventListener('click', addNewGalleryItem);
    }

    if (saveAdminThemeButton && isAdmin) {
        saveAdminThemeButton.addEventListener('click', () => {
            const theme = collectThemeFromInputs();
            saveThemeState(theme);
            applyTheme(theme);
        });
    }

    if (resetAdminThemeButton && isAdmin) {
        resetAdminThemeButton.addEventListener('click', () => {
            localStorage.removeItem('kabulArtTheme');
            const theme = { ...defaultTheme };
            applyTheme(theme);
            updateAdminInputs(theme, getSavedContent());
        });
    }

    if (saveAdminContentButton && isAdmin) {
        saveAdminContentButton.addEventListener('click', () => {
            const content = collectContentFromInputs();
            saveContentState(content);
            applyContent(content);
        });
    }

    if (isAdmin && galleryEditList) renderGalleryEditor();

    bindGalleryCardEvents();
    hydratePublicSite();

    // Lightbox Functionality
    const openLightbox = (cardOrSource, titleOverride) => {
        if (!lightbox || !lightboxImage) return;

        let src = '';
        let alt = 'Expanded view of original abstract painting by Kabul Art';
        let cardTitle = 'Artwork';
        let cardMedium = 'Original artwork';
        let cardSize = 'Custom size';
        let cardPrice = 'Contact for price';
        let cardDescription = 'A one-of-a-kind painting crafted with intention and care.';

        if (cardOrSource && typeof cardOrSource === 'object' && 'querySelector' in cardOrSource) {
            const card = cardOrSource;
            const image = card.querySelector('.project-image');
            src = card.dataset.image || image?.dataset.lightboxSrc || image?.getAttribute('src');
            alt = image?.alt || 'Expanded view of original abstract painting by Kabul Art';
            cardTitle = card.dataset.title || 'Artwork';
            cardMedium = card.dataset.medium || 'Original artwork';
            cardSize = card.dataset.size || 'Custom size';
            cardPrice = card.dataset.price || 'Contact for price';
            cardDescription = card.dataset.description || 'A one-of-a-kind painting crafted with intention and care.';
        } else if (typeof cardOrSource === 'string') {
            src = cardOrSource;
            alt = titleOverride || 'Expanded view of original abstract painting by Kabul Art';
            cardTitle = titleOverride || 'Artwork';
        }

        lightboxImage.src = src;
        lightboxImage.alt = alt;
        lightboxImage.hidden = false;
        if (lightboxTitle) lightboxTitle.textContent = cardTitle;
        if (lightboxMedium) lightboxMedium.textContent = cardMedium;
        if (lightboxSize) lightboxSize.textContent = cardSize;
        if (lightboxPrice) lightboxPrice.textContent = cardPrice;
        if (lightboxDescription) lightboxDescription.textContent = cardDescription;
        
        const lightboxAddToCart = document.getElementById('lightbox-add-to-cart');
        if (lightboxAddToCart) {
            lightboxAddToCart.dataset.id = cardTitle.toLowerCase().replace(/\s+/g, '-') || 'artwork';
            lightboxAddToCart.dataset.title = cardTitle;
            lightboxAddToCart.dataset.price = cardPrice?.replace('$', '').replace(',', '') || '0';
            lightboxAddToCart.dataset.image = src;
            lightboxAddToCart.dataset.size = cardSize;
        }
        
        lightbox.classList.add('active');
        lightbox.setAttribute('aria-hidden', 'false');
        lockScroll('lightbox');
    };

    const closeLightbox = () => {
        if (!lightbox || !lightboxImage) return;
        lightbox.classList.remove('active');
        lightbox.setAttribute('aria-hidden', 'true');
        lightboxImage.removeAttribute('src');
        lightboxImage.hidden = true;
        unlockScroll('lightbox');
    };

    document.addEventListener('click', (event) => {
        const detailButton = event.target.closest('.view-details');
        if (detailButton) {
            event.preventDefault();
            openLightbox(detailButton.dataset.image, detailButton.dataset.title);
        }
    });

    bindGalleryCardEvents();

    if (lightboxClose) {
        lightboxClose.addEventListener('click', closeLightbox);
    }

    if (lightbox) {
        lightbox.addEventListener('click', (event) => {
            if (event.target === lightbox) {
                closeLightbox();
            }
        });
    }

    document.addEventListener('keydown', (event) => {
        if (event.key === 'Escape' && lightbox?.classList.contains('active')) {
            closeLightbox();
        }
    });

    const createZoomSurface = (stage, image, zoomLabel, options = {}) => {
        if (!stage || !image) return null;

        const config = {
            minScale: 1,
            maxScale: options.maxScale || 4,
            wheelStep: options.wheelStep || 0.24,
            pinchPadding: options.pinchPadding || 0.2,
        };

        const state = {
            scale: 1,
            x: 0,
            y: 0,
            pointers: new Map(),
            pinchStartDistance: 0,
            pinchStartScale: 1,
            pinchAnchor: { x: 0, y: 0 },
            dragStart: null,
            lastTapMoved: false,
        };

        const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

        const updateZoomLabel = () => {
            if (zoomLabel) {
                zoomLabel.textContent = `${state.scale.toFixed(1)}×`;
            }
        };

        const getLimits = () => {
            const stageRect = stage.getBoundingClientRect();
            const baseWidth = image.offsetWidth || image.clientWidth || stageRect.width;
            const baseHeight = image.offsetHeight || image.clientHeight || stageRect.height;
            const overflowX = Math.max(0, ((baseWidth * state.scale) - stageRect.width) / 2);
            const overflowY = Math.max(0, ((baseHeight * state.scale) - stageRect.height) / 2);

            return {
                x: overflowX,
                y: overflowY,
            };
        };

        const clampPan = () => {
            const limits = getLimits();
            state.x = clamp(state.x, -limits.x, limits.x);
            state.y = clamp(state.y, -limits.y, limits.y);
        };

        const render = () => {
            if (state.scale <= 1) {
                state.x = 0;
                state.y = 0;
            } else {
                clampPan();
            }

            image.style.transform = `translate3d(${state.x}px, ${state.y}px, 0) scale(${state.scale})`;
            image.style.cursor = state.scale > 1 ? 'grab' : 'zoom-in';
            updateZoomLabel();
        };

        const setAspectRatio = () => {
            if (image.naturalWidth && image.naturalHeight) {
                stage.style.setProperty('--artwork-aspect-ratio', `${image.naturalWidth} / ${image.naturalHeight}`);
            }
        };

        const setLoadingState = (isLoading) => {
            stage.classList.toggle('is-loading', isLoading);
        };

        const handleImageReady = () => {
            setAspectRatio();
            setLoadingState(false);
            render();
        };

        const syncImageState = () => {
            setLoadingState(true);

            if (image.complete && image.naturalWidth > 0) {
                handleImageReady();
                return;
            }

            image.addEventListener('load', handleImageReady, { once: true });
            image.addEventListener('error', () => setLoadingState(false), { once: true });
        };

        const zoomTo = (nextScale, origin) => {
            const clampedScale = clamp(nextScale, config.minScale, config.maxScale);
            const previousScale = state.scale;

            if (clampedScale === previousScale) return;

            if (origin && previousScale > 0) {
                const ratio = clampedScale / previousScale;
                state.x = origin.x - ((origin.x - state.x) * ratio);
                state.y = origin.y - ((origin.y - state.y) * ratio);
            }

            state.scale = clampedScale;
            render();
        };

        const zoomBy = (delta, origin) => {
            zoomTo(state.scale + delta, origin);
        };

        const reset = () => {
            state.scale = 1;
            state.x = 0;
            state.y = 0;
            render();
        };

        const getPointerDistance = () => {
            const points = Array.from(state.pointers.values());
            if (points.length < 2) return 0;

            const [first, second] = points;
            return Math.hypot(second.x - first.x, second.y - first.y);
        };

        const getPointerMidpoint = () => {
            const points = Array.from(state.pointers.values());
            if (points.length < 2) return { x: 0, y: 0 };

            const [first, second] = points;
            const rect = stage.getBoundingClientRect();

            return {
                x: ((first.x + second.x) / 2) - rect.left - (rect.width / 2),
                y: ((first.y + second.y) / 2) - rect.top - (rect.height / 2),
            };
        };

        stage.addEventListener('wheel', (event) => {
            event.preventDefault();
            const rect = stage.getBoundingClientRect();
            const origin = {
                x: event.clientX - rect.left - (rect.width / 2),
                y: event.clientY - rect.top - (rect.height / 2),
            };
            const direction = event.deltaY < 0 ? config.wheelStep : -config.wheelStep;
            zoomBy(direction, origin);
        }, { passive: false });

        stage.addEventListener('pointerdown', (event) => {
            state.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
            state.lastTapMoved = false;

            if (state.pointers.size === 1 && state.scale > 1) {
                stage.setPointerCapture(event.pointerId);
                state.dragStart = {
                    x: event.clientX - state.x,
                    y: event.clientY - state.y,
                };
            }

            if (state.pointers.size === 2) {
                state.pinchStartDistance = getPointerDistance();
                state.pinchStartScale = state.scale;
                state.pinchAnchor = getPointerMidpoint();
            }
        });

        stage.addEventListener('pointermove', (event) => {
            if (!state.pointers.has(event.pointerId)) return;

            const previous = state.pointers.get(event.pointerId);
            state.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });

            if (previous && (Math.abs(event.clientX - previous.x) > 3 || Math.abs(event.clientY - previous.y) > 3)) {
                state.lastTapMoved = true;
            }

            if (state.pointers.size === 2) {
                const nextDistance = getPointerDistance();
                if (state.pinchStartDistance > 0) {
                    const scaleFactor = nextDistance / state.pinchStartDistance;
                    zoomTo(state.pinchStartScale * scaleFactor, state.pinchAnchor);
                }
                return;
            }

            if (state.dragStart && state.scale > 1) {
                state.x = event.clientX - state.dragStart.x;
                state.y = event.clientY - state.dragStart.y;
                render();
            }
        });

        const clearPointer = (event) => {
            state.pointers.delete(event.pointerId);
            if (state.pointers.size < 2) {
                state.pinchStartDistance = 0;
            }
            if (state.pointers.size === 0) {
                state.dragStart = null;
            }
        };

        stage.addEventListener('pointerup', clearPointer);
        stage.addEventListener('pointercancel', clearPointer);
        stage.addEventListener('pointerleave', clearPointer);

        updateZoomLabel();
        syncImageState();

        return {
            zoomBy,
            zoomTo,
            reset,
            syncImageState,
            get scale() {
                return state.scale;
            },
            get moved() {
                return state.lastTapMoved;
            },
        };
    };

    const initArtworkGalleries = () => {
        const galleries = document.querySelectorAll('[data-artwork-gallery]');

        galleries.forEach((gallery) => {
            const mainStage = gallery.querySelector('[data-gallery-stage="main"]');
            const mainImage = gallery.querySelector('[data-gallery-main]');
            const modal = gallery.querySelector('.artwork-viewer-modal');
            const modalStage = gallery.querySelector('[data-gallery-stage="modal"]');
            const modalImage = gallery.querySelector('[data-gallery-modal-image]');
            const modalCloseButton = gallery.querySelector('.artwork-viewer-close');
            const zoomLabel = gallery.querySelector('[data-gallery-zoom-label]');
            const thumbs = Array.from(gallery.querySelectorAll('.thumb-btn'));

            if (!mainStage || !mainImage || !modal || !modalStage || !modalImage) return;

            const mainSurface = createZoomSurface(mainStage, mainImage, null, { maxScale: 3.5, wheelStep: 0.18 });
            const modalSurface = createZoomSurface(modalStage, modalImage, zoomLabel, { maxScale: 5, wheelStep: 0.22 });
            let modalOpener = null;

            const setActiveThumb = (activeButton) => {
                thumbs.forEach((button) => {
                    const isActive = button === activeButton;
                    button.classList.toggle('active', isActive);
                    button.setAttribute('aria-selected', String(isActive));
                });
            };

            const updateGalleryImage = (src, alt, activeButton) => {
                if (!src) return;

                gallery.classList.add('is-switching');

                const previewSrc = activeButton?.dataset.preview || src;
                const previewSrcset = activeButton?.dataset.previewSrcset;
                if (previewSrcset) {
                    mainImage.srcset = previewSrcset;
                    mainImage.sizes = '(max-width: 700px) 90vw, (max-width: 1200px) 50vw, 600px';
                } else {
                    mainImage.removeAttribute('srcset');
                }
                mainImage.src = previewSrc;
                mainImage.alt = alt;
                modalImage.removeAttribute('srcset');
                modalImage.dataset.fullSrc = src;
                modalImage.src = previewSrc;
                modalImage.alt = alt;

                mainSurface?.reset();
                modalSurface?.reset();
                mainSurface?.syncImageState();
                modalSurface?.syncImageState();

                setActiveThumb(activeButton);

                window.setTimeout(() => {
                    gallery.classList.remove('is-switching');
                }, 220);
            };

            const openModal = () => {
                const activeElement = document.activeElement;
                modalOpener = activeElement instanceof HTMLElement && activeElement !== document.body ? activeElement : mainStage;
                modalImage.src = modalImage.dataset.fullSrc || mainImage.src;
                modal.classList.add('active');
                modal.setAttribute('aria-hidden', 'false');
                modalCloseButton?.focus();
                lockScroll('artwork-modal');
                modalSurface?.reset();
                modalSurface?.syncImageState();
            };

            const closeModal = () => {
                if (modalOpener?.isConnected) modalOpener.focus();
                modalOpener = null;
                modal.classList.remove('active');
                modal.setAttribute('aria-hidden', 'true');
                unlockScroll('artwork-modal');
                modalSurface?.reset();
            };

            thumbs.forEach((button) => {
                button.addEventListener('click', () => {
                    const imageSrc = button.dataset.image;
                    const imageAlt = button.dataset.alt || mainImage.alt;
                    updateGalleryImage(imageSrc, imageAlt, button);
                });
            });

            mainStage.addEventListener('click', () => {
                if (!mainSurface?.moved) {
                    openModal();
                }
            });

            mainStage.addEventListener('keydown', (event) => {
                if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault();
                    openModal();
                }
            });

            gallery.querySelectorAll('[data-gallery-control]').forEach((button) => {
                button.addEventListener('click', (event) => {
                    event.preventDefault();
                    const surface = button.dataset.gallerySurface === 'main' ? mainSurface : modalSurface;
                    const action = button.dataset.galleryControl;

                    if (action === 'fullscreen') {
                        openModal();
                        return;
                    }

                    if (!surface) return;

                    if (action === 'zoom-in') {
                        surface.zoomBy(0.3);
                    } else if (action === 'zoom-out') {
                        surface.zoomBy(-0.3);
                    } else if (action === 'reset') {
                        surface.reset();
                    }
                });
            });

            modalCloseButton?.addEventListener('click', closeModal);

            modal.addEventListener('click', (event) => {
                if (event.target === modal) {
                    closeModal();
                }
            });

            document.addEventListener('keydown', (event) => {
                if (event.key === 'Escape' && modal.classList.contains('active')) {
                    closeModal();
                }
            });

            if (thumbs.length > 0) {
                const activeThumb = thumbs.find((button) => button.classList.contains('active')) || thumbs[0];
                updateGalleryImage(activeThumb.dataset.image || mainImage.src, activeThumb.dataset.alt || mainImage.alt, activeThumb);
            } else {
                mainSurface?.syncImageState();
                modalSurface?.syncImageState();
            }
        });
    };

    const initArtworkWishlist = () => {
        const wishlistButton = document.querySelector('[data-wishlist-button], #save-wishlist, .wishlist-button');
        if (!wishlistButton) return;

        const addToCartButton = document.querySelector('[data-add-to-cart]');
        const artworkId = wishlistButton.dataset.artworkId || addToCartButton?.dataset.id;
        if (!artworkId) return;

        const updateWishlistButton = (isWishlisted) => {
            wishlistButton.classList.toggle('wishlisted', isWishlisted);
            wishlistButton.innerHTML = isWishlisted ? '&#9829; Saved to Wishlist' : '&#9825; Save to Wishlist';
            wishlistButton.setAttribute('aria-pressed', String(isWishlisted));
        };

        wishlistButton.addEventListener('click', () => {
            const wishlist = JSON.parse(localStorage.getItem('wishlist')) || [];
            const wishlistIndex = wishlist.indexOf(artworkId);

            if (wishlistIndex >= 0) {
                wishlist.splice(wishlistIndex, 1);
            } else {
                wishlist.push(artworkId);
            }

            localStorage.setItem('wishlist', JSON.stringify(wishlist));
            updateWishlistButton(wishlist.includes(artworkId));
        });

        const wishlist = JSON.parse(localStorage.getItem('wishlist')) || [];
        updateWishlistButton(wishlist.includes(artworkId));
    };

    const initStickyPurchaseBar = () => {
        if (window.innerWidth > 768) return;

        const purchaseSection = document.querySelector('.painting-actions, .artwork-actions');
        const footer = document.querySelector('.site-footer');
        if (!purchaseSection) return;

        const title = document.querySelector('.painting-detail-info h1, .artwork-header h1')?.textContent?.trim() || 'Artwork';
        const priceText = document.querySelector('.price-tag, .price-amount, .painting-meta strong')?.textContent?.trim() || 'Contact for price';
        const stickySource = purchaseSection.querySelector('.secondary-button[href], .primary-button[href], [data-add-to-cart], .button');
        if (!stickySource) return;

        document.body.classList.add('page-has-sticky-purchase');

        const stickyBar = document.createElement('div');
        stickyBar.className = 'sticky-purchase-bar';
        stickyBar.setAttribute('aria-hidden', 'true');

        const summary = document.createElement('div');
        summary.className = 'sticky-purchase-summary';
        summary.innerHTML = `<span>${title}</span><strong>${priceText}</strong>`;

        let action;
        if (stickySource.tagName === 'A') {
            action = document.createElement('a');
            action.href = stickySource.getAttribute('href') || '#contact';
        } else {
            action = document.createElement('button');
            action.type = 'button';
            Array.from(stickySource.attributes).forEach((attribute) => {
                if (attribute.name.startsWith('data-')) {
                    action.setAttribute(attribute.name, attribute.value);
                }
            });
        }

        action.className = stickySource.className;
        action.textContent = stickySource.textContent?.trim() || 'Buy Now';

        stickyBar.append(summary, action);
        document.body.appendChild(stickyBar);

        const setStickyVisibility = (isVisible) => {
            stickyBar.classList.toggle('is-visible', isVisible);
            stickyBar.setAttribute('aria-hidden', String(!isVisible));
            document.body.style.setProperty('--sticky-purchase-height', `${stickyBar.offsetHeight || 88}px`);
            document.body.classList.toggle('has-sticky-purchase-bar', isVisible);
        };

        const purchaseObserver = new IntersectionObserver((entries) => {
            const entry = entries[0];
            if (!entry) return;
            setStickyVisibility(!entry.isIntersecting);
        }, {
            threshold: 0.2,
            rootMargin: '0px 0px -10% 0px',
        });

        purchaseObserver.observe(purchaseSection);

        if (footer) {
            const footerObserver = new IntersectionObserver((entries) => {
                const footerEntry = entries[0];
                if (!footerEntry) return;
                if (footerEntry.isIntersecting) {
                    setStickyVisibility(false);
                }
            }, {
                threshold: 0.12,
            });

            footerObserver.observe(footer);
        }

        window.addEventListener('resize', () => {
            if (window.innerWidth > 768) {
                stickyBar.remove();
                document.body.classList.remove('page-has-sticky-purchase', 'has-sticky-purchase-bar');
            } else {
                document.body.style.setProperty('--sticky-purchase-height', `${stickyBar.offsetHeight || 88}px`);
            }
        }, { passive: true });
    };

    initArtworkGalleries();
    initArtworkWishlist();
    initStickyPurchaseBar();

    const backToTopButton = document.querySelector('.back-to-top');

    if (backToTopButton) {
        const syncBackToTopVisibility = rafThrottle(() => {
            backToTopButton.classList.toggle('visible', window.scrollY > 500);
        });

        window.addEventListener('scroll', syncBackToTopVisibility, { passive: true });
        syncBackToTopVisibility();

        backToTopButton.addEventListener('click', () => {
            window.scrollTo({ top: 0, behavior: 'smooth' });
        });
    }

    // ===== SHARED CART =====
    const CART_STORAGE_KEY = 'kabulart_cart';
    const readCart = () => {
        try {
            const stored = localStorage.getItem(CART_STORAGE_KEY);
            const legacy = stored ? JSON.parse(stored) : JSON.parse(localStorage.getItem('cart-items') || 'null');
            if (!Array.isArray(legacy)) return [];
            return window.normalizeKabulArtCart(legacy);
        } catch {
            return [];
        }
    };
    let cart = readCart();
    const cartSidebar = document.getElementById('cart-sidebar');
    const cartOverlay = document.getElementById('cart-overlay');
    const cartTrigger = document.getElementById('cart-trigger');
    const cartClose = document.querySelector('.cart-close');
    const cartItemsContainer = document.getElementById('cart-items');
    const cartCountNodes = document.querySelectorAll('#cart-count');
    const cartCheckout = document.getElementById('cart-checkout');
    let cartOpener = null;
    const formatCAD = (value) => `$${(Number(value) || 0).toLocaleString('en-CA')} CAD`;
    const escapeHTML = (value) => String(value).replace(/[&<>"']/g, (char) => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    })[char]);
    const saveCart = () => {
        localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(cart));
        localStorage.removeItem('cart-items');
    };
    function updateCart() {
        const count = cart.reduce((sum, item) => sum + item.quantity, 0);
        const subtotal = cart.reduce((sum, item) => sum + item.price * item.quantity, 0);
        cartCountNodes.forEach((node) => { node.textContent = String(count); });
        document.querySelectorAll('#cart-total, #cart-subtotal, #cart-total-amount').forEach((node) => {
            node.textContent = formatCAD(subtotal);
        });
        if (cartItemsContainer) {
            cartItemsContainer.innerHTML = cart.length ? cart.map((item, index) => `
                <article class="cart-item">
                    <img class="cart-item-image" src="${escapeHTML(item.image)}" width="80" height="80" alt="${escapeHTML(item.title)}" loading="lazy">
                    <div class="cart-item-content">
                        <strong class="cart-item-title">${escapeHTML(item.title)}</strong>
                        ${item.size ? `<span class="cart-item-meta">${escapeHTML(item.size)}</span>` : ''}
                        <span class="cart-item-price">${formatCAD(item.price)}</span>
                        <button class="cart-remove-button" type="button" data-cart-remove="${index}" aria-label="Remove ${escapeHTML(item.title)} from cart">Remove</button>
                    </div>
                </article>`).join('') : '<div class="cart-empty"><p>Your cart is empty</p><p class="cart-empty-hint">Explore the collection to find an original.</p></div>';
        }
        if (cartCheckout) {
            cartCheckout.setAttribute('aria-disabled', String(count === 0));
            cartCheckout.classList.toggle('is-disabled', count === 0);
        }
    }
    const addToCart = (title, price, image, size = '') => {
        const id = createSlugFromTitle(title);
        if (window.KABUL_PHOTO_PENDING_ARTWORK_IDS.includes(id)) return;
        if (!cart.some((item) => item.id === id)) {
            cart.push({ id, title, price: Number(String(price).replace(/[^0-9.]/g, '')) || 0, image, size, quantity: 1 });
            saveCart();
        }
        updateCart();
        openCart();
    };
    const removeFromCart = (index) => {
        cart.splice(Number(index), 1);
        saveCart();
        updateCart();
    };
    window.addToCart = addToCart;
    window.updateCart = updateCart;
    window.removeFromCart = removeFromCart;
    const openCart = () => {
        if (!cartSidebar?.classList.contains('open')) {
            const activeElement = document.activeElement;
            cartOpener = activeElement instanceof HTMLElement && activeElement !== document.body && !cartSidebar?.contains(activeElement)
                ? activeElement
                : cartTrigger;
        }
        cartSidebar?.classList.add('open');
        cartOverlay?.classList.add('active');
        cartSidebar?.setAttribute('aria-hidden', 'false');
        cartOverlay?.setAttribute('aria-hidden', 'false');
        lockScroll('cart');
        cartClose?.focus({ preventScroll: true });
        window.setTimeout(() => {
            if (cartSidebar?.classList.contains('open')) cartClose?.focus({ preventScroll: true });
        }, 50);
    };
    const closeCart = () => {
        if (!cartSidebar?.classList.contains('open')) return;
        const returnTarget = cartOpener?.isConnected ? cartOpener : cartTrigger;
        cartOpener = null;
        cartSidebar?.classList.remove('open');
        cartOverlay?.classList.remove('active');
        returnTarget?.focus({ preventScroll: true });
        cartOverlay?.setAttribute('aria-hidden', 'true');
        unlockScroll('cart');
        window.setTimeout(() => {
            if (cartSidebar?.classList.contains('open')) return;
            returnTarget?.focus({ preventScroll: true });
            cartSidebar?.setAttribute('aria-hidden', 'true');
        }, 50);
    };
    cartTrigger?.addEventListener('click', (event) => { event.preventDefault(); openCart(); });
    cartClose?.addEventListener('click', closeCart);
    cartOverlay?.addEventListener('click', closeCart);
    cartCheckout?.addEventListener('click', (event) => {
        if (!cart.length) event.preventDefault();
    });
    document.addEventListener('click', (event) => {
        const removeButton = event.target.closest('[data-cart-remove]');
        if (removeButton) removeFromCart(removeButton.dataset.cartRemove);
        const addButton = event.target.closest('.add-to-cart');
        if (addButton) addToCart(addButton.dataset.title || 'Artwork', addButton.dataset.price || 0, addButton.dataset.image || 'images/optimized/abstract-2-canvas-640.jpg', addButton.dataset.size || '');
    });
    document.querySelectorAll('[data-add-to-cart]').forEach((button) => {
        button.addEventListener('click', (event) => {
            event.preventDefault();
            addToCart(button.dataset.title || 'Artwork', button.dataset.price || 0, button.dataset.image || 'images/optimized/abstract-2-canvas-640.jpg', button.dataset.size || '');
        });
    });
    window.addEventListener('storage', (event) => {
        if (event.key === CART_STORAGE_KEY) { cart = readCart(); updateCart(); }
    });
    window.addEventListener('pageshow', () => { cart = readCart(); updateCart(); });
    updateCart();
    saveCart();
    document.addEventListener('focusin', (event) => {
        if (cartSidebar?.classList.contains('open') && event.target instanceof Node && !cartSidebar.contains(event.target)) {
            cartClose?.focus({ preventScroll: true });
        }
    });
    document.addEventListener('keydown', (event) => {
        if (!cartSidebar?.classList.contains('open')) return;
        if (event.key === 'Escape') {
            closeCart();
            return;
        }
        if (event.key !== 'Tab') return;

        const focusableElements = Array.from(cartSidebar.querySelectorAll('a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'))
            .filter((element) => element.getClientRects().length > 0);
        const firstElement = focusableElements[0];
        const lastElement = focusableElements[focusableElements.length - 1];
        if (!firstElement || !lastElement) {
            event.preventDefault();
            cartClose?.focus();
        } else if (event.shiftKey && (document.activeElement === firstElement || !cartSidebar.contains(document.activeElement))) {
            event.preventDefault();
            lastElement.focus();
        } else if (!event.shiftKey && (document.activeElement === lastElement || !cartSidebar.contains(document.activeElement))) {
            event.preventDefault();
            firstElement.focus();
        }
    });

    // ===== CONTACT FORM AUTO-FILL (from checkout) =====
    const contactForm = document.getElementById('contact-form');
    const formStatus = document.getElementById('form-status');
    let pendingOrder = null;
    try {
        pendingOrder = JSON.parse(localStorage.getItem('pending-order') || 'null');
    } catch {
        localStorage.removeItem('pending-order');
    }

    if (pendingOrder) {
        const filteredOrder = window.filterKabulArtPendingOrder(pendingOrder);
        pendingOrder = filteredOrder.order;
        if (filteredOrder.removed) {
            if (pendingOrder) localStorage.setItem('pending-order', JSON.stringify(pendingOrder));
            else localStorage.removeItem('pending-order');
            if (formStatus) formStatus.textContent = 'Unverified artwork was removed from your saved order request. Review the remaining items before sending.';
        }
    }

    if (pendingOrder && contactForm) {
        const orderData = pendingOrder;
        const nameField = document.getElementById('name');
        const emailField = document.getElementById('email');
        const messageField = document.getElementById('message');
        const subjectField = document.getElementById('subject');

        if (nameField) nameField.value = orderData.name;
        if (emailField) emailField.value = orderData.email;
        if (messageField) messageField.value = orderData.message;
        if (subjectField) subjectField.value = 'purchase';

        // Auto-scroll to contact form
        setTimeout(() => {
            contactForm.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }, 500);

        // Clear pending order after use
        localStorage.removeItem('pending-order');
    }

    // Contact form submission
    if (contactForm) {
        contactForm.addEventListener('submit', function(e) {
            e.preventDefault();

            let isValid = true;
            const inputs = contactForm.querySelectorAll('input, textarea, select');

            inputs.forEach((input) => {
                const errorMessage = input.parentElement?.querySelector('.error-message');

                if (!input.value.trim()) {
                    isValid = false;
                    if (errorMessage) {
                        errorMessage.textContent = 'This field is required';
                    }
                } else if (errorMessage) {
                    errorMessage.textContent = '';
                }
            });

            if (isValid && formStatus) {
                const formData = new FormData(contactForm);
                const subject = encodeURIComponent(formData.get('subject') || 'Kabul Art inquiry');
                const message = Array.from(formData.entries()).map(([label, value]) => `${label}: ${value}`).join('\n');
                formStatus.textContent = 'Your email app will open with this message. Review it and send to complete your inquiry.';
                formStatus.style.color = '#D8B67A';
                window.location.href = `mailto:info@kabulart.ca?subject=${subject}&body=${encodeURIComponent(message)}`;
            }
        });
    }
});

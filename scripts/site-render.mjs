// scripts/site-render.mjs
//
// Build-time HTML rendering used by vite.config.js:
//   - the home page gallery rows (from GALLERY_ROWS in works-data.js)
//   - the home page structured data (WebSite, Person, artwork ItemList)
//   - one pre-rendered, crawlable page per artwork (/work/<id>) with its own
//     title, description, canonical URL, Open Graph image and VisualArtwork JSON-LD
//   - sitemap.xml (with image entries)

import {
    WORKS,
    GALLERY_ROWS,
    SITE_URL,
    ARTIST,
    getWork,
    imageSet,
    altText,
    cardInfo,
    sublineText,
    fullTitle,
    metaDescription,
    workUrl,
    artworkJsonLd,
    artistJsonLd,
    HERO_FEATURED,
    HERO_MODE,
    HERO_PARALLAX,
} from '../works-data.js';

export const SITE_DESCRIPTION =
    `Portfolio of ${ARTIST.name}, an Istanbul-based contemporary painter whose Rhythm series captures ` +
    'ballet, dance and music in pencil, charcoal and acrylic on canvas.';

const esc = (s) =>
    String(s)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');

const jsonForScript = (data) => JSON.stringify(data, null, 2).replace(/</g, '\\u003c');

// ---------------------------------------------------------------------------
// Home page gallery
// ---------------------------------------------------------------------------

export function renderGallery(indent = '            ') {
    const out = [];
    GALLERY_ROWS.forEach((ids, rowIndex) => {
        const works = ids.map((id) => {
            const w = getWork(id);
            if (!w) throw new Error(`GALLERY_ROWS references unknown work "${id}"`);
            return w;
        });
        const sizes = new Set(works.map((w) => w.size));
        if (sizes.size !== 1) {
            throw new Error(`Gallery row ${rowIndex + 1} mixes large and small works: ${ids.join(', ')}`);
        }
        const large = works[0].size === 'large';
        const cap = large ? 2 : 3;
        if (works.length > cap) {
            throw new Error(`Gallery row ${rowIndex + 1} has ${works.length} ${large ? 'large' : 'small'} works (max ${cap})`);
        }
        const totalAr = works.reduce((s, w) => s + w.aspectRatio, 0);
        out.push(`${indent}<!-- Row ${rowIndex + 1}: ${large ? 'Large' : 'Smaller'} Paintings (${works.length} ${works.length === 1 ? 'Image' : 'Images'}) -->`);
        out.push(`${indent}<div class="gallery-row row-${cap}">`);
        for (const w of works) {
            const img = imageSet(w);
            const share = Math.min(100, Math.ceil((w.aspectRatio / totalAr) * 100));
            out.push(
                `${indent}    <a href="/work/${w.id}" class="gallery-card" style="--ar: ${w.aspectRatio};" aria-label="View ${esc(w.title)}">`,
                `${indent}        <img src="${img.src}"`,
                `${indent}            srcset="${img.srcset}"`,
                `${indent}            sizes="${share >= 100 ? '100vw' : `(max-width: 900px) 100vw, ${share}vw`}"`,
                `${indent}            width="${img.width}" height="${img.height}" alt="${esc(altText(w))}" loading="lazy" decoding="async">`,
                `${indent}        <div class="card-caption">`,
                `${indent}            <h3 class="project-title">${esc(w.title)}</h3>`,
                `${indent}            <p class="project-info">${esc(cardInfo(w))}</p>`,
                `${indent}        </div>`,
                `${indent}    </a>`,
            );
        }
        out.push(`${indent}</div>`, '');
    });
    return out.join('\n').trimEnd();
}

export function renderHomeJsonLd() {
    const galleryWorks = GALLERY_ROWS.flat().map(getWork);
    const data = {
        '@context': 'https://schema.org',
        '@graph': [
            {
                '@type': 'WebSite',
                '@id': `${SITE_URL}/#website`,
                url: `${SITE_URL}/`,
                name: ARTIST.name,
                description: SITE_DESCRIPTION,
                inLanguage: 'en',
                publisher: { '@id': `${SITE_URL}/#artist` },
            },
            artistJsonLd(),
            {
                '@type': 'CollectionPage',
                '@id': `${SITE_URL}/#artworks`,
                url: `${SITE_URL}/`,
                name: `Artworks by ${ARTIST.name}`,
                isPartOf: { '@id': `${SITE_URL}/#website` },
                about: { '@id': `${SITE_URL}/#artist` },
                mainEntity: {
                    '@type': 'ItemList',
                    numberOfItems: galleryWorks.length,
                    itemListElement: galleryWorks.map((w, i) => ({
                        '@type': 'ListItem',
                        position: i + 1,
                        url: workUrl(w),
                        name: fullTitle(w),
                        image: `${SITE_URL}${imageSet(w).og}`,
                    })),
                },
            },
        ],
    };
    return `<script type="application/ld+json">\n${jsonForScript(data)}\n    </script>`;
}

// ---------------------------------------------------------------------------
// Per-artwork page
// ---------------------------------------------------------------------------

function findTag(html, id) {
    const re = new RegExp(`<([a-zA-Z][\\w-]*)\\b[^>]*\\bid="${id}"[^>]*>`);
    const m = re.exec(html);
    if (!m) throw new Error(`work.html: element #${id} not found`);
    return m;
}

function setAttr(tag, name, value) {
    const re = new RegExp(`\\s${name}="[^"]*"`);
    const attr = ` ${name}="${esc(value)}"`;
    return re.test(tag) ? tag.replace(re, attr) : tag.replace(/\s*\/?>$/, (end) => attr + end);
}

function editAttrs(html, id, attrs) {
    const m = findTag(html, id);
    let tag = m[0];
    for (const [name, value] of Object.entries(attrs)) tag = setAttr(tag, name, value);
    return html.slice(0, m.index) + tag + html.slice(m.index + m[0].length);
}

function setInner(html, id, inner) {
    const m = findTag(html, id);
    const tagName = m[1];
    const start = m.index + m[0].length;
    const end = html.indexOf(`</${tagName}>`, start);
    if (end === -1) throw new Error(`work.html: closing tag for #${id} not found`);
    return html.slice(0, start) + inner + html.slice(end);
}

export function workPageTitle(work) {
    return `${work.title} (${work.year}) | ${ARTIST.name}`;
}

/** Fill the generic work.html template with one artwork's content and metadata. */
export function renderWorkPage(html, work) {
    const img = imageSet(work);
    const url = workUrl(work);
    const title = workPageTitle(work);
    const description = metaDescription(work);
    const ogImage = `${SITE_URL}${img.og}`;
    const ogHeight = Math.round((Math.min(1200, img.width) * img.height) / img.width);
    const portrait = work.aspectRatio < 1;
    const sizes = `(max-width: 768px) 100vw, ${portrait ? Math.round(work.aspectRatio * 75) + 'vh' : '70vw'}`;

    let out = html;
    out = setInner(out, 'pageTitle', esc(title));
    out = editAttrs(out, 'metaDescription', { content: description });
    out = editAttrs(out, 'canonicalLink', { href: url });
    out = editAttrs(out, 'ogTitle', { content: title });
    out = editAttrs(out, 'ogDescription', { content: description });
    out = editAttrs(out, 'ogUrl', { content: url });
    out = editAttrs(out, 'ogImage', { content: ogImage });
    out = editAttrs(out, 'ogImageWidth', { content: String(Math.min(1200, img.width)) });
    out = editAttrs(out, 'ogImageHeight', { content: String(ogHeight) });
    out = editAttrs(out, 'ogImageAlt', { content: altText(work) });
    out = editAttrs(out, 'twTitle', { content: title });
    out = editAttrs(out, 'twDescription', { content: description });
    out = editAttrs(out, 'twImage', { content: ogImage });
    out = setInner(
        out,
        'workJsonLd',
        '\n' +
            jsonForScript({
                '@context': 'https://schema.org',
                '@graph': [
                    {
                        '@type': 'WebPage',
                        '@id': `${url}#webpage`,
                        url,
                        name: title,
                        description,
                        isPartOf: { '@id': `${SITE_URL}/#website` },
                        primaryImageOfPage: `${SITE_URL}${img.full}`,
                        mainEntity: { '@id': `${url}#artwork` },
                        breadcrumb: {
                            '@type': 'BreadcrumbList',
                            itemListElement: [
                                { '@type': 'ListItem', position: 1, name: 'Artworks', item: `${SITE_URL}/#artworks` },
                                { '@type': 'ListItem', position: 2, name: work.title, item: url },
                            ],
                        },
                    },
                    artworkJsonLd(work),
                ],
            }) +
            '\n    ',
    );
    out = editAttrs(out, 'singleWorkCard', { style: `--ar: ${work.aspectRatio};` });
    out = editAttrs(out, 'singleWorkImg', {
        src: img.src,
        srcset: img.srcset,
        sizes,
        width: String(img.width),
        height: String(img.height),
        alt: altText(work),
        fetchpriority: 'high',
        decoding: 'async',
    });
    out = setInner(out, 'singleWorkTitle', esc(work.title));
    out = setInner(out, 'singleWorkSubline', esc(sublineText(work)));
    return out;
}

/** Work id from a request URL (/work/<id>, /work/<id>.html or /work?id=<id>). */
export function workIdFromUrl(url) {
    if (!url) return null;
    const [pathname, query = ''] = url.split('?');
    const m = /^\/work\/([^/]+?)(?:\.html)?\/?$/.exec(pathname);
    if (m) return decodeURIComponent(m[1]);
    if (/^\/work(?:\.html|\/)?$/.test(pathname)) return new URLSearchParams(query).get('id');
    return null;
}

// ---------------------------------------------------------------------------
// Sitemap
// ---------------------------------------------------------------------------

export function renderSitemap(lastmod = new Date().toISOString().slice(0, 10)) {
    const imageEntry = (w) =>
        `    <image:image>\n      <image:loc>${SITE_URL}${imageSet(w).full}</image:loc>\n    </image:image>`;
    const urls = [
        { loc: `${SITE_URL}/`, priority: '1.0', images: GALLERY_ROWS.flat().map(getWork) },
        { loc: `${SITE_URL}/about`, priority: '0.8', images: [] },
        { loc: `${SITE_URL}/contact`, priority: '0.6', images: [] },
        ...WORKS.map((w) => ({ loc: workUrl(w), priority: '0.7', images: [w] })),
    ];
    const body = urls
        .map((u) =>
            [
                '  <url>',
                `    <loc>${esc(u.loc)}</loc>`,
                `    <lastmod>${lastmod}</lastmod>`,
                `    <priority>${u.priority}</priority>`,
                ...u.images.map(imageEntry),
                '  </url>',
            ].join('\n'),
        )
        .join('\n');
    return (
        '<?xml version="1.0" encoding="UTF-8"?>\n' +
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" ' +
        'xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">\n' +
        body +
        '\n</urlset>\n'
    );
}

// ---------------------------------------------------------------------------
// Home page hero: featured-works slideshow (alternative to the hero video)
// ---------------------------------------------------------------------------

const HERO_SLIDE_MS = 6500;

/** Head tags that start downloading the first slide early (only the one matching the screen size). */
export function renderFeaturedHeroPreloads() {
    const first = (ids, media) => {
        const img = imageSet(getWork(ids[0]));
        return `<link rel="preload" as="image" media="${media}" imagesrcset="${img.srcset}" imagesizes="100vw" fetchpriority="high">`;
    };
    return [
        first(HERO_FEATURED.desktop, '(min-width: 769px)'),
        first(HERO_FEATURED.mobile, '(max-width: 768px)'),
    ].join('\n    ');
}

/** The hero <section> for HERO_MODE === 'featured'. */
export function renderFeaturedHero(indent = '        ') {
    const slides = [];
    const dots = [];
    for (const [set, ids] of Object.entries(HERO_FEATURED)) {
        ids.forEach((id, i) => {
            const w = getWork(id);
            if (!w) throw new Error(`HERO_FEATURED.${set} references unknown work "${id}"`);
            const img = imageSet(w);
            slides.push(
                `${indent}        <a class="hero-slide${i === 0 ? ' is-active' : ''}" data-set="${set}" href="/work/${w.id}"` +
                    ` aria-label="View ${esc(w.title)} (${w.year})"${i === 0 ? '' : ' aria-hidden="true" tabindex="-1"'}>`,
                `${indent}            <span class="hero-slide-media">`,
                // First painting of each set: real src (lazy, so the hidden set never downloads; the
                // <link rel=preload media=…> in <head> fetches the visible one early).
                // Later paintings: data-* only, filled in by the script one slide ahead.
                `${indent}                <img class="is-loaded" ${i === 0 ? '' : 'data-'}src="${img.src}" ${i === 0 ? '' : 'data-'}srcset="${img.srcset}" sizes="100vw"` +
                    ` width="${img.width}" height="${img.height}" alt="${esc(altText(w))}"` +
                    ` loading="lazy"${i === 0 ? ' fetchpriority="high"' : ''} decoding="async">`,
                `${indent}            </span>`,
                `${indent}            <span class="hero-slide-caption">`,
                `${indent}                <span class="project-title">${esc(w.title)}</span>`,
                `${indent}                <span class="project-info">${esc(cardInfo(w))}</span>`,
                `${indent}            </span>`,
                `${indent}        </a>`,
            );
            dots.push(
                `${indent}            <button type="button" class="hero-dot${i === 0 ? ' is-active' : ''}" data-set="${set}"` +
                    ` aria-label="Show ${esc(w.title)}"${i === 0 ? ' aria-current="true"' : ''}><span></span></button>`,
            );
        });
    }
    return [
        `${indent}<!-- Main Home Screen Hero: featured works (HERO_MODE = 'featured', see works-data.js) -->`,
        `${indent}<section class="home-hero hero-featured" aria-roledescription="carousel" aria-label="Featured artworks" style="--hero-slide-ms: ${HERO_SLIDE_MS}ms;">`,
        `${indent}    <div class="gallery-card home-hero-card in-view hero-stage">`,
        ...slides,
        `${indent}        <div class="hero-dots" aria-label="Choose artwork">`,
        ...dots,
        `${indent}        </div>`,
        `${indent}    </div>`,
        `${indent}    <script>`,
        FEATURED_HERO_SCRIPT.replace(/^/gm, `${indent}        `).replace('__SLIDE_MS__', String(HERO_SLIDE_MS)),
        `${indent}    </script>`,
        `${indent}</section>`,
    ].join('\n');
}

const FEATURED_HERO_SCRIPT = `(function () {
    var hero = document.currentScript.closest('.hero-featured');
    if (!hero) return;
    var SLIDE_MS = __SLIDE_MS__;
    var mq = window.matchMedia('(max-width: 768px)');
    var slides = [], dots = [], index = 0, timer = 0, inView = true;

    function collect() {
        var set = mq.matches ? 'mobile' : 'desktop';
        slides = [].slice.call(hero.querySelectorAll('.hero-slide[data-set="' + set + '"]'));
        dots = [].slice.call(hero.querySelectorAll('.hero-dot[data-set="' + set + '"]'));
        index = Math.max(0, slides.findIndex(function (s) { return s.classList.contains('is-active'); }));
        show(index, true);
    }

    function show(i, instant) {
        if (!slides.length) return;
        index = (i + slides.length) % slides.length;
        slides.forEach(function (s, n) {
            var on = n === index;
            s.classList.toggle('is-active', on);
            s.setAttribute('aria-hidden', on ? 'false' : 'true');
            s.tabIndex = on ? 0 : -1;
        });
        dots.forEach(function (d, n) {
            var on = n === index;
            // Restart the progress line animation on the active dot.
            d.classList.remove('is-active');
            if (on) { void d.offsetWidth; d.classList.add('is-active'); }
            if (on) d.setAttribute('aria-current', 'true'); else d.removeAttribute('aria-current');
        });
        // Load the current and next painting only, so the crossfade never shows a half-loaded image.
        hydrate(slides[index]);
        hydrate(slides[(index + 1) % slides.length]);
        schedule();
    }

    function hydrate(slide) {
        var img = slide && slide.querySelector('img');
        if (!img) return;
        if (img.dataset.srcset) { img.srcset = img.dataset.srcset; img.removeAttribute('data-srcset'); }
        if (img.dataset.src) { img.src = img.dataset.src; img.removeAttribute('data-src'); }
        img.loading = 'eager';
    }

    function schedule() {
        clearTimeout(timer);
        var stop = !inView || document.hidden;
        hero.classList.toggle('is-paused', stop);
        if (!stop) timer = setTimeout(function () { show(index + 1); }, SLIDE_MS);
    }

    hero.addEventListener('click', function (e) {
        var dot = e.target.closest('.hero-dot');
        if (!dot) return;
        e.preventDefault();
        show(dots.indexOf(dot));
    });

    // Pause whenever the hero can't be seen (scrolled away, background tab).
    document.addEventListener('visibilitychange', schedule);
    if ('IntersectionObserver' in window) {
        new IntersectionObserver(function (entries) { inView = entries[0].isIntersecting; schedule(); }).observe(hero);
    }

    // Swipe left / right on touch screens.
    var startX = 0, startY = 0, swiped = false;
    hero.addEventListener('touchstart', function (e) {
        startX = e.touches[0].clientX; startY = e.touches[0].clientY; swiped = false;
    }, { passive: true });
    hero.addEventListener('touchend', function (e) {
        var t = e.changedTouches[0], dx = t.clientX - startX, dy = t.clientY - startY;
        if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy) * 1.5) { swiped = true; show(index + (dx < 0 ? 1 : -1)); }
    }, { passive: true });
    hero.addEventListener('click', function (e) { if (swiped) { e.preventDefault(); swiped = false; } }, true);

    if (mq.addEventListener) mq.addEventListener('change', collect); else if (mq.addListener) mq.addListener(collect);
    collect();
})();`;

export { WORKS };

// ---------------------------------------------------------------------------
// Home page hero: layered-painting parallax with the title between the layers
// ---------------------------------------------------------------------------

const layerSet = (i) => {
    const widths = [1200, 1920];
    return {
        src: `/hero/layer-${i}-${widths[0]}.webp`,
        srcset: widths.map((w) => `/hero/layer-${i}-${w}.webp ${w}w`).join(', '),
    };
};

/** Preload the layers (back first) so the scene appears complete instead of building up. */
export function renderParallaxHeroPreloads() {
    const tags = HERO_PARALLAX.layers.map((_, i) => {
        const l = layerSet(i);
        return `<link rel="preload" as="image" imagesrcset="${l.srcset}" imagesizes="100vw"${i === 0 ? ' fetchpriority="high"' : ''}>`;
    });
    // Hide the navbar for the intro before anything is painted (the hero script brings it back).
    tags.push(
        `<script>if (!matchMedia('(prefers-reduced-motion: reduce)').matches) document.documentElement.classList.add('has-hero-intro', 'hero-intro');</script>`,
    );
    return tags.join('\n    ');
}

/** The hero <section> for HERO_MODE === 'parallax'. */
export function renderParallaxHero(indent = '        ') {
    const { title, layers, titleAfterLayer } = HERO_PARALLAX;
    const parts = [];
    layers.forEach((layer, i) => {
        const l = layerSet(i);
        parts.push(
            // The wrapper moves (the site's card CSS pins transforms on <img> elements).
            `${indent}            <span class="hero-layer" data-depth="${layer.depth}" style="--i: ${i};">` +
                `<img class="is-loaded" src="${l.src}" srcset="${l.srcset}" sizes="100vw"` +
                ` alt="${esc(layer.alt || '')}" decoding="async"${i === 0 ? ' fetchpriority="high"' : ''} draggable="false"></span>`,
        );
        if (i === titleAfterLayer) {
            parts.push(
                `${indent}            <p class="hero-title" data-depth="${(layer.depth + (layers[i + 1]?.depth ?? layer.depth)) / 2}">`,
                `${indent}                <span class="hero-kicker">${esc(title.kicker)}</span>`,
                `${indent}                <span class="hero-name">${title.name.split(/\s+/).map((word, w) => `<span class="hero-word" style="--w: ${w};">${esc(word)}</span>`).join(' ')}</span>`,
                `${indent}            </p>`,
            );
        }
    });
    return [
        `${indent}<!-- Main Home Screen Hero: layered painting with parallax (HERO_MODE = 'parallax', see works-data.js) -->`,
        `${indent}<section class="home-hero hero-parallax" aria-label="${esc(`${title.kicker} ${title.name}`)}">`,
        `${indent}    <div class="gallery-card home-hero-card in-view hero-depth">`,
        `${indent}        <div class="hero-depth-stage">`,
        ...parts,
        `${indent}        </div>`,
        `${indent}        <div class="hero-depth-vignette" aria-hidden="true"></div>`,
        `${indent}    </div>`,
        `${indent}    <script>`,
        PARALLAX_HERO_SCRIPT.replace(/^/gm, `${indent}        `),
        `${indent}    </script>`,
        `${indent}</section>`,
    ].join('\n');
}

const PARALLAX_HERO_SCRIPT = `(function () {
    var hero = document.currentScript.closest('.hero-parallax');
    if (!hero) return;
    var stage = hero.querySelector('.hero-depth-stage');
    var items = [].slice.call(stage.querySelectorAll('[data-depth]')).map(function (el) {
        return { el: el, depth: parseFloat(el.getAttribute('data-depth')) || 0, title: el.classList.contains('hero-title') };
    });
    var still = window.matchMedia('(prefers-reduced-motion: reduce)');
    var finePointer = window.matchMedia('(hover: hover) and (pointer: fine)');

    // Reveal order: "Artworks of", then the name (CSS), then the painting. The panels wait until the name
    // has been on screen long enough to read AND every panel has loaded, so the scene never builds up
    // piece by piece. Reduced-motion visitors get everything at once.
    var PANELS_AFTER_MS = still.matches ? 0 : 3800;
    var imgs = [].slice.call(stage.querySelectorAll('img'));
    var loaded = Promise.all(imgs.map(function (img) {
        return img.complete ? Promise.resolve() : new Promise(function (r) { img.onload = img.onerror = r; });
    }));
    var named = new Promise(function (r) { setTimeout(r, PANELS_AFTER_MS); });
    var reveal = function () { hero.classList.add('is-ready'); };
    Promise.all([loaded, named]).then(reveal);
    setTimeout(reveal, PANELS_AFTER_MS + 5000); // never wait forever on a slow image

    // Intro: the navbar is hidden (class set in <head>) and comes back with the first panel,
    // or straight away when the visitor scrolls, taps, presses a key or clearly moves the mouse.
    var html = document.documentElement;
    if (html.classList.contains('hero-intro')) {
        var navShown = false, moved = 0, lastX = null, lastY = null;
        var navEvents = ['wheel', 'touchstart', 'keydown', 'pointerdown'];
        var showNav = function () {
            if (navShown) return;
            navShown = true;
            html.classList.remove('hero-intro');
            navEvents.forEach(function (n) { window.removeEventListener(n, showNav, true); });
            window.removeEventListener('mousemove', onMouseMove, true);
            document.removeEventListener('scroll', onPageScroll, true);
        };
        var onMouseMove = function (e) {
            if (lastX !== null) moved += Math.abs(e.clientX - lastX) + Math.abs(e.clientY - lastY);
            lastX = e.clientX;
            lastY = e.clientY;
            if (moved > 120) showNav();
        };
        var onPageScroll = function () { if (window.scrollY > 4) showNav(); };
        navEvents.forEach(function (n) { window.addEventListener(n, showNav, { capture: true, passive: true }); });
        window.addEventListener('mousemove', onMouseMove, { capture: true, passive: true });
        document.addEventListener('scroll', onPageScroll, { capture: true, passive: true });
        // The navbar comes in together with the first (back) panel of the painting.
        Promise.all([loaded, named]).then(showNav);
        setTimeout(showNav, PANELS_AFTER_MS + 5000);
    }

    var tx = 0, ty = 0, cx = 0, cy = 0;          // pointer / tilt target and smoothed value (-1..1)
    var scroll = 0, cs = 0;                       // scroll progress through the hero (0..1), smoothed
    var lastInput = -1e9, inView = true, frame = 0, t0 = performance.now();

    function measureScroll() {
        var r = hero.getBoundingClientRect();
        scroll = Math.min(1, Math.max(0, -r.top / Math.max(1, r.height)));
    }

    function render(now) {
        frame = 0;
        measureScroll(); // the page may scroll inside <body>, so read the position every frame
        var t = (now - t0) / 1000;
        // With no pointer or tilt input, drift slowly so the scene stays alive (always on touch screens).
        var idle = now - lastInput > 2500;
        var gx = idle ? Math.sin(t * 0.23) * 0.7 : tx;
        var gy = idle ? Math.sin(t * 0.17 + 1.2) * 0.4 : ty;
        var ease = idle ? 0.05 : 0.075;
        cx += (gx - cx) * ease;
        cy += (gy - cy) * ease;
        cs += (scroll - cs) * 0.35;

        var w = hero.clientWidth, hh = hero.clientHeight;
        var max = Math.max(16, Math.min(48, w * 0.034)); // furthest any layer moves sideways, in px
        for (var i = 0; i < items.length; i++) {
            var it = items[i], d = it.depth;
            var x = -cx * d * max;
            // Scroll parallax: far layers lag behind the page (drift down relative to the hero) while
            // near layers travel with it, so the painting pulls apart into its panels as you scroll.
            var lag = cs * hh * (1 - d) * 0.6;
            var y = -cy * d * max * 0.7 + lag;
            // The title never moves on its own (no mouse, sway or scroll offset, no fade): it scrolls
            // with the page and disappears only by sliding under the painted panels in front of it.
            if (it.title) continue;
            {
                // A little extra zoom on the near panels adds to the sense of moving into the scene.
                var s = 1.07 + d * 0.05 + cs * d * 0.06;
                it.el.style.transform = 'translate3d(' + x.toFixed(2) + 'px,' + y.toFixed(2) + 'px,0) scale(' + s.toFixed(4) + ')';
            }
        }
        if (inView && !document.hidden && !still.matches) frame = requestAnimationFrame(render);
    }

    function start() {
        if (!frame && inView && !document.hidden && !still.matches) frame = requestAnimationFrame(render);
    }

    // Desktop: follow the mouse anywhere over the hero.
    hero.addEventListener('pointermove', function (e) {
        if (e.pointerType !== 'mouse' || !finePointer.matches) return;
        var r = hero.getBoundingClientRect();
        tx = ((e.clientX - r.left) / r.width) * 2 - 1;
        ty = ((e.clientY - r.top) / r.height) * 2 - 1;
        lastInput = performance.now();
    });
    hero.addEventListener('pointerleave', function () { tx = ty = 0; });

    // Phones that report tilt without asking (Android): lean the layers with the phone, relative to
    // how it was held when the page opened. Desktops can fire empty tilt events, so they are ignored.
    var b0 = null, g0 = null;
    window.addEventListener('deviceorientation', function (e) {
        if (finePointer.matches || e.gamma == null || e.beta == null) return;
        if (b0 === null) { b0 = e.beta; g0 = e.gamma; return; }
        var gx = (e.gamma - g0) / 18, gy = (e.beta - b0) / 18;
        if (Math.abs(gx) < 0.02 && Math.abs(gy) < 0.02 && now0()) return;
        tx = Math.max(-1, Math.min(1, gx));
        ty = Math.max(-1, Math.min(1, gy));
        lastInput = performance.now();
    }, { passive: true });
    function now0() { return performance.now() - lastInput > 2500; } // stay on the idle drift until the phone actually moves

    document.addEventListener('visibilitychange', start);
    if (still.addEventListener) still.addEventListener('change', function () { if (still.matches) render(performance.now()); else start(); });
    if ('IntersectionObserver' in window) {
        new IntersectionObserver(function (entries) { inView = entries[0].isIntersecting; start(); }).observe(hero);
    }
    measureScroll();
    render(performance.now());
})();`;

/** Hero to render: ?hero=featured|parallax|video in dev, then the HERO_MODE env variable, then works-data.js. */
export function resolveHeroMode(url) {
    const q = url && url.includes('?') ? new URLSearchParams(url.split('?')[1]).get('hero') : null;
    const mode = q || process.env.HERO_MODE || HERO_MODE;
    return mode === 'featured' || mode === 'parallax' ? mode : 'video';
}

/** Swap the video hero in index.html (between the HERO markers) for another hero. */
export function applyHero(html, mode) {
    const renderers = {
        featured: [renderFeaturedHero, renderFeaturedHeroPreloads],
        parallax: [renderParallaxHero, renderParallaxHeroPreloads],
    };
    if (!renderers[mode]) return html;
    const [renderHero, renderPreloads] = renderers[mode];
    const start = html.indexOf('<!--HERO:START-->');
    const end = html.indexOf('<!--HERO:END-->');
    if (start < 0 || end < 0) throw new Error('index.html: <!--HERO:START--> / <!--HERO:END--> markers not found');
    return (
        html.slice(0, start) +
        renderHero().trimStart() +
        html.slice(end + '<!--HERO:END-->'.length)
    ).replace('</head>', `    ${renderPreloads()}\n</head>`);
}

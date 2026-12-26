import {
    catalogSources,
    catalogResolveType,
    parseCatalogData,
    normalizeCatalogData,
    mergeCatalogs,
    filterCatalog,
} from './wardrobeCatalog.js';
import { privateRepo, privatePage, getPrivateKey, catalogFetch, catalogImageBlob, catalogImageAttr, showPrivateImages } from './wardrobePrivate.js';

const SW_CATALOG_CACHE_PREFIX = 'sw_catalog_cache_v1:';
const SW_CATALOG_CACHE_TTL_MS = 10 * 60 * 1000;
const SW_CATALOG_PAGE_SIZE = 40;

const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[char]);

// Закрытые каталоги кэшируются только в памяти вкладки, не на диске.
const privateCache = new Map();

// Где остановились в прошлый раз (до перезагрузки страницы).
let lastPlace = null;

function readCache(dataUrl) {
    const repo = privateRepo(dataUrl);
    if (repo) return (getPrivateKey(repo) && privateCache.get(dataUrl)) || null;
    try {
        const parsed = JSON.parse(localStorage.getItem(SW_CATALOG_CACHE_PREFIX + dataUrl) || 'null');
        return parsed && parsed.data && typeof parsed.data === 'object' ? parsed : null;
    } catch {
        return null;
    }
}

function writeCache(dataUrl, data, meta = {}) {
    if (privateRepo(dataUrl)) {
        privateCache.set(dataUrl, { data, etag: meta.etag || '', lastModified: '', ts: Date.now() });
        return;
    }
    try {
        localStorage.setItem(SW_CATALOG_CACHE_PREFIX + dataUrl, JSON.stringify({
            data, etag: meta.etag || '', lastModified: meta.lastModified || '', ts: Date.now(),
        }));
    } catch {
        // localStorage may be full or unavailable in embedded WebViews.
    }
}

async function fetchOptionalJson(url) {
    try {
        const response = await catalogFetch(url, { cache: 'no-cache' });
        return response.ok ? await response.json() : null;
    } catch {
        return null;
    }
}

async function fetchCatalog(source, cached = null, force = false) {
    const dataUrl = source.data;
    const headers = {};
    if (!force && cached?.etag) headers['If-None-Match'] = cached.etag;
    if (!force && cached?.lastModified) headers['If-Modified-Since'] = cached.lastModified;
    const response = await catalogFetch(dataUrl, { headers, cache: 'no-cache' });
    if (response.status === 304 && cached) return { data: cached.data, notModified: true };
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    let data = await response.json();
    if (Array.isArray(data)) data = normalizeCatalogData(data, await fetchOptionalJson(source.site + 'characters.json'));
    writeCache(dataUrl, data, {
        etag: response.headers.get('ETag') || '',
        lastModified: response.headers.get('Last-Modified') || '',
    });
    return { data, notModified: false };
}

export async function fetchCatalogImageBlob(url) {
    return catalogImageBlob(url);
}

export function openWardrobeCatalog(adapters) {
    const { url, targetLabel, getTypes, addedIds, pick, quickAdd, syncTypes } = adapters;
    const sources = catalogSources(url);
    document.getElementById('sw-catalog-overlay')?.remove();

    const overlay = document.createElement('div');
    overlay.id = 'sw-catalog-overlay';
    overlay.className = 'iig-style-overlay sw-catalog-overlay';
    overlay.innerHTML = `
        <div class="iig-style-modal sw-catalog-modal">
            <div class="iig-style-modal-head">
                <span class="iig-style-modal-title"><i class="fa-solid fa-globe"></i> Каталог образов <span class="sw-catalog-target">→ ${esc(targetLabel)}</span></span>
                <a class="iig-style-source-link sw-catalog-site" href="${esc(privatePage(sources[0].site))}" target="_blank" rel="noopener" title="Открыть сайт"><i class="fa-solid fa-arrow-up-right-from-square"></i></a>
                <div class="iig-style-refresh menu_button sw-catalog-sync" title="Добавить все категории сайта как типы одежды"><i class="fa-solid fa-tags"></i></div>
                <div class="iig-style-refresh menu_button sw-catalog-refresh" title="Обновить каталог"><i class="fa-solid fa-rotate"></i></div>
                <div class="iig-style-refresh menu_button sw-catalog-close" title="Закрыть"><i class="fa-solid fa-xmark"></i></div>
            </div>
            <div class="sw-catalog-filters">
                <div class="sw-catalog-tools">
                    <label class="sw-catalog-search"><i class="fa-solid fa-magnifying-glass"></i><input type="search" placeholder="Поиск: corset, red, Кокетка…" autocomplete="off" spellcheck="false"></label>
                    <button type="button" class="iig-style-chip sw-catalog-fav" title="Только любимые" hidden></button>
                </div>
                <div class="iig-style-filters sw-catalog-sources" hidden></div>
                <div class="iig-style-filters sw-catalog-chars" hidden></div>
                <div class="sw-catalog-crumb" hidden></div>
                <div class="iig-style-filters sw-catalog-subs" hidden></div>
            </div>
            <div class="iig-style-body sw-catalog-body"><div class="iig-style-loading">Загрузка каталога…</div></div>
        </div>`;
    document.body.appendChild(overlay);

    const modal = overlay.querySelector('.sw-catalog-modal');
    const bodyEl = overlay.querySelector('.sw-catalog-body');
    const sourcesEl = overlay.querySelector('.sw-catalog-sources');
    const charsEl = overlay.querySelector('.sw-catalog-chars');
    const crumbEl = overlay.querySelector('.sw-catalog-crumb');
    const subsEl = overlay.querySelector('.sw-catalog-subs');
    const favEl = overlay.querySelector('.sw-catalog-fav');
    const searchEl = overlay.querySelector('.sw-catalog-search input');
    const siteLink = overlay.querySelector('.sw-catalog-site');
    const state = {
        source: '', charId: '', catId: '', subId: '', query: '', favOnly: false,
        ...(lastPlace?.url === url ? lastPlace.state : {}), limit: SW_CATALOG_PAGE_SIZE,
    };
    searchEl.value = state.query;
    let homeScroll = 0;
    let searchTimer = 0;
    let moreObserver = null;
    const datasets = new Map();
    const errors = new Map();
    let pending = sources.length;
    let catalog = { chars: [], shelves: [], keys: [], outfits: [] };

    const onKey = (event) => {
        if (event.key !== 'Escape' || document.getElementById('sw-form-overlay')) return;
        event.stopImmediatePropagation();
        if (isHome()) close(); else goHome();
    };
    function close() {
        document.removeEventListener('keydown', onKey, true);
        moreObserver?.disconnect();
        clearTimeout(searchTimer);
        const { source, charId, catId, subId, query, favOnly } = state;
        lastPlace = { url, state: { source, charId, catId, subId, query, favOnly } };
        overlay.remove();
    }
    document.addEventListener('keydown', onKey, true);
    overlay.addEventListener('click', (event) => { if (event.target === overlay) close(); });
    for (const type of ['click', 'mousedown', 'pointerdown', 'pointerup']) {
        modal.addEventListener(type, event => event.stopPropagation());
    }
    for (const type of ['touchstart', 'touchend']) {
        modal.addEventListener(type, event => event.stopPropagation(), { passive: true });
    }
    overlay.querySelector('.sw-catalog-close').addEventListener('click', close);

    const typeView = (key) => {
        const { suggestion, existing } = catalogResolveType(key, getTypes());
        if (existing) return { icon: existing.icon || 'fa-tag', label: existing.label, known: true };
        return { icon: suggestion.icon || 'fa-tag', label: suggestion.label || key, known: false };
    };

    const resetPaging = () => { state.limit = SW_CATALOG_PAGE_SIZE; };
    const isHome = () => !state.catId && !state.query.trim() && !state.favOnly;
    const scoped = () => filterCatalog(catalog.outfits, { source: state.source, charId: state.charId });
    const shelfNow = () => catalog.shelves.find(shelf => shelf.id === state.catId) || null;

    function goHome() {
        state.catId = '';
        state.subId = '';
        state.query = '';
        state.favOnly = false;
        searchEl.value = '';
        resetPaging();
        renderAll();
        bodyEl.scrollTop = homeScroll;
    }

    const openShelf = (id) => {
        homeScroll = bodyEl.scrollTop;
        state.catId = id;
        state.subId = '';
        resetPaging();
        renderAll();
        bodyEl.scrollTop = 0;
    };

    const renderSources = () => {
        sourcesEl.hidden = sources.length < 2 || !isHome();
        if (sourcesEl.hidden) return;
        const count = key => catalog.outfits.filter(o => !key || o.source === key).length;
        const mark = (s) => {
            if (errors.has(s.key) && !datasets.has(s.key)) return `<i class="fa-solid fa-triangle-exclamation" title="${esc(errors.get(s.key))}"></i>`;
            if (!datasets.has(s.key)) return '<i class="fa-solid fa-spinner fa-spin"></i>';
            return `<span class="sw-chip-count">${count(s.key)}</span>`;
        };
        sourcesEl.innerHTML = `<button type="button" class="iig-style-chip ${state.source ? '' : 'active'}" data-source=""><i class="fa-solid fa-globe"></i> Все сайты <span class="sw-chip-count">${count('')}</span></button>`
            + sources.map(s => `<button type="button" class="iig-style-chip ${state.source === s.key ? 'active' : ''}" data-source="${esc(s.key)}" title="${esc(privatePage(s.site))}">${esc(s.label)} ${mark(s)}</button>`).join('');
        for (const button of sourcesEl.querySelectorAll('[data-source]')) {
            button.addEventListener('click', () => {
                state.source = button.dataset.source || '';
                state.charId = '';
                renderAll();
                bodyEl.scrollTop = 0;
            });
        }
    };

    const renderChars = () => {
        const base = filterCatalog(catalog.outfits, { source: state.source });
        const list = catalog.chars.filter(c => !state.source || c.source === state.source);
        charsEl.hidden = !isHome() || list.length < 2;
        if (charsEl.hidden) return;
        const count = id => base.filter(o => !id || o.charId === id).length;
        const left = charsEl.scrollLeft;
        charsEl.innerHTML = [{ id: '', name: 'Все' }, ...list].map(c => `
            <button type="button" class="sw-catalog-person ${state.charId === c.id ? 'active' : ''}" data-char="${esc(c.id)}">
                <span class="sw-catalog-face"><i class="fa-solid ${c.id ? 'fa-user' : 'fa-users'}"></i>${c.img ? `<img ${catalogImageAttr(c.img, esc)} alt="" loading="lazy">` : ''}</span>
                <span class="sw-catalog-person-name">${esc(c.name)}</span>
                <span class="sw-chip-count">${count(c.id)}</span>
            </button>`).join('');
        charsEl.scrollLeft = left;
        showPrivateImages(charsEl);
        for (const button of charsEl.querySelectorAll('[data-char]')) {
            button.addEventListener('click', () => {
                state.charId = button.dataset.char || '';
                renderAll();
                bodyEl.scrollTop = 0;
            });
        }
    };

    const renderFav = () => {
        const count = scoped().filter(o => o.fav && (!state.catId || o.catId === state.catId)).length;
        if (!count) state.favOnly = false;
        favEl.hidden = !count;
        favEl.classList.toggle('active', state.favOnly);
        favEl.innerHTML = `<i class="fa-solid fa-heart"></i> ${count}`;
    };

    /** Строка «назад» и подполки открытой полки. */
    const renderPlace = () => {
        const shelf = shelfNow();
        crumbEl.hidden = isHome();
        subsEl.hidden = true;
        if (crumbEl.hidden) return;
        const found = filterCatalog(catalog.outfits, state).length;
        const owner = catalog.chars.find(c => c.id === (shelf?.charId || state.charId))?.name || '';
        crumbEl.innerHTML = `<button type="button" class="sw-catalog-back"><i class="fa-solid fa-chevron-left"></i> Полки</button>
            <span class="sw-catalog-place">${esc(shelf ? shelf.name : (state.catId ? '…' : (state.query.trim() ? 'Поиск' : 'Любимые')))}${owner ? `<small>${esc(owner)}</small>` : ''}</span>
            <span class="sw-chip-count">${found}</span>`;
        crumbEl.querySelector('.sw-catalog-back').addEventListener('click', goHome);
        if (!shelf?.subs.length) return;
        const base = filterCatalog(catalog.outfits, { ...state, subId: '' });
        const count = id => base.filter(o => o.subId === id).length;
        const subs = shelf.subs.filter(sub => sub.id === state.subId || count(sub.id));
        if (subs.length < 2 && !state.subId) return;
        subsEl.hidden = false;
        subsEl.innerHTML = `<button type="button" class="iig-style-chip ${state.subId ? '' : 'active'}" data-sub="">Всё <span class="sw-chip-count">${base.length}</span></button>`
            + subs.map(sub => `<button type="button" class="iig-style-chip ${state.subId === sub.id ? 'active' : ''}" data-sub="${esc(sub.id)}">${esc(sub.name)} <span class="sw-chip-count">${count(sub.id)}</span></button>`).join('');
        for (const button of subsEl.querySelectorAll('[data-sub]')) {
            button.addEventListener('click', () => {
                const top = subsEl.scrollTop;
                state.subId = button.dataset.sub || '';
                resetPaging();
                renderPlace();
                renderGrid();
                subsEl.scrollTop = top;
                bodyEl.scrollTop = 0;
            });
        }
    };

    /** Полки с обложками, по персонажам. */
    const renderShelves = () => {
        const counts = new Map();
        for (const o of scoped()) counts.set(o.catId, (counts.get(o.catId) || 0) + 1);
        const shelves = catalog.shelves.filter(shelf => counts.has(shelf.id));
        const owners = [...new Set(shelves.map(shelf => shelf.charId))];
        bodyEl.innerHTML = owners.map((id) => {
            const name = catalog.chars.find(c => c.id === id)?.name || 'Без персонажа';
            return `<section class="sw-catalog-section">
                ${state.charId || owners.length < 2 ? '' : `<h4 class="sw-catalog-owner"><span>${esc(name)}</span></h4>`}
                <div class="sw-catalog-shelves">${shelves.filter(shelf => shelf.charId === id).map(shelf => `
                    <button type="button" class="sw-catalog-shelf" data-shelf="${esc(shelf.id)}" title="${esc(shelf.name)}">
                        <i class="fa-solid ${esc(typeView(shelf.key).icon)} sw-catalog-shelf-icon"></i>
                        ${shelf.img ? `<img ${catalogImageAttr(shelf.img, esc)} alt="" loading="lazy" decoding="async">` : ''}
                        <span class="sw-catalog-shelf-label"><b>${esc(shelf.name)}</b><small>${counts.get(shelf.id)}</small></span>
                    </button>`).join('')}</div>
            </section>`;
        }).join('');
        showPrivateImages(bodyEl);
        for (const button of bodyEl.querySelectorAll('[data-shelf]')) {
            button.addEventListener('click', () => openShelf(button.dataset.shelf));
        }
    };

    const cardHtml = (o, added) => {
        const view = typeView(o.key);
        const isAdded = added.has(o.id);
        const place = [
            state.catId ? '' : o.key, state.subId ? '' : o.subName,
            state.catId || state.charId ? '' : o.charName,
            state.catId || state.source || sources.length < 2 ? '' : o.sourceLabel,
        ].filter(Boolean).map(esc).join(' · ');
        return `<article class="sw-catalog-card ${isAdded ? 'sw-catalog-added' : ''}" data-id="${esc(o.id)}">
            <button type="button" class="sw-catalog-preview" data-act="pick" title="Открыть в форме: примерка, правка названия и типа">
                <img ${catalogImageAttr(o.img, esc)} alt="" loading="lazy" decoding="async">
                ${o.fav ? '<span class="sw-catalog-fav-badge"><i class="fa-solid fa-heart"></i></span>' : ''}
            </button>
            <div class="sw-catalog-info">
                <span class="sw-catalog-name" title="${esc(o.desc || o.name)}">${esc(o.name)}</span>
                ${place ? `<span class="sw-catalog-meta"><i class="fa-solid ${esc(view.icon)}"></i> ${place}</span>` : ''}
            </div>
            <div class="sw-catalog-actions">
                <button type="button" class="menu_button sw-catalog-quick" data-act="quick" title="${isAdded ? 'Уже в гардеробе — добавить ещё раз' : 'Сразу добавить в гардероб'}">
                    <i class="fa-solid ${isAdded ? 'fa-check' : 'fa-plus'}"></i>
                </button>
            </div>
        </article>`;
    };

    const renderGrid = () => {
        moreObserver?.disconnect();
        if (isHome() && catalog.shelves.length) {
            renderShelves();
            return;
        }
        const visible = filterCatalog(catalog.outfits, state);
        if (!visible.length) {
            const failed = [...errors.entries()].filter(([key]) => !datasets.has(key));
            let message = catalog.outfits.length ? 'Ничего не нашлось' : (pending ? 'Загрузка каталога…' : 'Каталог пуст');
            if (!datasets.size && !pending && failed.length) {
                message = 'Не удалось загрузить каталог:<br>' + failed.map(([key, error]) => {
                    const source = sources.find(s => s.key === key);
                    return `${esc(privatePage(source?.data || key))} — ${esc(error)}`;
                }).join('<br>');
            }
            bodyEl.innerHTML = `<div class="iig-style-loading">${message}</div>`;
            return;
        }
        bodyEl.innerHTML = '<div class="sw-catalog-grid"></div><button type="button" class="menu_button sw-catalog-more" hidden></button>';
        const grid = bodyEl.querySelector('.sw-catalog-grid');
        const more = bodyEl.querySelector('.sw-catalog-more');
        let shown = 0;
        const appendUpTo = (limit) => {
            const added = addedIds();
            const batch = visible.slice(shown, limit);
            grid.insertAdjacentHTML('beforeend', batch.map(o => cardHtml(o, added)).join(''));
            for (const card of [...grid.children].slice(shown)) bindCard(card);
            shown += batch.length;
            showPrivateImages(grid);
            const rest = visible.length - shown;
            more.hidden = rest <= 0;
            more.textContent = `Ещё ${Math.min(rest, SW_CATALOG_PAGE_SIZE)} из ${rest}`;
        };
        const next = () => {
            state.limit = shown + SW_CATALOG_PAGE_SIZE;
            appendUpTo(state.limit);
        };
        more.addEventListener('click', next);
        appendUpTo(state.limit);
        if (typeof IntersectionObserver === 'function') {
            moreObserver = new IntersectionObserver((entries) => {
                if (entries.some(entry => entry.isIntersecting) && !more.hidden) next();
            }, { root: bodyEl, rootMargin: '600px' });
            moreObserver.observe(more);
        }
    };

    function bindCard(card) {
        const outfit = catalog.outfits.find(o => o.id === card.dataset.id);
        if (!outfit) return;
        card.querySelector('[data-act="pick"]').addEventListener('click', () => pick(outfit));
        const quick = card.querySelector('[data-act="quick"]');
        quick.addEventListener('click', async () => {
            if (quick.disabled) return;
            quick.disabled = true;
            const icon = quick.querySelector('i');
            icon.className = 'fa-solid fa-spinner fa-spin';
            try {
                await quickAdd(outfit);
                card.classList.add('sw-catalog-added');
                icon.className = 'fa-solid fa-check';
            } catch (error) {
                icon.className = 'fa-solid fa-plus';
                toastr.error('Не удалось добавить: ' + String(error.message || error), 'Каталог образов');
            } finally {
                quick.disabled = false;
            }
        });
    }

    function renderAll() {
        siteLink.href = privatePage((sources.find(s => s.key === state.source) || sources[0]).site);
        renderFav();
        renderSources();
        renderChars();
        renderPlace();
        renderGrid();
    }

    /** После сохранения формы список остаётся на месте, меняются только галочки. */
    function markAdded() {
        const added = addedIds();
        for (const card of bodyEl.querySelectorAll('.sw-catalog-card')) {
            const isAdded = added.has(card.dataset.id);
            card.classList.toggle('sw-catalog-added', isAdded);
            card.querySelector('[data-act="quick"] i').className = `fa-solid ${isAdded ? 'fa-check' : 'fa-plus'}`;
        }
    }

    favEl.addEventListener('click', () => {
        state.favOnly = !state.favOnly;
        resetPaging();
        renderAll();
        bodyEl.scrollTop = 0;
    });
    searchEl.addEventListener('input', () => {
        clearTimeout(searchTimer);
        searchTimer = setTimeout(() => {
            state.query = searchEl.value;
            resetPaging();
            renderAll();
            bodyEl.scrollTop = 0;
        }, 200);
    });

    const rebuild = () => {
        catalog = mergeCatalogs(sources.filter(s => datasets.has(s.key))
            .map(s => parseCatalogData(datasets.get(s.key), s.site, s)));
        // Пока сайты догружаются, сохранённое место не сбрасываем.
        if (!pending) {
            if (state.charId && !catalog.chars.some(c => c.id === state.charId)) state.charId = '';
            if (state.catId && !shelfNow()) { state.catId = ''; state.subId = ''; }
            if (state.subId && !shelfNow()?.subs.some(sub => sub.id === state.subId)) state.subId = '';
        }
        const top = bodyEl.scrollTop;
        renderAll();
        bodyEl.scrollTop = top;
    };

    overlay.querySelector('.sw-catalog-sync').addEventListener('click', () => {
        const keys = [...new Set(scoped().map(o => o.key).filter(Boolean))];
        const created = syncTypes(keys);
        renderAll();
        toastr.info(created ? `Создано типов: ${created}` : 'Все категории уже есть среди типов', 'Каталог образов', { timeOut: 2500 });
    });

    const loadSource = async (source, force) => {
        const cached = force ? null : readCache(source.data);
        if (cached) {
            datasets.set(source.key, cached.data);
            if (Date.now() - (cached.ts || 0) <= SW_CATALOG_CACHE_TTL_MS) return false;
        }
        try {
            const result = await fetchCatalog(source, cached, force);
            datasets.set(source.key, result.data);
            errors.delete(source.key);
            return !result.notModified;
        } catch (error) {
            errors.set(source.key, String(error.message || error));
            if (!cached) throw error;
            return false;
        }
    };

    const refreshButton = overlay.querySelector('.sw-catalog-refresh');
    refreshButton.addEventListener('click', async () => {
        if (refreshButton.classList.contains('is-loading')) return;
        refreshButton.classList.add('is-loading');
        const icon = refreshButton.querySelector('i');
        icon.className = 'fa-solid fa-spinner iig-spin-anim';
        const results = await Promise.allSettled(sources.map(source => loadSource(source, true)));
        if (!overlay.isConnected) return;
        rebuild();
        const failed = results.filter(r => r.status === 'rejected').length;
        if (failed) toastr.warning(`Не удалось обновить сайтов: ${failed} из ${sources.length}`, 'Каталог образов');
        else toastr.success('Каталог обновлён', 'Каталог образов', { timeOut: 2000 });
        icon.className = 'fa-solid fa-rotate';
        refreshButton.classList.remove('is-loading');
    });

    for (const source of sources) {
        const cached = readCache(source.data);
        if (cached) datasets.set(source.key, cached.data);
    }
    rebuild();
    for (const source of sources) {
        const hadData = datasets.has(source.key);
        loadSource(source, false)
            .catch(() => true)
            .then(changed => {
                pending--;
                if (overlay.isConnected && (changed || !hadData || !pending)) rebuild();
            });
    }

    return { close, refresh: markAdded };
}

/**
 * Каталог образов с внешних сайтов-гардеробов. Два формата:
 * wardrobe.json → { chars, cats, items };
 * smokimioki/wardrobe — wardrobe.json → [items] + characters.json.
 * Чистая логика без DOM и SillyTavern.
 */

import { privateRepo, privateSite } from './wardrobePrivate.js';

export const SW_CATALOG_DEFAULT_URLS = [
    'https://kiskasora.github.io/wardrobe/',
    'https://smokimioki.github.io/wardrobe/',
];

const SW_CATALOG_ALIASES = {
    casual: ['casual', 'everyday', 'daily', 'повседневное', 'повседневка'],
    formal: ['formal', 'evening', 'gala', 'формальное', 'вечернее'],
    sport: ['sport', 'sports', 'sportswear', 'gym', 'fitness', 'спорт', 'спортивное'],
    sleep: ['sleep', 'sleepwear', 'pajamas', 'pyjamas', 'night', 'nightwear', 'home', 'сон', 'спальное', 'пижамы', 'домашнее'],
    beach: ['beach', 'swim', 'swimwear', 'swimsuit', 'пляж', 'купальник', 'пляж/купальник'],
    work: ['work', 'office', 'business', 'работа', 'офис'],
    outer: ['outer', 'outerwear', 'coat', 'coats', 'верхняя', 'верхняя одежда'],
};

const SW_CATALOG_ICONS = [
    [/summer|лет/i, 'fa-sun'],
    [/winter|зим|holod|холод/i, 'fa-snowflake'],
    [/autumn|fall|осен/i, 'fa-leaf'],
    [/spring|весн/i, 'fa-seedling'],
    [/party|club|вечерин|тусов/i, 'fa-champagne-glasses'],
    [/hallow|хэллоуин|хеллоуин/i, 'fa-ghost'],
    [/vampire|вампир/i, 'fa-droplet'],
    [/witch|ведьм/i, 'fa-hat-wizard'],
    [/princess|принцесс|queen|королев/i, 'fa-crown'],
    [/bunny|bunnies|зай|кроли/i, 'fa-carrot'],
    [/fantasy|фэнтези|фентези/i, 'fa-dragon'],
    [/histor|истор/i, 'fa-landmark'],
    [/steampunk|стимпанк/i, 'fa-gears'],
    [/asia|азиат|japan|china|korea/i, 'fa-torii-gate'],
    [/middle\s*east|eastern|vostok|восточ|восток|arab/i, 'fa-moon'],
    [/canon|канон/i, 'fa-star'],
    [/them|темат|cosplay|косплей/i, 'fa-masks-theater'],
    [/date|romant|свидан/i, 'fa-heart'],
];

const SW_CATALOG_NAME_LEAD = /^(?:the|this)\s+(?:outfit|look|ensemble|character|costume)\s+(?:consists of|is centered around|is built around|is composed of|features|includes|combines|wears|is)\s+/i;

export function catalogUrls(rawUrl) {
    let url = String(rawUrl || '').trim() || SW_CATALOG_DEFAULT_URLS[0];
    const repo = privateRepo(url);
    if (repo) return { site: privateSite(repo), data: privateSite(repo) + 'wardrobe.json' };
    if (!/^https?:\/\//i.test(url)) url = 'https://' + url;
    if (/\.json(\?.*)?$/i.test(url)) {
        return { site: url.replace(/[^/]*\.json(\?.*)?$/i, ''), data: url };
    }
    url = url.replace(/[?#].*$/, '').replace(/index\.html?$/i, '');
    if (!url.endsWith('/')) url += '/';
    return { site: url, data: url + 'wardrobe.json' };
}

export function catalogSources(raw) {
    const list = String(raw || '').split(/[\s,]+/).map(s => s.trim()).filter(Boolean);
    const sources = [];
    for (const entry of list.length ? list : SW_CATALOG_DEFAULT_URLS) {
        const { site, data } = catalogUrls(entry);
        if (sources.some(s => s.data === data)) continue;
        let label = site;
        const repo = privateRepo(site);
        if (repo) label = '🔒 ' + repo.split('/')[1];
        else try {
            const host = new URL(site).hostname;
            label = host.endsWith('.github.io') ? host.slice(0, -'.github.io'.length) : host;
        } catch { /* keep the raw site as label */ }
        sources.push({ key: slugify(site.replace(/^https?:\/\//i, '')) || String(sources.length), label, site, data });
    }
    return sources;
}

function slugify(text) {
    return String(text || '').toLocaleLowerCase()
        .replace(/[^a-z0-9а-яё]+/gi, '-')
        .replace(/^-+|-+$/g, '');
}

export function catalogCategoryKey(catName, charName = '') {
    let name = String(catName || '').replace(/\s+/g, ' ').trim();
    const owner = String(charName || '').trim();
    if (owner && name.toLocaleLowerCase().startsWith(owner.toLocaleLowerCase() + ' ')) {
        name = name.slice(owner.length).trim();
    }
    return name || String(catName || '').trim();
}

export function catalogTypeSuggestion(key) {
    const label = String(key || '').trim();
    const norm = label.toLocaleLowerCase();
    for (const [id, words] of Object.entries(SW_CATALOG_ALIASES)) {
        if (words.includes(norm)) return { id, label: null, icon: null, builtin: true };
    }
    const icon = SW_CATALOG_ICONS.find(([re]) => re.test(label))?.[1] || 'fa-tag';
    const pretty = label.charAt(0).toLocaleUpperCase() + label.slice(1);
    return { id: 'cat-' + (slugify(label) || 'misc'), label: pretty.slice(0, 24), icon, builtin: false };
}

export function catalogResolveType(key, types) {
    const list = Array.isArray(types) ? types : [];
    const suggestion = catalogTypeSuggestion(key);
    const norm = String(key || '').trim().toLocaleLowerCase();
    const found = list.find(t => t.id === suggestion.id)
        || list.find(t => String(t.label || '').trim().toLocaleLowerCase() === norm);
    return { suggestion, existing: found || null };
}

export function normalizeCatalogData(items, meta = null) {
    if (!Array.isArray(items)) return items;
    const chars = (Array.isArray(meta?.characters) ? meta.characters : [])
        .filter(c => c && c.id)
        .map(c => ({ id: String(c.id), name: String(c.name || '').trim(), img: c.cover || c.img || '' }));
    const cats = [];
    const catId = (charId, name) => {
        const id = `${charId}|${name}`;
        if (!cats.some(c => c.id === id)) cats.push({ id, name, char: charId });
        return id;
    };
    return {
        chars,
        cats,
        items: items.filter(e => e && e.id).map(e => ({
            id: String(e.id),
            cat: catId(String(e.char || ''), String(e.cat || '').trim()),
            name: String(e.name || '').trim(),
            desc: e.note || e.desc || '',
            img: (Array.isArray(e.images) ? e.images[0] : e.img) || '',
            fav: !!e.fav,
        })),
    };
}

export function catalogOutfitName(desc, fallback = '') {
    const text = String(desc || '').replace(/\s+/g, ' ').trim();
    const outfit = (text.match(/outfit:\s*([^.]*)/i)?.[1]
        || text.replace(/^main colou?r:[^.]*\.\s*/i, '').replace(/^[^.:,]{1,20}:\s*/, '').split('.')[0])
        .replace(SW_CATALOG_NAME_LEAD, '')
        .replace(/^(?:a|an|the)\s+/i, '');
    let name = outfit.split(/[,;:]|\s+(?:with|worn|over|under|and|paired|made|featuring|combining|from|that|which)\s+/i)[0].trim();
    if (name.split(' ').length < 2) {
        name = outfit.replace(/[,;:]/g, '').split(' ').slice(0, 4).join(' ')
            .replace(/(?:\s+(?:of|a|an|the|made|from|with|and|in|entirely))+$/i, '');
    }
    const words = name.split(' ');
    if (words.length > 6) name = words.slice(0, 6).join(' ');
    if (name.length > 48) name = name.slice(0, name.lastIndexOf(' ', 48) > 0 ? name.lastIndexOf(' ', 48) : 48);
    name = name.replace(/^(?:a|an|the)\s+/i, '').trim();
    if (!name) return fallback;
    return name.charAt(0).toLocaleUpperCase() + name.slice(1);
}

export function parseCatalogData(data, siteUrl, source = { key: '', label: '' }) {
    const chars = Array.isArray(data?.chars) ? data.chars : [];
    const cats = Array.isArray(data?.cats) ? data.cats : [];
    const items = Array.isArray(data?.items) ? data.items : [];
    const absolute = (path) => {
        if (!path) return '';
        try { return new URL(path, siteUrl).href; } catch { return ''; }
    };
    const scoped = id => (source.key ? `${source.key}:${id}` : String(id));
    const charById = new Map(chars.map(c => [c.id, {
        id: scoped(c.id), name: String(c.name || '').trim(), img: absolute(c.img), source: source.key,
    }]));
    const catById = new Map();
    for (const cat of cats) {
        if (!cat?.id) continue;
        const owner = charById.get(cat.char) || null;
        const key = catalogCategoryKey(cat.name, owner?.name);
        const subs = (Array.isArray(cat.subs) ? cat.subs : []).filter(s => s?.id)
            .map(s => ({ id: String(s.id), name: String(s.name || '').trim() || String(s.id) }));
        catById.set(cat.id, { id: scoped(cat.id), name: String(cat.name || '').trim(), key, owner, img: absolute(cat.img), subs });
    }
    const outfits = [];
    for (const item of items) {
        const img = absolute(item?.img);
        if (!item?.id || !img) continue;
        const cat = catById.get(item.cat) || null;
        const sub = cat?.subs.find(s => s.id === String(item.sub)) || null;
        const desc = String(item.desc || '').replace(/\s+/g, ' ').trim();
        outfits.push({
            id: String(item.id),
            img,
            desc,
            fav: !!item.fav,
            catName: cat?.name || '',
            key: cat?.key || '',
            catId: cat?.id || '',
            subId: sub?.id || '',
            subName: sub?.name || '',
            charId: cat?.owner?.id || '',
            charName: cat?.owner?.name || '',
            source: source.key,
            sourceLabel: source.label,
            name: String(item.name || '').trim() || catalogOutfitName(desc, cat?.key || 'Образ'),
        });
    }
    const usedChars = new Set(outfits.map(o => o.charId));
    const shelves = [...catById.values()].map(cat => ({
        id: cat.id,
        name: cat.key || 'Без названия',
        key: cat.key,
        img: cat.img || outfits.find(o => o.catId === cat.id)?.img || '',
        subs: cat.subs,
        charId: cat.owner?.id || '',
        source: source.key,
    })).filter(shelf => outfits.some(o => o.catId === shelf.id));
    return {
        shelves,
        chars: [...charById.values()].filter(c => usedChars.has(c.id)),
        keys: [...new Set(outfits.map(o => o.key).filter(Boolean))],
        outfits,
    };
}

export function mergeCatalogs(parts) {
    return {
        chars: parts.flatMap(p => p.chars),
        shelves: parts.flatMap(p => p.shelves),
        keys: [...new Set(parts.flatMap(p => p.keys))],
        outfits: parts.flatMap(p => p.outfits),
    };
}

/** Слова ищутся с начала, чтобы red не находил layered. */
function searchText(value) {
    return String(value || '').toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

export function filterCatalog(outfits, { source = '', charId = '', key = '', catId = '', subId = '', query = '', favOnly = false } = {}) {
    const words = searchText(query).split(' ').filter(Boolean);
    return outfits.filter(o => {
        if (source && o.source !== source) return false;
        if (charId && o.charId !== charId) return false;
        if (key && o.key !== key) return false;
        if (catId && o.catId !== catId) return false;
        if (subId && o.subId !== subId) return false;
        if (favOnly && !o.fav) return false;
        if (words.length) {
            const text = ` ${searchText([o.name, o.catName, o.subName, o.charName, o.desc].join(' '))}`;
            if (!words.every(word => text.includes(` ${word}`))) return false;
        }
        return true;
    });
}

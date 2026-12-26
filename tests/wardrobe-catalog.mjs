// Pure catalog parsing/type-mapping tests for the Browse wardrobe catalog.
// Run: node tests/wardrobe-catalog.mjs
import assert from 'node:assert/strict';
import {
    catalogUrls, catalogSources, catalogCategoryKey, catalogTypeSuggestion, catalogResolveType,
    catalogOutfitName, normalizeCatalogData, parseCatalogData, mergeCatalogs, filterCatalog, SW_CATALOG_DEFAULT_URLS,
} from '../src/wardrobeCatalog.js';

const [kiska, smoki] = SW_CATALOG_DEFAULT_URLS;
assert.deepEqual(catalogUrls(''), { site: kiska, data: kiska + 'wardrobe.json' });
assert.deepEqual(catalogUrls('example.github.io/w'), { site: 'https://example.github.io/w/', data: 'https://example.github.io/w/wardrobe.json' });
assert.deepEqual(catalogUrls('https://x.io/a/index.html?q=1'), { site: 'https://x.io/a/', data: 'https://x.io/a/wardrobe.json' });
assert.deepEqual(catalogUrls('https://x.io/a/data.json'), { site: 'https://x.io/a/', data: 'https://x.io/a/data.json' });

const defaults = catalogSources('');
assert.deepEqual(defaults.map(s => s.label), ['kiskasora', 'smokimioki']);
assert.deepEqual(defaults.map(s => s.site), [kiska, smoki]);
assert.equal(new Set(defaults.map(s => s.key)).size, 2);
const custom = catalogSources(`${kiska}\n kiskasora.github.io/wardrobe , https://shop.example.com/w/data.json`);
assert.deepEqual(custom.map(s => s.label), ['kiskasora', 'shop.example.com']);

assert.equal(catalogCategoryKey('Nielle sport', 'Nielle'), 'sport');
assert.equal(catalogCategoryKey('Nielle', 'Nielle'), 'Nielle');
assert.equal(catalogCategoryKey('Middle Eastern', 'Nielle'), 'Middle Eastern');

assert.equal(catalogTypeSuggestion('sport').id, 'sport');
assert.equal(catalogTypeSuggestion('Office').id, 'work');
assert.equal(catalogTypeSuggestion('Sleep').id, 'sleep');
assert.equal(catalogTypeSuggestion('casual').id, 'casual');
const summer = catalogTypeSuggestion('summer');
assert.deepEqual(summer, { id: 'cat-summer', label: 'Summer', icon: 'fa-sun', builtin: false });
assert.equal(catalogTypeSuggestion('тематическое').id, 'cat-тематическое');
assert.equal(catalogTypeSuggestion('Middle Eastern').icon, 'fa-moon');
assert.equal(catalogTypeSuggestion('vostok').icon, 'fa-moon');
assert.equal(catalogTypeSuggestion('sezon holodov').icon, 'fa-snowflake');
assert.equal(catalogTypeSuggestion('dark princess').icon, 'fa-crown');
assert.equal(catalogTypeSuggestion('asia suhi').icon, 'fa-torii-gate');

const types = [{ id: 'sport', label: 'Спортивное' }, { id: 'x1', label: 'Party' }, { id: 'other', label: 'Другое' }];
assert.equal(catalogResolveType('sport', types).existing.id, 'sport');
assert.equal(catalogResolveType('party', types).existing.id, 'x1');
assert.equal(catalogResolveType('winter', types).existing, null);

assert.equal(catalogOutfitName('Main color: Brown. Outfit: Oversized brown hoodie with a large print, worn over a skirt.'), 'Oversized brown hoodie');
assert.equal(catalogOutfitName('Main color: Red. Outfit: A strapless red satin mini dress, paired with heels.'), 'Strapless red satin mini dress');
assert.equal(catalogOutfitName('Main color: Ivory. Dress: Off-the-shoulder corseted gown with draping.'), 'Off-the-shoulder corseted gown');
assert.equal(catalogOutfitName('The outfit consists of a dark chocolate-brown cropped lace-up blouse made from sheer fabric.'), 'Dark chocolate-brown cropped lace-up blouse');
assert.equal(catalogOutfitName('Main color: Violet. Dress: A short, plunging velvet dress.'), 'Short plunging velvet dress');
assert.equal(catalogOutfitName('', 'summer'), 'summer');


const data = {
    chars: [{ id: 'ch1', name: 'Nielle', img: 'images/ch1.jpg' }, { id: 'ch2', name: 'Zion', img: '' }, { id: 'ch3', name: 'Empty' }],
    cats: [{ id: 'c1', name: 'Nielle sport', char: 'ch1' }, { id: 'c2', name: 'Canon', char: 'ch2' }],
    items: [
        { id: 'i1', cat: 'c1', desc: 'Main color: Grey. Outfit: Grey track jacket with stripes.', img: 'images/i1.jpg', fav: true },
        { id: 'i2', cat: 'c2', desc: 'Outfit: Black leather jacket, jeans.', img: 'images/i2.jpg' },
        { id: 'i3', cat: 'c2', desc: 'no image', img: '' },
    ],
};
const parsed = parseCatalogData(data, 'https://site.io/w/');
assert.equal(parsed.outfits.length, 2);
assert.deepEqual(parsed.chars.map(c => c.name), ['Nielle', 'Zion']);
assert.equal(parsed.chars[0].img, 'https://site.io/w/images/ch1.jpg');
assert.deepEqual(parsed.keys, ['sport', 'Canon']);
assert.equal(parsed.outfits[0].img, 'https://site.io/w/images/i1.jpg');
assert.equal(parsed.outfits[0].name, 'Grey track jacket');
assert.equal(filterCatalog(parsed.outfits, { charId: 'ch2' }).length, 1);
assert.equal(filterCatalog(parsed.outfits, { key: 'sport' })[0].id, 'i1');
assert.equal(filterCatalog(parsed.outfits, { favOnly: true }).length, 1);
assert.equal(filterCatalog(parsed.outfits, { charId: 'ch1', key: 'Canon' }).length, 0);

const shelved = parseCatalogData({
    chars: data.chars,
    cats: [{ id: 'c1', name: 'Alt', char: 'ch1', img: 'images/c1.jpg', subs: [{ id: 't1', name: 'Рок' }, { id: 't2', name: 'Гранж' }] }, { id: 'c2', name: 'Canon', char: 'ch2' }, { id: 'c3', name: 'Пусто', char: 'ch2' }],
    items: [
        { id: 'i1', cat: 'c1', sub: 't1', desc: 'Outfit: Red leather jacket.', img: 'images/i1.jpg' },
        { id: 'i2', cat: 'c1', sub: 't2', desc: 'Outfit: Plaid shirt.', img: 'images/i2.jpg' },
        { id: 'i3', cat: 'c2', desc: 'Outfit: Red coat.', img: 'images/i3.jpg' },
    ],
}, 'https://a.io/w/', { key: 'a', label: 'A' });
assert.deepEqual(shelved.shelves.map(s => [s.id, s.name, s.charId, s.img, s.subs.length]), [
    ['a:c1', 'Alt', 'a:ch1', 'https://a.io/w/images/c1.jpg', 2],
    ['a:c2', 'Canon', 'a:ch2', 'https://a.io/w/images/i3.jpg', 0],
], 'empty shelves are skipped, a shelf without a cover shows its first outfit');
const ids = filters => filterCatalog(shelved.outfits, filters).map(o => o.id);
assert.deepEqual(ids({ catId: 'a:c1' }), ['i1', 'i2']);
assert.deepEqual(ids({ catId: 'a:c1', subId: 't2' }), ['i2']);
assert.deepEqual(ids({ query: 'RED' }), ['i1', 'i3']);
assert.deepEqual(ids({ query: 'eather' }), [], 'words match from their start');
assert.deepEqual(ids({ query: 'рок red' }), ['i1'], 'search covers sub-shelf names');

const other = {
    chars: [{ id: 'ch1', name: 'Лилит', img: 'images/ch1.jpg' }],
    cats: [{ id: 'c9', name: 'casual', char: 'ch1' }],
    items: [{ id: 'i9', cat: 'c9', desc: 'Dress: Fitted black ribbed dress.', img: 'images/i9.jpg' }],
};
const a = parseCatalogData(data, 'https://a.io/w/', { key: 'a', label: 'A' });
const b = parseCatalogData(other, 'https://b.io/w/', { key: 'b', label: 'B' });
const merged = mergeCatalogs([a, b]);
assert.deepEqual(merged.chars.map(c => c.id), ['a:ch1', 'a:ch2', 'b:ch1'], 'same raw char ids stay distinct per site');
assert.deepEqual(merged.keys, ['sport', 'Canon', 'casual']);
assert.equal(merged.outfits.length, 3);
assert.equal(filterCatalog(merged.outfits, { source: 'b' })[0].sourceLabel, 'B');
assert.equal(filterCatalog(merged.outfits, { charId: 'b:ch1' })[0].id, 'i9');
assert.equal(filterCatalog(merged.outfits, { source: 'a', key: 'casual' }).length, 0);

const hairDesc = 'Dress: Red gown. Hairstyle: Long wavy hair with bangs.';
assert.equal(parseCatalogData({ chars: [], cats: [], items: [{ id: 'h1', cat: '', desc: hairDesc, img: 'a.jpg' }] }, 'https://x/')
    .outfits[0].desc, hairDesc, 'hairstyle stays in catalog descriptions');

// smokimioki format: wardrobe.json is an item array, characters live in characters.json.
const listFormat = normalizeCatalogData([
    { id: 'mv1', name: 'Костюм', char: 'cm1', cat: 'Old Money', note: 'Ivory cape blouse and trousers.', images: ['img/mv1-a.webp', 'img/mv1-b.webp'] },
    { id: 'mv2', name: '', char: 'gone', cat: 'Old Money', note: 'Outfit: Black slip dress.', images: [] },
    { id: 'mv3', char: 'cm1', cat: 'Обувь', note: 'Heels.', images: ['img/mv3.webp'] },
], { characters: [{ id: 'cm1', name: 'Смокши', cover: 'img/cm1.webp' }], cats: ['Old Money'] });
const smokiParsed = parseCatalogData(listFormat, 'https://smokimioki.github.io/wardrobe/', { key: 's', label: 'smokimioki' });
assert.deepEqual(smokiParsed.chars.map(c => [c.id, c.name, c.img]), [['s:cm1', 'Смокши', 'https://smokimioki.github.io/wardrobe/img/cm1.webp']]);
assert.deepEqual(smokiParsed.outfits.map(o => [o.id, o.name, o.key, o.charName]), [['mv1', 'Костюм', 'Old Money', 'Смокши'], ['mv3', 'Heels', 'Обувь', 'Смокши']]);
assert.equal(smokiParsed.outfits[0].img, 'https://smokimioki.github.io/wardrobe/img/mv1-a.webp');
assert.equal(smokiParsed.outfits[0].desc, 'Ivory cape blouse and trousers.');
assert.deepEqual(normalizeCatalogData([{ id: 'x', char: 'c', cat: 'A', note: '', images: ['i.webp'] }]).chars, [], 'characters.json is optional');
assert.equal(normalizeCatalogData(data), data, 'object format passes through');

console.log('wardrobe-catalog: PASS');

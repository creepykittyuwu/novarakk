// Private GitHub catalogs: address parsing and key handling. No network.
// Run: node tests/wardrobe-private.mjs
import assert from 'node:assert/strict';
import { privateRepo, privatePage, setPrivateKey, getPrivateKey, catalogFetch } from '../src/wardrobePrivate.js';
import { catalogUrls, catalogSources, parseCatalogData } from '../src/wardrobeCatalog.js';

const site = 'https://api.github.com/repos/owner/repo/contents/';
for (const text of ['github://Owner/Repo', 'github.com/owner/repo', 'https://github.com/owner/repo/', 'https://github.com/owner/repo.git', site, site + 'images/a.jpg']) {
    assert.equal(privateRepo(text), 'owner/repo', text);
}
for (const text of ['', 'https://owner.github.io/repo/', 'https://api.github.com.evil.io/repos/owner/repo/contents/', 'https://evil.io/github.com/owner/repo', 'http://api.github.com/repos/owner/repo/contents/', 'github://../x']) {
    assert.equal(privateRepo(text), '', text);
}
assert.deepEqual(catalogUrls('github.com/owner/repo'), { site, data: site + 'wardrobe.json' });
assert.equal(catalogSources('github://owner/repo')[0].label, '🔒 repo');
assert.equal(privatePage(site), 'https://github.com/owner/repo');
assert.equal(parseCatalogData({ items: [{ id: 1, img: 'images/a.jpg' }] }, site).outfits[0].img, site + 'images/a.jpg');

const calls = [];
globalThis.fetch = async (url, options = {}) => { calls.push({ url, auth: options.headers?.Authorization || '' }); return { ok: true, status: 200 }; };
await assert.rejects(catalogFetch(site + 'wardrobe.json'), /нужен ключ/);
setPrivateKey('owner/repo', ' secret ');
assert.equal(getPrivateKey('owner/repo'), 'secret');
await catalogFetch(site + 'wardrobe.json');
await catalogFetch('https://owner.github.io/repo/wardrobe.json');
await assert.rejects(catalogFetch('https://api.github.com/repos/other/repo/contents/x'), /нужен ключ/);
assert.deepEqual(calls.map(c => c.auth), ['Bearer secret', '']);
setPrivateKey('owner/repo', '');
assert.equal(getPrivateKey('owner/repo'), '');
console.log('wardrobe-private: PASS');

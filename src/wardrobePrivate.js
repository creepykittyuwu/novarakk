/**
 * Закрытые гардеробы: каталог из приватного репозитория GitHub.
 * Ключ (fine-grained token, Contents: Read-only) живёт только в localStorage этого браузера:
 * он не попадает в настройки SillyTavern, в адреса и в кэш каталога
 * и отправляется лишь на api.github.com, в тот репозиторий, для которого введён.
 */

const KEY_PREFIX = 'sw_private_key_v1:';
const API = 'https://api.github.com/repos/';
const MAX_LOADS = 6;
const MAX_BLOBS = 240;

const memoryKeys = new Map();
const blobs = new Map();
const loading = new Map();
const waiting = [];
let active = 0;

/** github://владелец/репо, github.com/владелец/репо или адрес API → «владелец/репо», иначе ''. */
export function privateRepo(value) {
    const text = String(value || '').trim();
    const match = /^github:\/\/([\w.-]+)\/([\w.-]+)\/?$/i.exec(text)
        || /^(?:https?:\/\/)?(?:www\.)?github\.com\/([\w.-]+)\/([\w.-]+?)(?:\.git)?(?:\/(?:tree\/.*)?)?$/i.exec(text)
        || /^https:\/\/api\.github\.com\/repos\/([\w.-]+)\/([\w.-]+)\/contents(?:\/|$)/i.exec(text);
    if (!match || [match[1], match[2]].some(part => /^\.+$/.test(part))) return '';
    return `${match[1]}/${match[2]}`.toLowerCase();
}

export function privateSite(repo) {
    return `${API}${repo}/contents/`;
}

export function privatePage(site) {
    const repo = privateRepo(site);
    return repo ? `https://github.com/${repo}` : site;
}

export function getPrivateKey(repo) {
    if (memoryKeys.has(repo)) return memoryKeys.get(repo);
    try { return localStorage.getItem(KEY_PREFIX + repo) || ''; } catch { return ''; }
}

/** Пустое значение удаляет ключ. Возвращает false, если браузер не дал его запомнить. */
export function setPrivateKey(repo, value) {
    const key = String(value || '').trim();
    for (const url of [...blobs.keys()]) if (privateRepo(url) === repo) blobs.delete(url);
    if (key) memoryKeys.set(repo, key); else memoryKeys.delete(repo);
    try {
        if (key) localStorage.setItem(KEY_PREFIX + repo, key);
        else localStorage.removeItem(KEY_PREFIX + repo);
        return true;
    } catch {
        return false;
    }
}

function explain(status) {
    if (status === 401) return 'ключ неверный или истёк';
    if (status === 403 || status === 429) return 'GitHub не пустил: нет прав или исчерпан лимит запросов, попробуй позже';
    if (status === 404) return 'не найдено: проверь адрес репозитория и права ключа (Contents: Read-only)';
    return `HTTP ${status}`;
}

/** Обычные адреса идут через fetch как раньше; ключ получает только закрытый репозиторий. */
export async function catalogFetch(url, options = {}) {
    const repo = privateRepo(url);
    if (!repo) return fetch(url, options);
    const key = getPrivateKey(repo);
    if (!key) throw new Error(`нужен ключ для ${repo} (быстрые настройки гардероба)`);
    const response = await fetch(url, {
        ...options,
        headers: { ...options.headers, Authorization: `Bearer ${key}`, Accept: 'application/vnd.github.raw+json' },
        cache: 'no-store',
        referrerPolicy: 'no-referrer',
    });
    if (!response.ok && response.status !== 304) throw new Error(explain(response.status));
    return response;
}

async function slot(task) {
    if (active >= MAX_LOADS) await new Promise(resolve => waiting.push(resolve));
    active++;
    try { return await task(); } finally { active--; waiting.shift()?.(); }
}

export async function catalogImageBlob(url) {
    if (!privateRepo(url)) {
        const response = await fetch(url, { cache: 'force-cache' });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return response.blob();
    }
    if (blobs.has(url)) return blobs.get(url);
    if (!loading.has(url)) {
        loading.set(url, slot(async () => {
            const raw = await (await catalogFetch(url)).blob();
            const ext = /\.(\w+)(?:$|\?)/.exec(url)?.[1]?.toLowerCase() || 'jpeg';
            const blob = new Blob([raw], { type: `image/${ext === 'jpg' ? 'jpeg' : ext}` });
            blobs.set(url, blob);
            while (blobs.size > MAX_BLOBS) blobs.delete(blobs.keys().next().value);
            return blob;
        }).finally(() => loading.delete(url)));
    }
    return loading.get(url);
}

/** Атрибут картинки: закрытые грузит showPrivateImages, потому что <img> не умеет передавать ключ. */
export function catalogImageAttr(url, esc) {
    return `${privateRepo(url) ? 'data-sw-private' : 'src'}="${esc(url)}"`;
}

async function show(img) {
    try {
        const blob = await catalogImageBlob(img.dataset.swPrivate);
        if (!img.isConnected) return;
        const url = URL.createObjectURL(blob);
        const release = () => URL.revokeObjectURL(url);
        img.addEventListener('load', release, { once: true });
        img.addEventListener('error', release, { once: true });
        img.src = url;
    } catch (error) {
        img.title = String(error.message || error);
    }
}

let observer = null;
export function showPrivateImages(root) {
    if (!observer && typeof IntersectionObserver === 'function') {
        observer = new IntersectionObserver(entries => {
            for (const entry of entries) {
                if (!entry.isIntersecting) continue;
                observer.unobserve(entry.target);
                show(entry.target);
            }
        }, { rootMargin: '300px' });
    }
    for (const img of root.querySelectorAll('img[data-sw-private]:not([data-sw-bound])')) {
        img.dataset.swBound = '1';
        if (observer) observer.observe(img); else show(img);
    }
}

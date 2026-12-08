const htmlTags = new Set(('a abbr b blockquote br caption code dd del details div dl dt em figcaption figure h1 h2 h3 h4 ' +
    'h5 h6 hr i li mark ol p pre s small span strike strong sub summary sup table tbody td th thead tr u ul').split(' '));
const discardTags = new Set(['script', 'style', 'noscript', 'template', 'iframe', 'object', 'svg', 'math']);
const allowedStyles = new Set(['color', 'background-color', 'font-size', 'font-weight', 'font-style', 'text-align', 'text-decoration', 'vertical-align', 'display']);
const imageHosts = new Set(['i.imgur.com', 'storage.googleapis.com']);

export function element(tag, className = '', text = '') {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    return node;
}

export function route(parameters = {}) {
    const query = new URLSearchParams(parameters).toString();
    return './' + (query ? '?' + query : '');
}

function urlFor(input) {
    if (typeof input !== 'string' || /[\u0000-\u001f]/.test(input)) return null;
    try {
        const url = new URL(input, 'https://www.nemuwiki.com/');
        return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password ? url : null;
    } catch {
        return null;
    }
}

function safeHref(input) {
    if (input?.startsWith('#')) return input;
    const url = urlFor(input);
    if (!url) return null;
    if (['nemuwiki.com', 'www.nemuwiki.com'].includes(url.hostname) &&
        ['/', '/index', '/index.html', '/wiki', '/wiki/', '/next/'].includes(url.pathname) &&
        ['post', 'keyword'].some(field => url.searchParams.has(field))) {
        return route(Object.fromEntries(url.searchParams)) + url.hash;
    }
    return url.href;
}

export function image(input) {
    let url = urlFor(input);
    if (url?.hostname === 'www.nemuwiki.com' && typeof input === 'string' && !input.startsWith('/') && !input.includes(':')) {
        url = urlFor('https://storage.googleapis.com/nemuwiki-f3a72.appspot.com/' + input);
    }
    if (['imgur.com', 'www.imgur.com'].includes(url?.hostname) && /^\/[a-zA-Z0-9]+(?:\.\w+)?$/.test(url.pathname)) {
        url = urlFor('https://i.imgur.com' + url.pathname + (url.pathname.includes('.') ? '' : '.png'));
    }
    if (url?.protocol === 'http:' && imageHosts.has(url.host)) url.protocol = 'https:';
    const managed = url?.origin === 'https://xnbsnrqffaseonxzwwfv.supabase.co' &&
        /^\/storage\/v1\/object\/public\/wiki-media\/[a-f0-9]{64}\.(png|jpg|gif|webp|avif)$/.test(url.pathname);
    if (url?.protocol !== 'https:' || (!managed && !imageHosts.has(url.host))) return null;
    const node = element('img');
    node.src = url.href;
    node.alt = '문서 이미지';
    node.loading = 'lazy';
    node.referrerPolicy = 'no-referrer';
    return node;
}

export function galleryImage(input, onUnavailable) {
    const node = image(input);
    if (!node) return null;
    const url = new URL(node.src);
    const original = node.src;
    if (url.hostname === 'i.imgur.com' && /\.(jpe?g|webp|gif)$/i.test(url.pathname)) {
        url.pathname = url.pathname.replace(/\.(\w+)$/, 'm.$1');
        node.src = url.href;
    }
    node.addEventListener('error', () => {
        if (node.src !== original) node.src = original;
        else onUnavailable(node);
    });
    return node;
}

export function inlineThumbnail(contents) {
    const imageIn = html => {
        if (typeof html !== 'string') return null;
        const markup = html.match(/\[image:([^\[\]]+)\]/i)?.[1]?.trim();
        if (markup) return markup;
        const parsed = document.createElement('template');
        parsed.innerHTML = html;
        return parsed.content.querySelector('img[src]')?.getAttribute('src');
    };
    let thumbnail;
    for (const block of Array.isArray(contents) ? contents : []) {
        const {type, value} = block ?? {};
        if (type === 'image' && !value?.hidden && (!thumbnail || value?.isThumb)) thumbnail = value?.src ?? value;
        if (type === 'textbox' && !thumbnail) thumbnail = imageIn(value?.text ?? value);
        if (type === 'table' && !thumbnail && Array.isArray(value?.cells)) {
            for (const cell of value.cells) {
                thumbnail = imageIn(cell?.value ?? cell);
                if (thumbnail) break;
            }
        }
    }
    return thumbnail;
}

function safeStyles(node, declaration) {
    for (const assignment of (declaration ?? '').split(';')) {
        const split = assignment.indexOf(':');
        const key = assignment.slice(0, split).trim().toLowerCase();
        const value = assignment.slice(split + 1).trim();
        if (split > 0 && allowedStyles.has(key) && /^[\w\s.,#%()-]+$/.test(value) &&
            !/(url|var|attr|expression|calc)\s*\(/i.test(value) && CSS.supports(key, value)) {
            node.style.setProperty(key, value);
        }
    }
}

const inlinePattern = /\[(image|link|video):([^\[\]]+)\]|\[\*(\S+?)\s([^\[\]]+)\]|%\{([^{}]+)\}([^%]+)%/gi;

export class DocumentView {
    constructor() {
        this.notes = [];
    }

    plain(value) {
        const template = document.createElement('template');
        template.innerHTML = String(value ?? '').replace(/<br\s*\/?>/gi, '\n');
        return template.content.textContent;
    }

    rich(value) {
        const template = document.createElement('template');
        template.innerHTML = typeof value === 'string' ? value : '';
        const fragment = document.createDocumentFragment();
        this.copyNodes(template.content, fragment);
        return fragment;
    }

    copyNodes(source, target, depth = 0) {
        if (depth > 40) return;
        for (const child of source.childNodes) {
            if (child.nodeType === Node.TEXT_NODE) {
                this.markup(child.textContent, target);
                continue;
            }
            const tag = child.localName;
            if (!tag || discardTags.has(tag)) continue;
            if (tag === 'img') {
                const node = image(child.getAttribute('src'));
                if (node) {
                    node.alt = child.getAttribute('alt') ?? node.alt;
                    target.append(node);
                }
                continue;
            }
            if (!htmlTags.has(tag)) {
                this.copyNodes(child, target, depth + 1);
                continue;
            }
            const node = element(tag);
            if (tag === 'a') {
                const href = safeHref(child.getAttribute('href'));
                if (href) {
                    node.href = href;
                    node.rel = 'noopener noreferrer';
                    if (child.classList.contains('link')) node.classList.add('link');
                    if (child.getAttribute('target') === '_blank') node.target = '_blank';
                }
            }
            for (const attr of ['colspan', 'rowspan']) {
                const value = child.getAttribute(attr);
                if (['td', 'th'].includes(tag) && /^[1-9]\d?$/.test(value ?? '')) node.setAttribute(attr, value);
            }
            safeStyles(node, child.getAttribute('style'));
            this.copyNodes(child, node, depth + 1);
            target.append(node);
        }
    }

    markup(value, container) {
        let cursor = 0;
        for (const match of value.matchAll(inlinePattern)) {
            container.append(value.slice(cursor, match.index));
            const [, type, message, note, description, style, styledText] = match;
            let node;
            switch (type?.toLowerCase()) {
                case 'image': node = image(message.trim()); break;
                case 'video': node = this.video(message.trim()); break;
                case 'link': {
                    const [address, ...label] = message.split(';');
                    const source = address.trim();
                    const href = safeHref(/^[\w.-]+\.[a-z]{2,}(?::\d+)?(?:[/?#]|$)/i.test(source) ? 'https://' + source : source);
                    if (href) {
                        node = element('a', 'link', label.join(';').trim() || '링크');
                        node.href = href;
                        node.target = '_blank';
                        node.rel = 'noopener noreferrer';
                    }
                    break;
                }
            }
            if (note) {
                const index = this.notes.push({note, description});
                node = element('a');
                node.append(element('sup', '', '[' + note + ']'));
                node.id = 'annotation-ref-' + index;
                node.href = '#annotation-' + index;
                node.title = description;
            } else if (style) {
                node = element('span');
                this.markup(styledText, node);
                safeStyles(node, style);
            }
            container.append(node ?? match[0]);
            cursor = match.index + match[0].length;
        }
        container.append(value.slice(cursor));
    }

    video(address, start = 0) {
        let videoId = address;
        const url = urlFor(address);
        if (url?.hostname === 'youtu.be') videoId = url.pathname.slice(1);
        if (['www.youtube.com', 'youtube.com', 'm.youtube.com'].includes(url?.hostname)) {
            videoId = url.searchParams.get('v') ?? url.pathname.split('/').at(-1);
        }
        if (!/^[\w-]{11}$/.test(videoId ?? '')) return null;
        const frame = element('iframe', 'wiki-video');
        frame.src = 'https://www.youtube.com/embed/' + videoId + (Number(start) > 0 ? '?start=' + Number(start) : '');
        frame.title = 'YouTube 동영상';
        frame.loading = 'lazy';
        frame.allowFullscreen = true;
        return frame;
    }

    table(value) {
        const wrapper = element('div', 'content table');
        const table = element('n-table');
        table.setAttribute('role', 'table');
        const body = element('div', 'n-tbody');
        const columns = value?.header?.length;
        if (!Array.isArray(value?.cells) || !Number.isInteger(columns) || columns < 1) return wrapper;
        const widths = value.header.map(width => Math.max(1, Number.parseFloat(width) || 20));
        const outerWidth = Number(value.outerLineWidth ?? 1);
        const color = input => typeof input === 'string' && /^[\w\s.,#%()-]+$/.test(input) &&
            !/\b(var|attr|url)\s*\(/i.test(input) && CSS.supports('color', input) ? input : '#cccccc';
        table.style.width = widths.reduce((total, width) => total + width, 0) * 10 + 'px';
        table.style.setProperty('--columns', widths.map(width => width + 'fr').join(' '));
        table.style.setProperty('--rowcount', Math.ceil(value.cells.length / columns));
        table.style.setProperty('--outer-line-width', (Number.isFinite(outerWidth) ? Math.max(0, outerWidth) : 1) + 'px');
        table.style.setProperty('--outer-line-color', color(value.outerLineColor));
        table.style.setProperty('--inner-line-color', color(value.innerLineColor));
        table.classList.toggle('full-width', Boolean(value.isFullWidth));
        if (['left', 'right', 'center'].includes(value.align)) table.dataset.align = value.align;
        if (value.fit !== undefined) table.dataset.fit = String(value.fit);
        for (let index = 0; index < value.cells.length; index += columns) {
            const row = element('div', 'wiki-table-row');
            row.setAttribute('role', 'row');
            for (const [offset, cell] of value.cells.slice(index, index + columns).entries()) {
                const content = typeof cell === 'string' ? cell : cell?.value;
                const td = element('div', 'n-td');
                td.setAttribute('role', 'cell');
                td.dataset.fitToCell = String(Boolean(cell?.fittocell));
                const cellColor = value.cellColors?.[index + offset] ?? cell?.color;
                if (typeof cellColor === 'string') safeStyles(td, 'background-color:' + cellColor);
                const source = typeof content === 'string' ? content : '';
                const colspan = Math.min(columns - offset, Number(source.match(/\[colspan:(\d+)\]/i)?.[1]) || 1);
                const rowIndex = index / columns + 1;
                const rowspan = Math.min(Math.ceil(value.cells.length / columns) - rowIndex + 1, Number(source.match(/\[rowspan:(\d+)\]/i)?.[1]) || 1);
                td.style.gridArea = [rowIndex, offset + 1, rowIndex + rowspan, offset + 1 + colspan].join(' / ');
                if (colspan > 1 || rowspan > 1) td.style.zIndex = 1;
                td.append(this.rich(source.replace(/\[(colspan|rowspan):\d+\]/gi, '')));
                row.append(td);
            }
            body.append(row);
        }
        table.append(body);
        wrapper.append(table);
        return wrapper;
    }

    headings(blocks) {
        const counters = [0, 0, 0, 0, 0, 0];
        return new Map(blocks.flatMap((block, index) => {
            if (block?.type !== 'title') return [];
            const depth = Math.max(1, Math.min(6, Number(block.value?.depth) || 1));
            counters[depth - 1]++;
            counters.fill(0, depth);
            const number = counters.slice(0, depth).filter(Boolean).join('.') + '.';
            return [[index, {depth, number, id: 'section-' + index, title: this.plain(block.value?.text ?? block.value)}]];
        }));
    }

    outline(headings) {
        const box = element('div', 'content summury wiki-outline');
        box.id = 'summury';
        box.setAttribute('aria-label', '목차');
        const list = element('ol');
        for (const heading of headings.values()) {
            const li = element('li');
            li.style.paddingInlineStart = (heading.depth - 1) * 1.15 + 'em';
            const link = element('a', '', heading.number + ' ' + heading.title);
            link.href = '#' + heading.id;
            link.addEventListener('click', () => {
                const target = document.getElementById(heading.id);
                for (let parent = target?.parentElement; parent; parent = parent.parentElement) {
                    const toggle = parent.previousElementSibling?.querySelector('.wiki-heading-toggle');
                    if (parent.hidden && toggle) toggle.click();
                }
            });
            li.append(link);
            list.append(li);
        }
        box.append(list);
        return box;
    }

    render(contents) {
        const blocks = Array.isArray(contents) ? contents : [];
        const outline = this.headings(blocks);
        const fragment = document.createDocumentFragment();
        const sections = [{depth: 0, body: fragment}];
        this.notes = [];
        for (const [index, block] of blocks.entries()) {
            const {type, value} = block ?? {};
            if (type === 'title') {
                const info = outline.get(index);
                while (sections.at(-1).depth >= info.depth) sections.pop();
                const heading = element('h' + Math.min(info.depth + 1, 6), 'content title');
                heading.id = info.id;
                const legacyAnchor = element('span');
                legacyAnchor.id = '_' + info.number.replace(/\./g, '_');
                heading.append(legacyAnchor);
                heading.append(element('span', 'wiki-heading-marker', info.number));
                const toggle = element('button', 'wiki-heading-toggle', info.title);
                toggle.type = 'button';
                toggle.setAttribute('aria-expanded', 'true');
                heading.append(toggle);
                const body = element('div');
                toggle.addEventListener('click', () => {
                    body.hidden = !body.hidden;
                    heading.classList.toggle('fold', body.hidden);
                    toggle.setAttribute('aria-expanded', String(!body.hidden));
                });
                sections.at(-1).body.append(heading, body);
                sections.push({depth: info.depth, body});
                continue;
            }
            let node;
            switch (type) {
                case 'textbox':
                    node = element('div', 'content textbox');
                    safeStyles(node, value?.style);
                    node.append(this.rich(value?.text ?? value));
                    break;
                case 'summury':
                    if (outline.size) node = this.outline(outline);
                    break;
                case 'seperator': node = element('hr', 'content seperator'); break;
                case 'image': {
                    const picture = image(value?.src ?? value);
                    if (!picture || value?.hidden) break;
                    node = element('figure', 'wiki-image content image');
                    safeStyles(node, 'text-align:' + (value?.align ?? 'center'));
                    if (Number(value?.width) > 0) picture.width = Number(value.width);
                    node.append(picture);
                    break;
                }
                case 'youtube': node = this.video(value?.link ?? value, value?.start); break;
                case 'table': node = this.table(value); break;
            }
            if (node) sections.at(-1).body.append(node);
        }
        if (this.notes.length) {
            const list = element('ol', 'wiki-notes');
            for (const [index, {note, description}] of this.notes.entries()) {
                const li = element('li', '', description + ' ');
                li.id = 'annotation-' + (index + 1);
                const link = element('a', '', '[' + note + ']');
                link.href = '#annotation-ref-' + (index + 1);
                li.append(link);
                list.append(li);
            }
            fragment.append(list);
        }
        return fragment;
    }
}

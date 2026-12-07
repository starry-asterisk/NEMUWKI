const htmlTags = new Set(('a abbr b blockquote br caption code dd del details div dl dt em figcaption figure h1 h2 h3 h4 ' +
    'h5 h6 hr i li mark ol p pre s small span strike strong sub summary sup table tbody td th thead tr u ul').split(' '));
const discardTags = new Set(['script', 'style', 'noscript', 'template', 'iframe', 'object', 'svg', 'math']);
const allowedStyles = new Set(['color', 'background-color', 'font-size', 'font-weight', 'font-style', 'text-align', 'text-decoration', 'vertical-align']);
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
    if (url?.hostname === 'imgur.com' && /^\/[a-zA-Z0-9]+$/.test(url.pathname)) {
        url = urlFor('https://i.imgur.com' + url.pathname + '.png');
    }
    if (url?.protocol !== 'https:' || !imageHosts.has(url.host)) return null;
    const node = element('img');
    node.src = url.href;
    node.alt = '문서 이미지';
    node.loading = 'lazy';
    node.referrerPolicy = 'no-referrer';
    return node;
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
                    const href = safeHref(address.trim());
                    if (href) {
                        node = element('a', '', label.join(';').trim() || address);
                        node.href = href;
                        node.rel = 'noopener noreferrer';
                    }
                    break;
                }
            }
            if (note) {
                const index = this.notes.push({note, description});
                node = element('a', '', '[' + note + ']');
                node.id = 'annotation-ref-' + index;
                node.href = '#annotation-' + index;
                node.title = description;
            } else if (style) {
                node = element('span', '', styledText);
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
        const wrapper = element('div', 'wiki-table');
        const table = element('table');
        const columns = value?.header?.length;
        if (!Array.isArray(value?.cells) || !Number.isInteger(columns) || columns < 1) return wrapper;
        if (value.isFullWidth) table.style.width = '100%';
        for (let index = 0; index < value.cells.length; index += columns) {
            const row = table.insertRow();
            for (const [offset, cell] of value.cells.slice(index, index + columns).entries()) {
                const content = typeof cell === 'string' ? cell : cell?.value;
                const td = row.insertCell();
                const color = cell?.color ?? value.cellColors?.[index + offset];
                if (typeof color === 'string') safeStyles(td, 'background-color:' + color);
                const source = typeof content === 'string' ? content : '';
                td.colSpan = Math.min(columns, Number(source.match(/\[colspan:(\d+)\]/i)?.[1]) || 1);
                td.rowSpan = Math.min(100, Number(source.match(/\[rowspan:(\d+)\]/i)?.[1]) || 1);
                td.append(this.rich(source.replace(/\[(colspan|rowspan):\d+\]/gi, '')));
            }
        }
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

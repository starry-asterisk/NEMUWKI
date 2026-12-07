export class WikiDocumentView {
    plain(value) {
        if (typeof value !== 'string') return '';
        const template = document.createElement('template');
        template.innerHTML = value.replace(/<br\s*\/?>|<\/(?:p|div)>/gi, '\n');
        for (const item of template.content.querySelectorAll('script, style, template, noscript')) item.remove();
        return template.content.textContent.trim();
    }

    render(blocks, destination) {
        destination.replaceChildren();
        for (const block of Array.isArray(blocks) ? blocks : []) {
            const node = this.block(block);
            if (node) destination.append(node);
        }
        if (!destination.hasChildNodes()) {
            const empty = document.createElement('p');
            empty.textContent = '표시할 본문이 없습니다.';
            destination.append(empty);
        }
    }

    block(block) {
        if (!block || typeof block !== 'object') return null;
        const { type, value } = block;
        if (type === 'image') return this.image(typeof value === 'string' ? { src: value } : value);
        if (type === 'table') return this.table(value);
        if (type === 'seperator') return document.createElement('hr');
        if (type === 'youtube') {
            const link = URL.parse(value?.link);
            if (!link || !['www.youtube.com', 'youtube.com', 'youtu.be'].includes(link.hostname) || link.protocol !== 'https:') return null;
            const anchor = document.createElement('a');
            anchor.href = link.href;
            anchor.textContent = 'YouTube에서 영상 보기';
            return anchor;
        }
        if (type !== 'title' && type !== 'textbox') return null;
        const text = this.plain(typeof value === 'string' ? value : value?.text);
        if (!text) return null;
        const element = document.createElement(type === 'title' ? 'h3' : 'p');
        this.appendText(element, text);
        return element;
    }

    appendText(container, text) {
        if (!text) return;
        const references = /\[(image|link):([^\]\s]+)\]/g;
        let offset = 0;
        for (const match of text.matchAll(references)) {
            container.append(document.createTextNode(text.slice(offset, match.index)));
            const [url, label] = match[2].split(';', 2);
            if (match[1] === 'image') {
                const figure = this.image({ src: url });
                if (figure?.firstChild) container.append(figure.firstChild);
                else container.append(document.createTextNode(match[0]));
            } else {
                const parsed = URL.parse(url.startsWith('//') ? 'https:' + url : url);
                if (parsed?.protocol === 'https:') {
                    const anchor = document.createElement('a');
                    anchor.href = parsed.href;
                    anchor.textContent = label || parsed.hostname;
                    container.append(anchor);
                } else container.append(document.createTextNode(match[0]));
            }
            offset = match.index + match[0].length;
        }
        container.append(document.createTextNode(text.slice(offset)));
    }

    image(value) {
        if (!value?.src || typeof value.src !== 'string' || value.hidden) return null;
        let url = URL.parse(value.src);
        if (!url && !value.src.includes(':') && !value.src.startsWith('/')) {
            const object = value.src.split('/').map(encodeURIComponent).join('/');
            url = new URL('https://storage.googleapis.com/nemuwiki-f3a72.appspot.com/' + object);
        }
        if (url?.hostname === 'i.imgur.com' && url.protocol === 'http:') url.protocol = 'https:';
        if (url?.protocol !== 'https:' || !(url.hostname === 'i.imgur.com' ||
                (url.hostname === 'storage.googleapis.com' && url.pathname.startsWith('/nemuwiki-f3a72.appspot.com/')))) return null;
        const figure = document.createElement('figure');
        const image = document.createElement('img');
        image.loading = 'lazy';
        image.referrerPolicy = 'no-referrer';
        image.alt = '문서 이미지';
        image.src = url.href;
        image.addEventListener('error', () => { image.alt = '이미지를 불러올 수 없습니다'; }, { once: true });
        figure.append(image);
        return figure;
    }

    table(value) {
        if (!Array.isArray(value?.cells) || !value.cells.length) return null;
        const width = Math.max(1, Array.isArray(value.header) ? value.header.length : 1);
        const wrapper = document.createElement('div');
        wrapper.className = 'table-wrap';
        const body = document.createElement('tbody');
        for (let offset = 0; offset < value.cells.length; offset += width) {
            const row = document.createElement('tr');
            for (const cell of value.cells.slice(offset, offset + width)) {
                const td = document.createElement('td');
                this.appendText(td, this.plain(typeof cell === 'string' ? cell : cell?.value));
                row.append(td);
            }
            body.append(row);
        }
        const table = document.createElement('table');
        table.append(body);
        wrapper.append(table);
        return wrapper;
    }
}

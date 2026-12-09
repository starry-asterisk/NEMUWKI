import {WikiApi} from './wiki-api.js?_v=auth3';
import {DocumentView, element, galleryImage, inlineThumbnail, route} from './document-view.js?_v=7';
import {WikiEditor} from './wiki-editor.js?_v=auth3';

const guideId = 'QFFrhNhkjXqDGnKXdiC8';
const noticeId = 'ec3eLRr3DIkwnTCsezqC';
const dateFormat = new Intl.DateTimeFormat('ko-KR', {dateStyle: 'medium', timeStyle: 'medium', timeZone: 'Asia/Seoul'});
const noticeDate = '2024-03-03';
const get = id => document.getElementById(id);

function link(text, href, className = '') {
    const node = element('a', className, text);
    node.href = href;
    return node;
}

function paragraph(text) {
    return element('p', '', text);
}

class NemuWiki {
    constructor(api, renderer) {
        this.api = api;
        this.renderer = renderer;
        this.recent = this.readRecent();
        this.zoom = 100;
        this.editor = new WikiEditor(renderer, (id, action) => {
            if (action === 'delete') {
                this.recent = this.recent.filter(post => post.id !== id);
                this.storeRecent();
                this.renderRecent();
            }
            this.go(id && action !== 'delete' ? {post: id} : {});
            this.message(action === 'delete' ? '문서를 삭제했습니다.' : '문서를 저장했습니다.');
            this.editor.refreshOwned();
        });
    }

    start() {
        get('search-form').addEventListener('submit', event => {
            event.preventDefault();
            this.go({keyword: get('search').value.trim()});
        });
        get('random-post').addEventListener('click', event => {
            if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
            event.preventDefault();
            this.go({post: 'random'});
        });
        get('search-shortcut').addEventListener('click', event => {
            event.preventDefault();
            get('search').focus();
        });
        get('toggle-aside').addEventListener('click', () => {
            const folded = get('aside').classList.toggle('fold');
            get('toggle-aside').setAttribute('aria-expanded', String(!folded));
        });
        get('zoom-in').addEventListener('click', () => this.setZoom(this.zoom + 10));
        get('zoom-out').addEventListener('click', () => this.setZoom(this.zoom - 10));
        get('share-post').addEventListener('click', () => this.share());
        get('scroll-top').addEventListener('click', () => { get('section').scrollTop = 0; });
        get('scroll-bottom').addEventListener('click', () => { get('section').scrollTop = get('section').scrollHeight; });
        window.addEventListener('popstate', () => this.render());
        this.renderRecent();
        this.render();
        this.restoreSession();
    }

    async restoreSession() {
        if (['127.0.0.1', 'localhost'].includes(location.hostname)) return this.setAccount(false);
        try {
            await import('/js/firebase.js?_v=auth3');
            window.firebase.auth.check(user => {
                this.setAccount(true);
                this.editor.setUser(user);
            }, () => {
                this.setAccount(false);
                this.editor.setUser(null);
            });
        } catch {
            this.setAccount(false);
        }
    }

    setAccount(signedIn = this.signedIn) {
        this.signedIn = signedIn;
        const account = get('account');
        const pending = signedIn === undefined;
        const label = pending ? '로그인 확인 중' : signedIn ? '내 프로필' : '로그인';
        account.className = 'text account-link';
        if (pending) account.removeAttribute('href');
        else account.href = signedIn ? '/profile' : '/login?' + new URLSearchParams({callbackUrl: location.pathname + location.search});
        account.title = label;
        account.textContent = label;
        account.setAttribute('aria-label', label);
    }

    message(text) {
        get('message').textContent = text;
        get('message').hidden = !text;
    }

    go(params) {
        history.pushState(null, '', route(params));
        this.render();
    }

    async render() {
        this.navigation?.abort();
        this.navigation = new AbortController();
        const {signal} = this.navigation;
        const params = new URLSearchParams(location.search);
        const id = params.get('post');
        const keyword = params.get('keyword')?.trim() ?? '';
        const field = params.get('field') ?? '';
        const numericOffset = Number(params.get('offset') ?? '0');
        const offset = Number.isSafeInteger(numericOffset) && numericOffset > 0 && numericOffset <= 2147483647 ? numericOffset : 0;
        this.message('');
        this.setAccount();
        this.editor.setDocument(null);
        get('section').scrollTop = 0;
        get('search').value = keyword;
        get('metadata').replaceChildren();
        get('content').replaceChildren();
        get('article').setAttribute('aria-busy', 'true');
        try {
            if (id === 'random') {
                const posts = await this.allPosts(signal);
                if (!posts.length) throw new Error('No public documents');
                const sample = posts[Math.floor(Math.random() * posts.length)];
                history.replaceState(null, '', route({post: sample.id}));
                await this.post(sample.id, signal);
            } else if (id) {
                await this.post(id, signal);
            } else if (keyword) {
                await this.search(keyword, field, offset, signal);
            } else {
                await this.home(signal);
            }
        } catch {
            if (!signal.aborted) this.message('문서를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.');
        } finally {
            if (!signal.aborted) get('article').setAttribute('aria-busy', 'false');
        }
    }

    async allPosts(signal) {
        const posts = [];
        let offset = 0;
        do {
            const page = await this.api.list('', offset, signal);
            posts.push(...page.posts);
            if (page.nextOffset !== null && page.nextOffset <= offset) throw new Error('Invalid pagination');
            offset = page.nextOffset;
        } while (offset !== null && posts.length < 2500);
        return posts;
    }

    setTitle(title) {
        get('title').textContent = title;
        document.title = title + ' · 네무위키';
    }

    setDate(value) {
        const stamp = new Date(value);
        if (!Number.isFinite(stamp.getTime())) return;
        const time = element('time', '', dateFormat.format(stamp));
        time.dateTime = stamp.toISOString();
        get('metadata').append(time);
    }

    filtered(title, field) {
        return link(title, route({keyword: title, field}), 'tag');
    }

    displayTitle(post) {
        return this.renderer.plain(post.title).trim() || post.id;
    }

    async post(id, signal) {
        this.setTitle('문서를 불러오는 중입니다.');
        const post = await this.api.read(id, signal);
        if (signal.aborted) return;
        if (!post) {
            this.setTitle('문서를 찾을 수 없습니다.');
            return;
        }
        const title = this.displayTitle(post);
        this.setTitle(title);
        get('content').append(this.renderer.render(post.contents));
        this.setDate(Number(post.timestamp?.seconds) * 1000);
        if (post.category) {
            const category = this.filtered(post.category, 'category');
            category.textContent = '카테고리:' + post.category;
            get('metadata').append(category);
        }
        const boards = Array.isArray(post.board_name_arr) ? post.board_name_arr : [post.board_name];
        if (post.board_name) {
            const board = this.filtered(post.board_name, 'board_name_arr');
            board.textContent = '분류:' + (boards.filter(Boolean).join(' > ') || post.board_name);
            get('metadata').append(board);
        }
        if (typeof post.author === 'string' && post.author) {
            get('metadata').append(link('사용자 페이지', '/profile?' + new URLSearchParams({uid: post.author}), 'tag'));
        }
        this.editor.setDocument(post);
        this.recent = [{id: post.id, title}, ...this.recent.filter(item => item.id !== post.id)].slice(0, 10);
        this.storeRecent();
        this.renderRecent();
        if (location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView();
        this.showCategories(boards);
    }

    async search(keyword, field, offset, signal) {
        this.setTitle('검색 결과');
        this.setDate(Date.now());
        const category = field === 'category' ? keyword : '';
        const board = field === 'board_name_arr' || field === 'board_name' ? keyword : '';
        const {posts, nextOffset} = await this.api.search(category || board || keyword === '*' ? '' : keyword, offset, signal, {category, board});
        if (signal.aborted) return;
        const content = get('content');
        content.append(element('h2', '', '전체 문서'));
        const matches = posts.filter(post => (!category || post.category === category) &&
            (!board || post.board_name === board || post.board_name_arr?.includes(board)));
        content.append(matches.length ? this.postList(matches, true) : paragraph('일치하는 문서가 없습니다.'));
        const pages = element('div', 'wiki-pagination');
        const params = {keyword, ...(field && {field})};
        if (offset > 0) pages.append(link('이전', route({...params, offset: Math.max(0, offset - 25)})));
        if (nextOffset !== null) pages.append(link('다음', route({...params, offset: nextOffset})));
        if (pages.childElementCount) content.append(pages);
        this.showCategories(posts.flatMap(post => post.board_name_arr ?? [post.board_name]));
    }

    async home(signal) {
        this.setTitle('네무위키:대문');
        this.setDate(Date.now());
        const notice = element('div', 'content notice flex-vertical');
        const title = element('button', 'notice__title icon icon-bullhorn-variant', '공지사항');
        title.type = 'button';
        title.setAttribute('aria-controls', 'notice-body');
        title.setAttribute('aria-expanded', 'false');
        const date = element('time', 'notice__timestamp', '2024. 3. 3.');
        date.dateTime = noticeDate;
        const body = element('div', 'notice__content');
        body.id = 'notice-body';
        body.inert = true;
        body.append('사이트 코드 전면 정리 + 주석 기능 추가 (2024-03-22)\n\n▼ 이전 업데이트 내역 보기\n',
            link('자세히보기', route({post: noticeId})));
        title.addEventListener('click', () => {
            const open = notice.classList.toggle('open');
            title.setAttribute('aria-expanded', String(open));
            body.inert = !open;
        });
        notice.append(title, date, body);
        const welcome = element('div', 'wiki-welcome');
        const heading = element('h2');
        heading.append(element('span', '', '환영합니다!'), element('br'), element('span', '', '네무위키'), '입니다');
        const warning = paragraph('※ 정확하지 않은 내용이 있을 수있으며');
        warning.append(element('br'), '현실의 인물, 단체, 사건과는 관련이 없습니다');
        welcome.append(heading, warning);
        const guide = element('div', 'wiki-home-links');
        for (const [phrase, label, href] of [['처음이라면', '사용 가이드', route({post: guideId})], ['익숙하다면', '사용자 문서', '/profile']]) {
            const box = element('div', '', phrase);
            box.append(element('br'), link(label, href));
            guide.append(box);
        }
        const destinations = [['전체 문서', '', false], ['대화 문서', '대화', false], ['인물 문서', '인물', true]]
            .map(([title, category, open]) => {
                const details = element('details', 'wiki-group');
                details.open = open;
                const summary = element('summary', 'content title icon', title);
                summary.classList.toggle('fold', !open);
                details.addEventListener('toggle', () => summary.classList.toggle('fold', !details.open));
                details.append(summary);
                return {details, category};
            });
        get('content').append(notice, welcome, guide, ...destinations.map(item => item.details));
        const posts = await this.allPosts(signal);
        if (signal.aborted) return;
        for (const {details, category} of destinations) {
            const entries = category ? posts.filter(post => post.category === category) : posts;
            const rows = category === '인물' ? this.gallery(entries, signal) : this.postList(entries.slice(0, 5), true);
            details.append(entries.length ? rows : paragraph('문서가 없습니다.'));
            if (category === '대화' && entries.length > 5) details.append(link('더 보기', route({keyword: category, field: 'category'})));
            if (!category && entries.length > 5) details.append(link('더 보기', route({keyword: '*'})));
        }
        this.showCategories(posts.flatMap(post => post.board_name_arr ?? [post.board_name]));
    }

    gallery(posts, signal) {
        const group = element('div');
        const grid = element('div', 'content list galery');
        const more = element('button', 'list__footer', '더 보기');
        more.type = 'button';

        let offset = 0;
        const observer = new IntersectionObserver(entries => {
            for (const entry of entries) {
                if (!entry.isIntersecting) continue;
                observer.unobserve(entry.target);
                this.api.read(entry.target.dataset.post, signal).then(post => {
                    if (!signal.aborted && post) this.showGalleryImage(entry.target, inlineThumbnail(post.contents));
                }).catch(() => {});
            }
        }, {rootMargin: '160px'});
        signal.addEventListener('abort', () => observer.disconnect(), {once: true});
        const addPage = () => {
            for (const post of posts.slice(offset, offset + 25)) {
                const title = this.displayTitle(post);
                const card = element('div', 'list__item flex-vertical');
                const picture = link('', route({post: post.id}), 'wiki-gallery-picture');
                picture.setAttribute('aria-label', title);
                picture.dataset.post = post.id;
                picture.append(element('span', 'list__item__alt'));
                const boards = post.board_name_arr?.join(' > ') || post.board_name || '';
                const boardLink = link(boards, route({keyword: post.board_name ?? '', field: 'board_name_arr'}), 'list__item__board_name');
                card.append(picture, boardLink, link(title, route({post: post.id}), 'list__item__title'));
                grid.append(card);
                if (!this.showGalleryImage(picture, post.thumbnail)) observer.observe(picture);
            }
            offset += 25;
            more.hidden = offset >= posts.length;
        };
        more.addEventListener('click', addPage);
        group.append(grid, more);
        addPage();
        return group;
    }

    showGalleryImage(picture, address) {
        const photo = galleryImage(address, failed => failed.replaceWith(element('span', 'list__item__alt')));
        if (!photo) return false;
        photo.alt = '';
        photo.className = 'list__item__img';
        picture.replaceChildren(photo);
        return true;
    }

    postList(posts, withCategory = false) {
        const list = element('ul', 'wiki-links');
        for (const post of posts) {
            const item = element('li');
            item.append(link(this.displayTitle(post), route({post: post.id})));
            if (withCategory && post.category) item.append(' ', this.filtered(post.category, 'category'));
            list.append(item);
        }
        return list;
    }

    showCategories(boards) {
        this.boards = [...new Set([...(this.boards ?? ['전체']), ...boards.filter(value => typeof value === 'string' && value)])].sort((a, b) => a.localeCompare(b, 'ko'));
        get('categories').replaceChildren(...this.boards.map(board => {
            const li = element('li');
            li.append(this.filtered(board, 'board_name_arr'));
            return li;
        }));
        get('category-options').replaceChildren(...['전체', '대화', '인물', '세계관', '공지사항'].map(category => new Option(category, category)));
    }

    readRecent() {
        try {
            const recent = JSON.parse(localStorage.getItem('nemuwiki-next-recent'));
            if (Array.isArray(recent)) return recent.filter(item => typeof item?.id === 'string' && typeof item.title === 'string').slice(0, 10);
        } catch { /* Ignore stale or blocked browser storage. */ }
        return [];
    }

    renderRecent() {
        const posts = this.recent.length ? this.recent : [{id: guideId, title: '문서 작성 가이드'}];
        get('recent-posts').replaceChildren(...this.postList(posts).children);
    }

    storeRecent() {
        try { localStorage.setItem('nemuwiki-next-recent', JSON.stringify(this.recent)); } catch { /* Storage can be blocked. */ }
    }

    setZoom(value) {
        this.zoom = Math.max(70, Math.min(160, value));
        get('content').style.fontSize = this.zoom + '%';
        get('zoom-value').value = this.zoom + '%';
    }

    async share() {
        const params = new URLSearchParams({url: location.href, text: document.title + '\n#NEMUWIKI #네무위키\n'});
        window.open('https://twitter.com/intent/tweet?' + params, '_blank', 'noopener,noreferrer');
    }
}

new NemuWiki(new WikiApi(), new DocumentView()).start();

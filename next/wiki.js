import { localHost, WikiApi } from './wiki-api.js?_v=2';
import { WikiDocumentView } from './document-view.js';
import { WikiEditor } from './wiki-editor.js';

const guideId = 'QFFrhNhkjXqDGnKXdiC8';

class NextWiki {
    constructor(api, renderer) {
        this.api = api;
        this.renderer = renderer;
        this.editor = new WikiEditor(renderer, id => {
            history.pushState(null, '', '?post=' + encodeURIComponent(id));
            this.loadPost(id);
            this.loadList(0);
        });
        this.view = Object.fromEntries([
            'search', 'query', 'list-status', 'documents', 'previous', 'next-page',
            'document', 'title', 'category', 'metadata', 'content', 'document-links',
            'legacy-post', 'copy-link', 'account', 'session'
        ].map(id => [id, document.getElementById(id)]));
        this.query = '';
        this.offset = 0;
        this.nextOffset = null;
        this.currentId = null;
        this.view.search.addEventListener('submit', event => {
            event.preventDefault();
            this.query = this.view.query.value.trim();
            this.loadList(0);
        });
        this.view.previous.addEventListener('click', () => this.loadList(Math.max(0, this.offset - 25)));
        this.view['next-page'].addEventListener('click', () => this.loadList(this.nextOffset));
        this.view.documents.addEventListener('click', event => {
            const anchor = event.target.closest('a[data-id]');
            if (!anchor || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
            event.preventDefault();
            history.pushState(null, '', anchor.href);
            this.loadPost(anchor.dataset.id);
        });
        window.addEventListener('popstate', () => this.loadPost(this.currentAddressId()));
    }

    currentAddressId() {
        return new URLSearchParams(location.search).get('post') || guideId;
    }

    async start() {
        this.restoreSession();
        await Promise.all([this.loadPost(this.currentAddressId()), this.loadList(0)]);
    }

    async restoreSession() {
        if (localHost) {
            this.view.session.textContent = '로컬 API';
            return;
        }
        try {
            await import('/js/firebase.js?_v=2.5.3');
            window.firebase.auth.check(
                user => {
                    this.view.session.textContent = '로그인됨';
                    this.view.account.href = '/profile';
                    this.view.account.textContent = '내 프로필';
                    this.view.account.hidden = false;
                    this.editor.setUser(user);
                },
                () => {
                    this.view.account.href = '/login?' + new URLSearchParams({ callbackUrl: location.pathname + location.search });
                    this.view.account.textContent = '로그인';
                    this.view.account.hidden = false;
                    this.view.session.textContent = '';
                    this.editor.setUser(null);
                }
            );
        } catch {
            this.view.session.textContent = '로그인 상태를 확인하지 못했습니다.';
        }
    }

    async loadList(offset) {
        if (offset === null) return [];
        this.pendingList?.abort();
        const pending = new AbortController();
        this.pendingList = pending;
        this.view['list-status'].textContent = '문서 목록을 불러오는 중입니다.';
        this.view.previous.disabled = true;
        this.view['next-page'].disabled = true;
        try {
            const { posts, nextOffset } = await this.api.list(this.query, offset, pending.signal);
            if (pending.signal.aborted) return [];
            this.offset = offset;
            this.nextOffset = nextOffset;
            this.view.previous.disabled = offset === 0;
            this.view['next-page'].disabled = nextOffset === null;
            this.view['list-status'].textContent = posts.length
                ? '공개 문서 ' + (offset + 1) + '–' + (offset + posts.length)
                : '일치하는 공개 문서가 없습니다.';
            this.view.documents.replaceChildren(...posts.map(post => {
                const item = document.createElement('li');
                const anchor = document.createElement('a');
                anchor.href = '?post=' + encodeURIComponent(post.id);
                anchor.dataset.id = post.id;
                anchor.textContent = this.renderer.plain(post.title) || post.id;
                item.append(anchor);
                return item;
            }));
            this.markSelected();
            return posts;
        } catch (error) {
            if (!pending.signal.aborted) {
                console.warn('Wiki document list could not be loaded.', error);
                this.view.documents.replaceChildren();
                this.view['list-status'].textContent = '문서 API에 연결하지 못했습니다.';
            }
            return [];
        }
    }

    async loadPost(id) {
        this.pendingPost?.abort();
        if (!id) return;
        const pending = new AbortController();
        this.pendingPost = pending;
        this.view.document.setAttribute('aria-busy', 'true');
        this.view.title.textContent = '문서를 불러오는 중입니다.';
        this.view.category.textContent = '';
        this.view.metadata.textContent = '';
        this.view.content.replaceChildren();
        this.view['document-links'].hidden = true;
        this.editor.setDocument(null);
        try {
            const post = await this.api.read(id, pending.signal);
            if (pending.signal.aborted) return;
            if (!post) {
                this.view.title.textContent = '공개 문서를 찾을 수 없습니다';
                this.currentId = null;
                this.markSelected();
                return;
            }
            const title = this.renderer.plain(post.title) || post.id;
            const date = Number.isFinite(post.timestamp?.seconds) ? new Intl.DateTimeFormat('ko-KR', {
                dateStyle: 'medium', timeZone: 'Asia/Seoul'
            }).format(post.timestamp.seconds * 1000) : '';
            this.currentId = post.id;
            this.markSelected();
            this.view.title.textContent = title;
            document.title = title + ' · 네무위키';
            this.view.category.textContent = [...new Set([post.category, post.board_name].filter(Boolean))].join(' › ');
            this.view.metadata.textContent = date;
            this.renderer.render(post.contents, this.view.content);
            this.editor.setDocument(post);
            this.view['legacy-post'].href = 'https://www.nemuwiki.com/?post=' + encodeURIComponent(post.id);
            this.view['copy-link'].href = '?post=' + encodeURIComponent(post.id);
            this.view['document-links'].hidden = false;
        } catch (error) {
            if (!pending.signal.aborted) {
                console.warn('Wiki document could not be loaded.', error);
                this.view.title.textContent = '문서 API에 연결하지 못했습니다';
            }
        } finally {
            if (!pending.signal.aborted) this.view.document.setAttribute('aria-busy', 'false');
        }
    }

    markSelected() {
        for (const link of this.view.documents.querySelectorAll('a[data-id]')) {
            if (link.dataset.id === this.currentId) link.setAttribute('aria-current', 'page');
            else link.removeAttribute('aria-current');
        }
    }
}

const sourceStatus = document.getElementById('source-status');
const api = new WikiApi({
    onSourceChange(source) {
        if (sourceStatus) sourceStatus.hidden = source !== 'fallback';
    }
});
new NextWiki(api, new WikiDocumentView()).start();

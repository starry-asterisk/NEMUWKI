import { apiSettings } from './api-settings.js?_v=3';

class EditorRequestError extends Error {
    constructor(status) { super('Editor HTTP ' + status); this.status = status; }
}

export class WikiEditor {
    constructor(renderer, onSave) {
        this.renderer = renderer;
        this.onSave = onSave;
        this.elements = Object.fromEntries([
            'create-post', 'edit-post', 'post-editor', 'post-form', 'editor-title', 'post-title',
            'editor-fields', 'editor-status', 'close-editor', 'save-post'
        ].map(id => [id, document.getElementById(id)]));
        this.elements['create-post']?.addEventListener('click', () => this.open());
        this.elements['edit-post']?.addEventListener('click', () => this.open(this.post.id));
        this.elements['close-editor']?.addEventListener('click', () => this.elements['post-editor'].close());
        this.elements['post-editor']?.addEventListener('cancel', event => {
            if (this.elements['close-editor'].disabled) event.preventDefault();
        });
        this.elements['post-form']?.addEventListener('submit', event => { event.preventDefault(); this.save(); });
    }

    async setUser(user) {
        this.user = user;
        this.session = null;
        this.refreshButtons();
        if (!user || !apiSettings.editorEnabled || apiSettings.mode !== 'primary-with-fallback' || !this.elements['post-editor']) return;
        try {
            const availability = await this.request('status', 'GET', undefined, false);
            if (!availability.enabled || this.user !== user) return;
            const session = await this.request('session');
            if (this.user === user) this.session = session;
        } catch { /* Reading remains available when the editor is disabled or unreachable. */ }
        this.refreshButtons();
    }

    setDocument(post) {
        this.post = post;
        this.refreshButtons();
    }

    refreshButtons() {
        const create = this.elements['create-post'];
        const edit = this.elements['edit-post'];
        if (create) create.hidden = !this.session?.enabled;
        if (edit) edit.hidden = !this.session?.enabled || !this.post ||
            (this.post.author !== this.user?.uid && !this.session.admin);
    }

    async request(path, method = 'GET', body = undefined, authenticate = true) {
        const token = authenticate ? await this.user.getIdToken() : null;
        const response = await fetch(new URL('/next/api/editor/' + path, apiSettings.primaryOrigin), {
            method, credentials: 'omit', cache: 'no-store', signal: AbortSignal.timeout(12000),
            headers: {...(token && {Authorization: 'Bearer ' + token}), ...(body && {'Content-Type': 'application/json'})},
            ...(body && {body: JSON.stringify(body)})
        });
        if (!response.ok) throw new EditorRequestError(response.status);
        return response.json();
    }

    async open(id) {
        this.draft = null;
        const {['post-editor']: dialog, ['editor-title']: heading, ['post-title']: title,
            ['editor-fields']: fields, ['editor-status']: status, ['save-post']: save} = this.elements;
        heading.textContent = id ? '문서 수정' : '새 문서';
        title.value = '';
        title.disabled = true;
        fields.replaceChildren();
        save.disabled = true;
        status.textContent = '편집 내용을 준비하는 중입니다.';
        dialog.showModal();
        const request = {};
        this.opening = request;
        try {
            const value = id ? await this.request('posts/' + encodeURIComponent(id)) : {text:{body:''}};
            if (!dialog.open || this.opening !== request) return;
            title.value = this.renderer.plain(value.title);
            const text = Object.entries(value.text).map(([key, html], index) => {
                const label = document.createElement('label');
                label.textContent = id ? '텍스트 블록 ' + (index + 1) : '본문';
                const input = document.createElement('textarea');
                input.rows = 5;
                input.value = this.renderer.plain(html);
                input.required = !id;
                label.append(input);
                fields.append(label);
                return {key, input, original:input.value};
            });
            title.maxLength = Math.max(title.value.length, 30);
            this.draft = {id, newId:id ? null : 'nw-' + crypto.randomUUID(), version:value.version, title:title.value, text};
            title.disabled = false;
            save.disabled = false;
            status.textContent = id && !text.length ? '수정할 수 있는 텍스트 블록이 없습니다.' : '';
            title.focus();
        } catch (error) {
            if (dialog.open && this.opening === request) status.textContent = this.message(error);
        }
    }

    async save() {
        const draft = this.draft;
        const {['post-editor']: dialog, ['post-title']: title, ['editor-status']: status,
            ['save-post']: save, ['close-editor']: close} = this.elements;
        if (!draft || save.disabled) return;
        save.disabled = true;
        close.disabled = true;
        status.textContent = '저장 중입니다.';
        try {
            const result = draft.id ? await this.request('posts/' + encodeURIComponent(draft.id), 'PATCH', {
                version:draft.version,
                ...(title.value !== draft.title && {title:title.value}),
                text:Object.fromEntries(draft.text.filter(block => block.input.value !== block.original)
                    .map(block => [block.key, block.input.value]))
            }) : await this.request('posts', 'POST', {id:draft.newId, title:title.value, body:draft.text[0].input.value});
            dialog.close();
            this.onSave(result.id);
        } catch (error) {
            status.textContent = this.message(error);
        } finally {
            save.disabled = false;
            close.disabled = false;
        }
    }

    message(error) {
        return ({400:'제목을 30자 이하로 입력하고 내용을 확인해 주세요.',
            401:'로그인 상태를 확인해 주세요.', 404:'문서를 편집할 수 없습니다.',
            409:'다른 변경사항이 먼저 저장됐습니다. 입력한 내용을 복사한 뒤 문서를 다시 열어 주세요.',
            413:'저장할 텍스트가 너무 깁니다.', 429:'요청이 많습니다. 잠시 후 다시 저장해 주세요.'})[error.status]
            ?? 'PC의 편집 API에 연결하지 못했습니다. 입력 내용은 이 창에 남아 있습니다.';
    }
}

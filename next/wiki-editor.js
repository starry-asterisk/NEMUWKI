import {HostedWikiClient} from '/js/wiki-backend.js?_v=gateway1';
import {element, route} from './document-view.js?_v=7';

const blockLabels = {
    textbox: '텍스트', title: '문단 제목', table: '표', image: '이미지', youtube: 'YouTube',
    summury: '목차', seperator: '구분선'
};
const get = id => document.getElementById(id);

class EditorRequestError extends Error {
    constructor(status) {
        super('Editor HTTP ' + status);
        this.status = status;
    }
}

function button(text, handler) {
    const node = element('button', '', text);
    node.type = 'button';
    node.addEventListener('click', handler);
    return node;
}

function field(parent, label, value, type = 'text') {
    const wrapper = element('label', '', label);
    const input = element(type === 'textarea' ? 'textarea' : 'input');
    if (type === 'textarea') input.rows = 4;
    else input.type = type;
    if (type === 'checkbox') {
        wrapper.className = 'check-label';
        input.checked = Boolean(value);
    } else input.value = value ?? '';
    wrapper.append(input);
    parent.append(wrapper);
    return input;
}

function surroundSelection(input, prefix, suffix, placeholder) {
    const start = input.selectionStart;
    const end = input.selectionEnd;
    const text = input.value.slice(start, end) || placeholder;
    input.setRangeText(prefix + text + suffix, start, end, 'end');
    input.focus();
    input.setSelectionRange(start + prefix.length, start + prefix.length + text.length);
}

export class WikiEditor {
    constructor(renderer, onSaved) {
        this.renderer = renderer;
        this.hosted = new HostedWikiClient(() => this.user);
        this.onSaved = onSaved;
        this.imageUploads = 0;
        this.dialog = get('post-editor');
        this.form = get('post-form');
        this.status = get('editor-status');
        this.saveButton = get('save-post');
        this.closeButton = get('close-editor');
        get('block-type').replaceChildren(...Object.entries(blockLabels).map(([value, label]) => new Option(label, value)));
        get('add-block').addEventListener('click', () => this.addBlock(get('block-type').value));
        get('create-post').addEventListener('click', event => {
            if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
            event.preventDefault();
            this.open();
        });
        get('edit-post').addEventListener('click', () => this.open(this.post?.id));
        get('delete-post').addEventListener('click', () => this.remove(this.post?.id));
        get('delete-draft').addEventListener('click', () => this.remove(this.draft?.id, this.draft?.version));
        this.closeButton.addEventListener('click', () => this.dialog.close());
        this.dialog.addEventListener('cancel', event => {
            if (this.closeButton.disabled) event.preventDefault();
        });
        this.form.addEventListener('submit', event => {
            event.preventDefault();
            this.save();
        });
    }

    async request(path, method = 'GET', body, user = this.user) {
        if (!['127.0.0.1', 'localhost'].includes(location.hostname)) {
            return this.hosted.request('editor/' + path,{method,body,user});
        }
        const token = user ? await user.getIdToken() : null;
        const response = await fetch(new URL('/next/api/editor/' + path, location.origin), {
            method, credentials: 'omit', cache: 'no-store', signal: AbortSignal.timeout(12000),
            headers: {...(token && {Authorization: 'Bearer ' + token}), ...(body && {'Content-Type': 'application/json'})},
            ...(body && {body: JSON.stringify(body)})
        });
        if (!response.ok) throw new EditorRequestError(response.status);
        return response.json();
    }

    async setUser(user) {
        this.user = user;
        this.session = null;
        this.refreshButtons();
        if (!user) return;
        try {
            const availability = await this.request('status', 'GET', undefined, null);
            if (!availability.enabled || availability.documentActions !== 2 || this.user !== user) return;
            const session = await this.request('session', 'GET', undefined, user);
            if (this.user !== user) return;
            this.session = session;
            this.refreshButtons();
            if (new URLSearchParams(location.search).get('action') === 'new') this.open();
            await this.refreshOwned();
        } catch {
            this.refreshButtons();
        }
    }

    setDocument(post) {
        this.post = post;
        this.refreshButtons();
    }

    refreshButtons() {
        const enabled = Boolean(this.session?.enabled);
        const editable = enabled && this.post && (this.post.author === this.user?.uid || this.session.admin);
        get('create-post').hidden = !enabled;
        get('edit-post').hidden = !editable;
        get('delete-post').hidden = !editable;
        get('own-section').hidden = !enabled;
    }

    async refreshOwned() {
        if (!this.session?.enabled) return;
        const user = this.user;
        try {
            const posts = await this.request('posts', 'GET', undefined, user);
            if (user !== this.user) return;
            get('own-posts').replaceChildren(...posts.map(post => {
                const li = element('li');
                const link = element('a', '', this.renderer.plain(post.title) || post.id);
                link.href = route({post: post.id});
                if (post.hidden) {
                    link.textContent += ' (비공개)';
                    link.addEventListener('click', event => {
                        event.preventDefault();
                        this.open(post.id);
                    });
                }
                li.append(link);
                return li;
            }));
        } catch { /* The editor still works when the sidebar could not load. */ }
    }

    async open(id) {
        if (!this.session?.enabled || this.dialog.open) return;
        this.draft = null;
        this.entries = new Map();
        get('editor-title').textContent = id ? '문서 수정' : '새 문서';
        get('editor-fields').replaceChildren();
        this.form.reset();
        this.saveButton.disabled = true;
        get('delete-draft').hidden = true;
        this.status.textContent = '편집 내용을 불러오는 중입니다.';
        this.dialog.showModal();
        const opening = {};
        this.opening = opening;
        try {
            const value = id ? await this.request('posts/' + encodeURIComponent(id)) : {};
            if (!this.dialog.open || this.opening !== opening) return;
            const title = this.renderer.plain(value.title);
            const boards = Array.isArray(value.board_name_arr) && value.board_name_arr.length
                ? value.board_name_arr : [value.board_name || '전체'];
            get('post-title').value = title;
            get('post-title').maxLength = Math.max(title.length, 80);
            get('post-category').value = value.category || '전체';
            get('post-boards').value = boards.join(' / ');
            get('post-hidden').checked = Boolean(value.hidden);
            this.draft = {id, version: value.version, title, newId: id ? null : 'nw-' + crypto.randomUUID()};
            if (value.contents?.length) {
                for (const [index, block] of value.contents.entries()) this.addBlock(block?.type, block?.value, index);
            } else {
                this.addBlock('textbox');
            }
            this.status.textContent = '';
            this.saveButton.disabled = false;
            get('delete-draft').hidden = !id;
            get('post-title').focus();
        } catch (error) {
            if (this.dialog.open && this.opening === opening) this.status.textContent = this.message(error);
        }
    }

    addBlock(type, value, index = null) {
        const box = element('fieldset', 'editor-block');
        box.append(element('legend', '', blockLabels[type] ?? '기존 블록'));
        const actions = element('div', 'block-actions');
        actions.append(button('위로', () => box.previousElementSibling?.before(box)),
            button('아래로', () => box.nextElementSibling?.after(box)),
            button('지우기', () => { this.entries.delete(box); box.remove(); }));
        box.append(actions);
        const read = this.blockFields(type, value, box);
        const original = read ? JSON.stringify(read()) : '';
        this.entries.set(box, () => {
            const updated = read?.();
            if (index !== null && (!read || JSON.stringify(updated) === original)) return {keep: index};
            return {type, value: updated};
        });
        get('editor-fields').append(box);
    }

    blockFields(type, value, box) {
        switch (type) {
            case 'textbox': {
                const toolbar = element('div', 'block-actions');
                box.append(toolbar);
                const input = field(box, '본문', this.renderer.plain(value?.text ?? value), 'textarea');
                toolbar.append(
                    button('굵게', () => surroundSelection(input, '%{font-weight:bold}', '%', '텍스트')),
                    button('기울임', () => surroundSelection(input, '%{font-style:italic}', '%', '텍스트')),
                    button('밑줄', () => surroundSelection(input, '%{text-decoration:underline}', '%', '텍스트')),
                    button('링크', () => {
                        const address = window.prompt('링크 주소', 'https://');
                        if (address && /^https?:\/\/[^\s\[\];]+$/i.test(address)) {
                            surroundSelection(input, '[link:' + address + ';', ']', '링크 이름');
                        }
                    }),
                    button('각주', () => surroundSelection(input, '[*1 ', ']', '각주 내용'))
                );
                return () => input.value;
            }
            case 'title': {
                const depth = field(box, '제목 단계', value?.depth ?? 1, 'number');
                depth.min = 1;
                depth.max = 6;
                depth.required = true;
                const input = field(box, '문단 제목', this.renderer.plain(value?.text ?? value));
                return () => ({depth: Number(depth.value), text: input.value.trim()});
            }
            case 'image': {
                const input = field(box, '이미지 주소', value?.src ?? value);
                const upload = field(box, '이미지 파일', '', 'file');
                upload.accept = 'image/png,image/jpeg,image/gif,image/webp,image/avif';
                upload.addEventListener('change', async () => {
                    const file = upload.files[0];
                    if (!file) return;
                    this.imageUploads++;
                    upload.disabled = this.saveButton.disabled = true;
                    this.status.textContent = '이미지를 업로드하는 중입니다.';
                    try {
                        input.value = (await this.hosted.uploadImage(file)).link;
                        this.status.textContent = '이미지를 업로드했습니다.';
                    } catch {
                        this.status.textContent = '이미지 업로드에 실패했습니다.';
                    } finally {
                        upload.disabled = false;
                        this.saveButton.disabled = --this.imageUploads > 0;
                        upload.value = '';
                    }
                });
                const hidden = field(box, '이미지 숨김', value?.hidden, 'checkbox');
                return () => ({src: input.value.trim(), hidden: hidden.checked});
            }
            case 'youtube': {
                const input = field(box, 'YouTube 주소', value?.link ?? value);
                const start = field(box, '시작 시간(초)', value?.start ?? 0, 'number');
                start.min = 0;
                return () => ({link: input.value.trim(), start: Number(start.value)});
            }
            case 'table': {
                const rows = [];
                const width = value?.header?.length || 1;
                for (let i = 0; i < (value?.cells?.length ?? 0); i += width) {
                    rows.push(value.cells.slice(i, i + width).map(cell => this.renderer.plain(cell?.value ?? cell)).join('\t'));
                }
                const input = field(box, '표 내용 (열은 탭으로 구분)', rows.join('\n'), 'textarea');
                input.addEventListener('keydown', event => {
                    if (event.key !== 'Tab' || event.shiftKey) return;
                    event.preventDefault();
                    input.setRangeText('\t', input.selectionStart, input.selectionEnd, 'end');
                });
                return () => input.value.trimEnd().split(/\r?\n/).map(row => row.split('\t'));
            }
            case 'summury':
            case 'seperator':
                return () => '';
            default:
                return null;
        }
    }

    async save() {
        const draft = this.draft;
        if (!draft || this.saveButton.disabled) return;
        const blocks = [...get('editor-fields').children].map(box => this.entries.get(box)());
        if (!blocks.length) {
            this.status.textContent = '본문 블록을 하나 이상 추가해 주세요.';
            return;
        }
        const title = get('post-title').value.trim();
        const category = get('post-category').value.trim();
        const boards = get('post-boards').value.split(' / ').map(board => board.trim()).filter(Boolean);
        const hidden = get('post-hidden').checked;
        this.saveButton.disabled = true;
        this.closeButton.disabled = true;
        this.status.textContent = '저장 중입니다.';
        try {
            const data = {category, boards, hidden, blocks};
            const result = draft.id ? await this.request('posts/' + encodeURIComponent(draft.id), 'PATCH', {
                ...data, ...(title !== draft.title && {title}), version: draft.version
            }) : await this.request('posts', 'POST', {...data, id: draft.newId, title});
            this.dialog.close();
            this.onSaved(hidden ? null : result.id, 'save');
        } catch (error) {
            this.status.textContent = this.message(error);
        } finally {
            this.saveButton.disabled = false;
            this.closeButton.disabled = false;
        }
    }

    async remove(id, draftVersion) {
        if (!id || !this.session?.enabled || this.deleting) return;
        this.deleting = true;
        const message = this.dialog.open ? this.status : get('message');
        try {
            const path = 'posts/' + encodeURIComponent(id);
            const version = draftVersion ?? (await this.request(path)).version;
            if (!window.confirm('이 문서를 삭제할까요? 삭제한 문서는 목록과 검색에서 사라집니다.')) return;
            message.textContent = '문서를 삭제하는 중입니다.';
            message.hidden = false;
            this.saveButton.disabled = true;
            this.closeButton.disabled = true;
            await this.request(path, 'DELETE', {version});
            if (this.dialog.open) this.dialog.close();
            this.onSaved(id, 'delete');
        } catch (error) {
            message.hidden = false;
            message.textContent = this.message(error);
        } finally {
            this.saveButton.disabled = false;
            this.closeButton.disabled = false;
            this.deleting = false;
        }
    }

    message(error) {
        return ({400: '제목, 분류와 본문 블록의 입력값을 확인해 주세요.',
            401: '로그인 상태를 확인해 주세요.', 404: '문서를 편집할 수 없습니다.',
            409: '다른 변경사항이 먼저 저장됐습니다. 필요한 내용을 복사한 뒤 문서를 다시 열어 주세요.',
            413: '저장할 내용이 너무 깁니다.', 429: '요청이 많습니다. 잠시 후 다시 시도해 주세요.'})[error.status]
            ?? '편집 서버에 연결하지 못했습니다. 잠시 후 다시 시도해 주세요.';
    }
}

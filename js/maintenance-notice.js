(() => {
    const notice = {
        enabled: true,
        id: 'legacy-migration-2026-12-08',
        endsAt: '2026-12-11T00:00:00+09:00'
    };
    if (!notice.enabled || Date.now() >= Date.parse(notice.endsAt)) return;

    const readSeen = name => {
        try { return window[name].getItem(notice.id) === 'seen'; }
        catch { return false; }
    };
    if (readSeen('localStorage') || readSeen('sessionStorage')) return;

    const dialog = document.createElement('dialog');
    const title = document.createElement('h2');
    const message = document.createElement('p');
    const form = document.createElement('form');
    const dismiss = document.createElement('button');
    dialog.id = 'maintenance-notice';
    dialog.style.maxWidth = 'min(30rem, calc(100% - 2rem))';
    dialog.setAttribute('aria-labelledby', 'maintenance-notice-title');
    title.id = 'maintenance-notice-title';
    title.textContent = '네무위키 유지보수 안내';
    message.textContent = '네무위키를 새 서버로 이전하고 있습니다. 유지보수는 12월 10일 목요일까지 예정되어 있으며, 작업이 끝나면 일찍 종료될 수 있습니다.';
    form.method = 'dialog';
    dismiss.type = 'submit';
    dismiss.className = 'button primary';
    dismiss.textContent = '확인';
    form.append(title, message, dismiss);
    dialog.append(form);
    dialog.addEventListener('close', () => dialog.remove(), {once: true});
    document.body.append(dialog);
    dialog.showModal();
    for (const name of ['localStorage', 'sessionStorage']) {
        try { window[name].setItem(notice.id, 'seen'); }
        catch { /* Some browsing modes block storage. */ }
    }
})();

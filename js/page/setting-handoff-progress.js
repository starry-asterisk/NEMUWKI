import {apiSettings} from '../../next/api-settings.js?_v=auth3';

const countFormat = new Intl.NumberFormat('ko-KR');
const dateFormat = new Intl.DateTimeFormat('ko-KR', {
    dateStyle: 'long', timeStyle: 'short', timeZone: 'Asia/Seoul'
});

export function createHandoffProgress(user) {
    const panel = document.createElement('div');
    panel.className = 'setting__wrap setting__handoff';
    panel.setAttribute('role', 'region');
    panel.setAttribute('aria-labelledby', 'handoff-progress-title');

    const heading = document.createElement('h2');
    heading.id = 'handoff-progress-title';
    heading.textContent = '기존 로그인 인계';

    const status = document.createElement('p');
    status.setAttribute('role', 'status');

    const progress = document.createElement('progress');
    progress.setAttribute('aria-label', '인계가 기록된 계정');

    const scope = document.createElement('p');
    const refreshButton = document.createElement('button');
    refreshButton.type = 'button';
    refreshButton.className = 's_button';
    refreshButton.textContent = '새로고침';

    async function refresh() {
        refreshButton.disabled = true;
        progress.hidden = true;
        scope.hidden = true;
        status.textContent = '인계 기록을 불러오는 중입니다.';
        try {
            const token = await user.getIdToken();
            const response = await fetch(apiSettings.supabaseOrigin + '/functions/v1/wiki-session/progress', {
                cache: 'no-store',
                headers: {apikey: apiSettings.supabaseKey, 'X-Wiki-Authorization': 'Bearer ' + token},
                signal: AbortSignal.timeout(12000)
            });
            if (response.status === 403) {
                status.textContent = '관리자 계정으로 인계 진행률을 볼 수 있습니다.';
                return;
            }
            if (!response.ok) throw new Error('Handoff progress failed');

            const {mappedAccounts, observedAccounts, trackingSince} = await response.json();
            const start = new Date(trackingSince);
            if (!Number.isSafeInteger(mappedAccounts) || !Number.isSafeInteger(observedAccounts) ||
                observedAccounts < 0 || observedAccounts > mappedAccounts ||
                typeof trackingSince !== 'string' || !Number.isFinite(start.valueOf())) {
                throw new Error('Invalid handoff progress');
            }

            status.textContent = '인계가 기록된 계정 ' + countFormat.format(observedAccounts) +
                '개 / 기존 이관 계정 ' + countFormat.format(mappedAccounts) + '개';
            if (mappedAccounts > 0) {
                progress.max = mappedAccounts;
                progress.value = observedAccounts;
                progress.hidden = false;
            }
            scope.textContent = dateFormat.format(start) +
                ' 이후 계정당 한 번씩 집계합니다. 한 계정은 여러 브라우저에서 로그인할 수 있습니다. ' +
                '기록이 없는 계정에도 기존 로그인 세션이 남아 있을 수 있습니다.';
            scope.hidden = false;
        } catch {
            status.textContent = '인계 기록을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.';
        } finally {
            refreshButton.disabled = false;
        }
    }

    panel.append(heading, status, progress, scope, refreshButton);
    refreshButton.addEventListener('click', refresh);
    void refresh();
    return panel;
}

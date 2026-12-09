import {authClient,authError,wikiUser} from './supabase-auth.js';
import {HostedWikiClient} from './wiki-backend.js?_v=auth1';

const status = document.getElementById('status');
const form = document.getElementById('password-form');
const query = new URLSearchParams(location.search);
const code = query.get('code');
const flow = query.get('flow');
history.replaceState(null,'',location.pathname);

try {
    if (!code || !['signup','recovery'].includes(flow)) throw new Error('Invalid authentication link');
    const {data,error} = await authClient.exchangeCodeForSession(code);
    authError(error);
    if (!data.session?.user) throw new Error('Missing authentication session');

    if (flow === 'signup') {
        const user = wikiUser(data.session.user);
        const wiki = new HostedWikiClient(() => user);
        await wiki.call('provision','users');
        status.textContent = '이메일 인증이 완료되었습니다.';
    } else {
        status.textContent = '새 비밀번호를 입력해 주세요.';
        form.hidden = false;
        form.addEventListener('submit',async event => {
            event.preventDefault();
            const field = document.getElementById('password');
            const button = form.querySelector('button');
            button.disabled = true;
            try {
                const {data:current} = await authClient.getSession();
                if (current.session?.user.id !== data.session.user.id) throw new Error('Session changed');
                const {error:saveError} = await authClient.updateUser({password:field.value});
                authError(saveError);
                field.value = '';
                form.hidden = true;
                status.textContent = '비밀번호를 변경했습니다.';
            } catch {
                status.textContent = '비밀번호를 변경하지 못했습니다. 비밀번호와 링크의 유효 기간을 확인해 주세요.';
            } finally {button.disabled = false;}
        });
    }
} catch {
    status.textContent = '인증 링크를 확인하지 못했습니다. 같은 브라우저에서 링크를 다시 요청해 주세요.';
}

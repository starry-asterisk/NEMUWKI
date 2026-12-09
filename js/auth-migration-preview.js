import {GoTrueClient} from 'https://cdn.jsdelivr.net/npm/@supabase/auth-js@2.89.0/+esm';
import {legacyAuth} from './firebase-browser-session.js';
import {exchangeFirebaseSession,wikiUser} from './supabase-auth.js?_v=auth3';
import {HostedWikiClient} from './wiki-backend.js?_v=auth3';
import {apiSettings} from '../next/api-settings.js?_v=auth3';

const button = document.getElementById('verify-transfer');
const status = document.getElementById('transfer-status');
button.addEventListener('click',async () => {
    button.disabled = true;
    status.textContent = '기존 로그인을 확인하고 있습니다.';
    const isolated = new GoTrueClient({
        url:apiSettings.supabaseOrigin + '/auth/v1',headers:{apikey:apiSettings.supabaseKey},
        storageKey:'nemuwiki-transfer-preview',persistSession:false,autoRefreshToken:false,detectSessionInUrl:false
    });
    try {
        await legacyAuth.authStateReady();
        const original = legacyAuth.currentUser;
        if (!original) {
            status.textContent = '이 브라우저에 기존 로그인 세션이 없습니다.';
            return;
        }
        const tokens = await exchangeFirebaseSession(original);
        const {data,error} = await isolated.setSession(tokens);
        if (error) throw error;
        const migrated = wikiUser(data.user);
        if (migrated?.uid !== original.uid || migrated.emailVerified !== original.emailVerified) {
            throw new Error('Identity did not match');
        }
        const user = {...migrated,getIdToken:async () => data.session.access_token};
        const client = new HostedWikiClient(() => user);
        const profile = await client.request('editor/session');
        if (profile.uid !== original.uid) throw new Error('Wiki profile did not match');
        status.textContent = '같은 계정으로 로그인 인계가 확인되었습니다. 기존 브라우저 로그인도 유지됩니다.';
    } catch {
        status.textContent = '로그인 인계를 확인하지 못했습니다. 기존 로그인은 계속 사용할 수 있습니다.';
    } finally {
        await isolated.signOut({scope:'local'}).catch(() => {});
        button.disabled = false;
    }
});

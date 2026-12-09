import {GoTrueClient} from 'https://cdn.jsdelivr.net/npm/@supabase/auth-js@2.89.0/+esm';
import {apiSettings} from '../next/api-settings.js?_v=auth3';

const storageKey = 'nemuwiki-supabase-auth-v1';
const retiredFirebaseKey = 'nemuwiki-firebase-session-transferred-v1';
export const authClient = new GoTrueClient({
    url:apiSettings.supabaseOrigin + '/auth/v1',headers:{apikey:apiSettings.supabaseKey},
    storageKey,flowType:'pkce',detectSessionInUrl:false
});

function storageHas(key) {
    try {return localStorage.getItem(key) === '1';}
    catch {return false;}
}

function markFirebaseRetired() {
    try {localStorage.setItem(retiredFirebaseKey,'1');}
    catch { /* Some browsers disable persistent storage. */ }
}

const redirect = flow => new URL('/auth-return.html?flow=' + flow,location.origin).href;

export function authError(error) {
    if (!error) return;
    const codes = {invalid_credentials:'auth/invalid-credential',email_not_confirmed:'auth/email-not-verified',
        email_exists:'auth/email-already-in-use',user_already_exists:'auth/email-already-in-use',
        weak_password:'auth/weak-password',email_address_invalid:'auth/invalid-email',
        validation_failed:'auth/invalid-email'};
    throw Object.assign(new Error(error.message),{code:codes[error.code] ?? error.code});
}

export function wikiUser(user) {
    if (!user) return null;
    const metadata = user.app_metadata ?? {};
    const legacy = typeof metadata.legacy_firebase_uid === 'string';
    return {
        uid:legacy ? metadata.legacy_firebase_uid : user.id,
        email:user.email,
        emailVerified:legacy ? metadata.legacy_verified_email === user.email?.toLowerCase() && Boolean(user.email) :
            Boolean(user.email_confirmed_at),
        provider:'supabase',
        migrated:legacy,
        async getIdToken() {
            const {data,error} = await authClient.getSession();
            authError(error);
            if (data.session?.user.id !== user.id) throw new Error('Session changed');
            return data.session.access_token;
        }
    };
}

async function request(operation,header,token,body,recordProgress = false) {
    const query = recordProgress ? '?recordProgress=1' : '';
    const result = await fetch(apiSettings.supabaseOrigin + '/functions/v1/wiki-session/' + operation + query,{
        method:'POST',headers:{apikey:apiSettings.supabaseKey,[header]:'Bearer ' + token,
            ...(body && {'Content-Type':'application/json'})},
        ...(body && {body:JSON.stringify(body)}),
        signal:AbortSignal.timeout(15000)
    });
    if (!result.ok) {
        const failure = await result.json().catch(() => null);
        const error = new Error(operation === 'confirm' ? '인증 코드를 확인해 주세요.' : '기존 로그인 연결에 실패했습니다.');
        if (operation === 'bridge' && result.status === 401 && failure?.error === 'session_unavailable') {
            error.code = 'legacy-session-unavailable';
        }
        throw error;
    }
    return result.json();
}

export async function exchangeFirebaseSession(user,{recordProgress = false} = {}) {
    return request('bridge','X-Firebase-Authorization',await user.getIdToken(),undefined,recordProgress);
}

export class WikiAuth {
    constructor(loadFirebase) {
        this.loadFirebase = loadFirebase;
        this.restoring = true;
        this.firebase = null;
        this.user = null;
        this.observers = new Set();
        authClient.onAuthStateChange((event,session) => {
            if (event === 'INITIAL_SESSION') return;
            setTimeout(() => {
                if (session || !this.restoring) this.publish(wikiUser(session?.user));
            },0);
        });
        this.ready = this.initialize();
    }

    publish(user) {
        const previous = this.user;
        const wasRestoring = this.restoring;
        this.restoring = false;
        this.user = user;
        this.restoreNotice?.remove();
        if (!wasRestoring && previous?.uid === user?.uid && previous?.provider === user?.provider &&
            previous?.email === user?.email && previous?.emailVerified === user?.emailVerified) return;
        this.observers.forEach(listener => listener(user));
    }

    async initialize() {
        for (const delay of [0,750]) {
            if (delay) await new Promise(resolve => setTimeout(resolve,delay));
            if (!this.restoring) return;
            try {
                await this.restoreSession();
                return;
            } catch (error) {
                if (!this.restoring) return;
                if (['legacy-session-unavailable','auth/user-disabled','auth/user-token-expired',
                    'auth/invalid-user-token','auth/user-not-found'].includes(error?.code)) {
                    this.publish(null);
                    return;
                }
            }
        }
        this.showRestoreNotice();
    }

    async restoreSession() {
        const {data,error} = await authClient.getSession();
        authError(error);
        if (data.session) {
            this.publish(wikiUser(data.session.user));
            return;
        }
        if (storageHas(retiredFirebaseKey)) {
            this.publish(null);
            return;
        }

        this.firebase ??= await this.loadFirebase();
        const {legacyAuth,signOut} = this.firebase;
        await legacyAuth.authStateReady();
        const existing = legacyAuth.currentUser;
        if (!existing) {
            this.publish(null);
            return;
        }

        const exchange = async () => {
            const {data:current,error:lookupError} = await authClient.getSession();
            authError(lookupError);
            if (current.session) {
                this.publish(wikiUser(current.session.user));
                return;
            }
            if (storageHas(retiredFirebaseKey) || legacyAuth.currentUser?.uid !== existing.uid) {
                this.publish(null);
                return;
            }
            const session = await exchangeFirebaseSession(existing,{recordProgress:true});
            const {data:latest,error:latestError} = await authClient.getSession();
            authError(latestError);
            if (latest.session) {
                this.publish(wikiUser(latest.session.user));
                return;
            }
            if (!this.restoring) return;
            if (storageHas(retiredFirebaseKey) || legacyAuth.currentUser?.uid !== existing.uid) {
                this.publish(null);
                return;
            }
            const {data:converted,error:saveError} = await authClient.setSession(session);
            authError(saveError);
            if (!converted.session) throw new Error('Missing migrated session');
            markFirebaseRetired();
            this.publish(wikiUser(converted.session.user));
            await signOut(legacyAuth).catch(() => {});
        };
        if (navigator.locks) await navigator.locks.request('nemuwiki-auth-transfer',exchange);
        else await exchange();
    }

    showRestoreNotice() {
        const notice = document.createElement('div');
        notice.setAttribute('role','status');
        notice.style.cssText = 'position:fixed;right:1rem;bottom:1rem;z-index:1000;max-width:calc(100% - 2rem);padding:.75rem;background:#fff;color:#222;border:1px solid #777;border-radius:.25rem';
        const retry = document.createElement('button');
        retry.type = 'button';
        retry.textContent = '다시 시도';
        retry.addEventListener('click',() => {
            retry.disabled = true;
            notice.remove();
            this.ready = this.initialize();
        });
        notice.append('로그인 연결이 지연되고 있습니다. ',retry);
        document.body.append(notice);
        this.restoreNotice = notice;
    }

    watch(callback) {
        let subscribed = true;
        queueMicrotask(() => {
            if (!subscribed) return;
            this.observers.add(callback);
            if (!this.restoring) callback(this.user);
        });
        return () => {
            subscribed = false;
            this.observers.delete(callback);
        };
    }

    async login(email,password) {
        await this.ready;
        const {data,error} = await authClient.signInWithPassword({email,password});
        authError(error);
        markFirebaseRetired();
        this.publish(wikiUser(data.user));
        await this.firebase?.signOut(this.firebase.legacyAuth).catch(() => {});
        return this.user;
    }

    async signup(email,password) {
        const {data,error} = await authClient.signUp({email,password,options:{emailRedirectTo:redirect('signup')}});
        authError(error);
        if (data.session) {
            markFirebaseRetired();
            this.publish(wikiUser(data.user));
        }
        const user = wikiUser(data.user);
        return user && {...user,emailVerificationPending:!data.session};
    }

    async logout() {
        await this.ready;
        markFirebaseRetired();
        const {error} = await authClient.signOut({scope:'local'});
        await this.firebase?.signOut(this.firebase.legacyAuth);
        authError(error);
        this.publish(null);
    }

    async sendPasswordResetEmail(email) {
        const {error} = await authClient.resetPasswordForEmail(email,{redirectTo:redirect('recovery')});
        authError(error);
    }

    async sendEmailVerification() {
        const user = this.user;
        if (user?.provider !== 'supabase' || !user.email) throw new Error('인증 연결 중입니다. 잠시 후 다시 시도해 주세요.');
        if (user.emailVerified) return;
        if (!user.migrated) {
            const {error} = await authClient.resend({type:'signup',email:user.email,options:{emailRedirectTo:redirect('signup')}});
            authError(error);
            return;
        }

        const {error} = await authClient.signInWithOtp({email:user.email,options:{shouldCreateUser:false}});
        authError(error);
        const code = window.prompt('이메일로 보낸 인증 코드를 입력해 주세요.');
        if (!code) return;
        const token = await user.getIdToken();
        await request('confirm','X-Wiki-Authorization',token,{token:code.trim()});
        const {data,error:lookupError} = await authClient.getUser();
        authError(lookupError);
        this.publish(wikiUser(data.user));
    }
}

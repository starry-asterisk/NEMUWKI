import {HostedWikiClient,LegacyWikiData} from '/js/wiki-backend.js?_v=auth1';
import {apiSettings} from '/next/api-settings.js?_v=auth1';

const loadFirebase = () => import('/js/firebase-browser-session.js');
const transfersEnabled = apiSettings.authMode === 'supabase';
const migrated = (transfersEnabled || apiSettings.authMode === 'supabase-no-bridge')
    ? new (await import('/js/supabase-auth.js')).WikiAuth(loadFirebase,{transfersEnabled})
    : null;
const legacyAuth = migrated ? null : await loadFirebase();
const legacySdk = migrated ? null : await import('https://www.gstatic.com/firebasejs/10.8.0/firebase-auth.js');
const auth = legacyAuth?.legacyAuth;
const client = new HostedWikiClient(() => migrated ? migrated.user : auth.currentUser,
    () => migrated ? migrated.ready : auth.authStateReady());
const fb = new LegacyWikiData(client);
let unsubscribe;
const watchAuth = callback => {
    unsubscribe?.();
    unsubscribe = migrated ? migrated.watch(callback) : legacySdk.onAuthStateChanged(auth,callback);
};

Object.assign(fb.auth,{
    async login(email,password) {
        if (!migrated) return legacySdk.signInWithEmailAndPassword(auth,email,password);
        const user = await migrated.login(email,password);
        if (user && !user.migrated && !(await client.call('read','users',{id:user.uid}))) {
            await client.call('provision','users');
        }
        return user;
    },
    logout:() => migrated ? migrated.logout() : legacyAuth.signOut(auth),
    check:(signedIn,signedOut) => watchAuth(user => user ? signedIn(user) : signedOut()),
    checkAdmin:callback => watchAuth(async user => {
        if (!user) return callback(false,user);
        try {
            const profile = await fb.auth.getUser(user.uid);
            return callback(profile.data()?.level === 0,user);
        } catch {
            return callback(false,user);
        }
    }),
    async signup(email,password) {
        if (migrated) {
            const user = await migrated.signup(email,password);
            if (migrated.user?.uid === user?.uid && user) await client.call('provision','users');
            return user;
        }
        const {user} = await legacySdk.createUserWithEmailAndPassword(auth,email,password);
        await client.call('provision','users');
        return user;
    },
    getAuth:() => migrated ? migrated.user : auth.currentUser,
    sendPasswordResetEmail:email => migrated ? migrated.sendPasswordResetEmail(email) : legacySdk.sendPasswordResetEmail(auth,email),
    sendEmailVerification:() => migrated ? migrated.sendEmailVerification() : legacySdk.sendEmailVerification(auth.currentUser)
});
window.firebase = fb;
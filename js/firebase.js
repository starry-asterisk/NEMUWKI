import {HostedWikiClient,LegacyWikiData} from '/js/wiki-backend.js?_v=auth3';
import {WikiAuth} from '/js/supabase-auth.js?_v=auth4';

const loadFirebase = () => import('/js/firebase-browser-session.js');
const auth = new WikiAuth(loadFirebase);
const client = new HostedWikiClient(() => auth.user,() => auth.ready);
const fb = new LegacyWikiData(client);
let unsubscribe;
const watchAuth = callback => {
    unsubscribe?.();
    unsubscribe = auth.watch(callback);
};

Object.assign(fb.auth,{
    async login(email,password) {
        const user = await auth.login(email,password);
        if (user && !user.migrated && !(await client.call('read','users',{id:user.uid}))) {
            await client.call('provision','users');
        }
        return user;
    },
    logout:() => auth.logout(),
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
        const user = await auth.signup(email,password);
        if (user && !user.emailVerificationPending && auth.user?.uid === user.uid) {
            await client.call('provision','users');
        }
        return user;
    },
    getAuth:() => auth.user,
    sendPasswordResetEmail:email => auth.sendPasswordResetEmail(email),
    sendEmailVerification:() => auth.sendEmailVerification()
});
window.firebase = fb;

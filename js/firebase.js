import {initializeApp} from 'https://www.gstatic.com/firebasejs/10.8.0/firebase-app.js';
import {getAuth,signInWithEmailAndPassword,signOut,onAuthStateChanged,createUserWithEmailAndPassword,
    sendPasswordResetEmail,sendEmailVerification} from 'https://www.gstatic.com/firebasejs/10.8.0/firebase-auth.js';
import {HostedWikiClient,LegacyWikiData} from '/js/wiki-backend.js?_v=gateway1';

const app = initializeApp({
    apiKey:'AIzaSyBm2NkGGMEo_TN0u7VRgNhZmTvflJlfOzY',
    authDomain:'nemuwiki-f3a72.firebaseapp.com',
    projectId:'nemuwiki-f3a72',
    appId:'1:125964020971:web:63803427ae9165e43e22ae'
});
const auth = getAuth(app);
const client = new HostedWikiClient(() => auth.currentUser, () => auth.authStateReady());
const fb = new LegacyWikiData(client);
let unsubscribe;
const watchAuth = callback => {
    unsubscribe?.();
    unsubscribe = onAuthStateChanged(auth,callback);
};

Object.assign(fb.auth,{
    login:(email,password) => signInWithEmailAndPassword(auth,email,password),
    logout:() => signOut(auth),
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
        const {user} = await createUserWithEmailAndPassword(auth,email,password);
        await client.call('provision','users');
        return user;
    },
    getAuth:() => auth.currentUser,
    sendPasswordResetEmail:email => sendPasswordResetEmail(auth,email),
    sendEmailVerification:() => sendEmailVerification(auth.currentUser)
});
window.firebase = fb;
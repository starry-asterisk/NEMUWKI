import {initializeApp} from 'https://www.gstatic.com/firebasejs/10.8.0/firebase-app.js';
import {getAuth,signOut} from 'https://www.gstatic.com/firebasejs/10.8.0/firebase-auth.js';

export {signOut};

const app = initializeApp({
    apiKey:'AIzaSyBm2NkGGMEo_TN0u7VRgNhZmTvflJlfOzY',
    authDomain:'nemuwiki-f3a72.firebaseapp.com',
    projectId:'nemuwiki-f3a72',
    appId:'1:125964020971:web:63803427ae9165e43e22ae'
});
export const legacyAuth = getAuth(app);

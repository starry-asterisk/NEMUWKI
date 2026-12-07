import '/js/firebase.js?_v=hosted1';
import {WikiTimestamp} from '/js/wiki-backend.js?_v=hosted1';
import {makeChatBackend} from './chat-firebase.js?_v=hosted1';

const fb = window.firebase;
const add = (...values) => ({method:'add',values});
const remove = (...values) => ({method:'remove',values});
Object.assign(fb,{Timestamp:WikiTimestamp,arrayUnion:add,arrayRemove:remove});
window.chatFb = makeChatBackend(fb);

function setUser(user) {
    currentUser = user;
    window.dispatchEvent(new Event(user ? 'userLoggedIn' : 'userLoggedOut'));
}
fb.auth.check(setUser, () => setUser(null));
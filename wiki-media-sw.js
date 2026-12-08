const storageOrigin = 'https://xnbsnrqffaseonxzwwfv.supabase.co';
const primaryOrigin = 'https://rabbithole.tail7f3936.ts.net';
const imagePath = /^\/storage\/v1\/object\/public\/wiki-media\/([a-f0-9]{64}\.(png|jpg|gif|webp|avif))$/;
let retryPrimaryAt = 0;

self.addEventListener('install', event => event.waitUntil(self.skipWaiting()));
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));
self.addEventListener('fetch', event => {
    if (event.request.method !== 'GET' || event.request.destination !== 'image') return;
    const url = new URL(event.request.url);
    const match = url.origin === storageOrigin && imagePath.exec(url.pathname);
    if (match) event.respondWith(fetchImage(event.request,match[1]));
});

async function fetchImage(request,key) {
    if (Date.now() >= retryPrimaryAt) {
        try {
            const url = new URL('/next/api/media/' + key,primaryOrigin);
            const primary = await fetch(url,{signal:AbortSignal.timeout(2600),credentials:'omit'});
            if (primary.ok) {
                const image = await primary.blob();
                if (image.type.startsWith('image/')) {
                    return new Response(image,{headers:{'Content-Type':image.type,
                        'Cache-Control':'public, max-age=31536000, immutable'}});
                }
            } else if (primary.status >= 500) retryPrimaryAt = Date.now() + 8000;
        } catch {
            retryPrimaryAt = Date.now() + 8000;
        }
    }
    return fetch(request);
}

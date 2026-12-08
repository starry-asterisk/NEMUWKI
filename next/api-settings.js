export const apiSettings = Object.freeze({
    mode: 'primary-with-fallback',
    supabaseOrigin: 'https://xnbsnrqffaseonxzwwfv.supabase.co',
    supabaseKey: 'sb_publishable_5aobo11kq_KW6h3S3NqNvw_c7yngIIf',
    gatewayOrigin: 'https://api.nemuwiki.com',
    primaryOrigin: 'https://rabbithole.tail7f3936.ts.net'
});


export function gatewayLimitReached(response) {
    return response.status === 429 && /^text\/(html|plain)(?:;|$)/i.test(response.headers.get('Content-Type') ?? '');
}

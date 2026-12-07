import { apiSettings } from './api-settings.js?_v=2';

const supabase = {
    origin: 'https://xnbsnrqffaseonxzwwfv.supabase.co',
    key: 'sb_publishable_5aobo11kq_KW6h3S3NqNvw_c7yngIIf'
};

export const localHost = ['127.0.0.1', 'localhost', '[::1]'].includes(globalThis.location?.hostname);

const rpcRoutes = {
    health: () => ['nemuwiki_get_post', { post_id: '' }],
    list: (query, offset) => ['nemuwiki_list_posts', { search_text: query, start_offset: offset }],
    read: id => ['nemuwiki_get_post', { post_id: id }]
};

class ApiUnavailable extends Error {}

export class WikiApi {
    constructor({
        mode = localHost ? 'primary-with-fallback' : apiSettings.mode,
        primaryOrigin = localHost ? globalThis.location.origin : apiSettings.primaryOrigin,
        onSourceChange = () => {},
        fetcher = globalThis.fetch.bind(globalThis),
        now = Date.now
    } = {}) {
        if (!['primary-with-fallback', 'supabase'].includes(mode)) {
            throw new Error('Invalid wiki API mode.');
        }
        this.mode = mode;
        this.primaryOrigin = primaryOrigin;
        this.onSourceChange = onSourceChange;
        this.fetcher = fetcher;
        this.now = now;
        this.retryPrimaryAt = 0;
    }

    health(signal) {
        return this.request('health', [], '/next/api/health', signal);
    }

    list(query, offset, signal) {
        return this.request('list', [query, offset], '/next/api/posts?' + new URLSearchParams({ q: query, offset }), signal);
    }

    read(id, signal) {
        return this.request('read', [id], '/next/api/posts/' + encodeURIComponent(id), signal);
    }

    async request(operation, params, path, signal) {
        if (signal?.aborted) throw signal.reason;
        if (this.mode === 'primary-with-fallback' && this.now() >= this.retryPrimaryAt) {
            try {
                const result = await this.readPrimary(path, operation, signal);
                this.onSourceChange('primary');
                return result;
            } catch (error) {
                if (!(error instanceof ApiUnavailable) || signal?.aborted) throw error;
                this.retryPrimaryAt = this.now() + 20000;
            }
        }

        const [name, data] = rpcRoutes[operation](...params);
        const result = await this.rpc(name, data, signal);
        this.onSourceChange(this.mode === 'supabase' ? 'supabase' : 'fallback');
        return operation === 'health' ? { status: 'ok' } : result;
    }

    async readPrimary(path, operation, signal) {
        const timeout = AbortSignal.timeout(2200);
        const requestSignal = signal ? AbortSignal.any([signal, timeout]) : timeout;
        let response;
        try {
            response = await this.fetcher(new URL(path, this.primaryOrigin), {
                signal: requestSignal, cache: 'no-store', credentials: 'omit'
            });
        } catch (error) {
            if (signal?.aborted) throw signal.reason;
            if (timeout.aborted || error instanceof TypeError) throw new ApiUnavailable();
            throw error;
        }
        if (response.status >= 500) throw new ApiUnavailable();
        if (response.status === 404 && operation === 'read') return null;
        if (!response.ok) throw new Error('Primary API HTTP ' + response.status);
        try {
            return await response.json();
        } catch (error) {
            if (signal?.aborted) throw signal.reason;
            if (timeout.aborted || error instanceof SyntaxError || error instanceof TypeError) {
                throw new ApiUnavailable();
            }
            throw error;
        }
    }

    async rpc(name, data, signal) {
        const timeout = AbortSignal.timeout(8000);
        const response = await this.fetcher(supabase.origin + '/rest/v1/rpc/' + name, {
            method: 'POST',
            signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
            headers: { apikey: supabase.key, 'Content-Type': 'application/json' },
            body: JSON.stringify(data)
        });
        if (!response.ok) throw new Error('Supabase API HTTP ' + response.status);
        return response.json();
    }
}

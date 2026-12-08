import { apiSettings, gatewayLimitReached } from './api-settings.js?_v=gateway1';

const supabase = {
    origin: apiSettings.supabaseOrigin,
    key: apiSettings.supabaseKey
};

export const localHost = ['127.0.0.1', 'localhost', '[::1]'].includes(globalThis.location?.hostname);

const rpcRoutes = {
    health: () => ['nemuwiki_get_post', { post_id: '' }],
    list: (query, offset, sort) => ['nemuwiki_list_posts', {
        search_text: query, start_offset: offset, ...(sort !== undefined && {sort_mode: sort})
    }],
    search: (query, offset, {category, board, sort}) => ['nemuwiki_search_posts', {
        search_text: query, start_offset: offset, category_filter: category, board_filter: board,
        ...(sort !== undefined && {sort_mode: sort})
    }],
    read: id => ['nemuwiki_get_post', { post_id: id }]
};

class ApiUnavailable extends Error {}
class RpcUnavailable extends Error {}

export class WikiApi {
    constructor({
        mode = localHost ? 'primary-with-fallback' : apiSettings.mode,
        gatewayOrigin = localHost ? null : apiSettings.gatewayOrigin,
        primaryOrigin = localHost ? globalThis.location.origin : gatewayOrigin ?? apiSettings.primaryOrigin,
        onSourceChange = () => {},
        fetcher = globalThis.fetch.bind(globalThis),
        now = Date.now
    } = {}) {
        if (!['primary-with-fallback', 'supabase'].includes(mode)) {
            throw new Error('Invalid wiki API mode.');
        }
        this.mode = mode;
        this.primaryOrigin = primaryOrigin;
        this.usesGateway = Boolean(gatewayOrigin && primaryOrigin === gatewayOrigin);
        this.onSourceChange = onSourceChange;
        this.fetcher = fetcher;
        this.now = now;
        this.retryPrimaryAt = 0;
    }

    health(signal) {
        return this.request('health', [], '/next/api/health', signal);
    }

    list(query, offset, signal, {sort} = {}) {
        const params = new URLSearchParams({q: query, offset, ...(sort !== undefined && {sort})});
        return this.request('list', [query, offset, sort], '/next/api/posts?' + params, signal);
    }

    async search(query, offset, signal, {category = '', board = '', sort} = {}) {
        const filters = {category, board, ...(sort !== undefined && {sort})};
        try {
            const result = await this.request('search', [query, offset, filters],
                '/next/api/posts?' + new URLSearchParams({q: query, offset, ...filters}), signal);
            if ((!category && !board) || (result.filters?.category === category && result.filters?.board === board)) return result;
        } catch (error) {
            if (!(error instanceof RpcUnavailable)) throw error;
            if (!category && !board) return this.list(query, offset, signal, {sort});
        }
        const matches = [];
        let cursor = 0;
        while (cursor !== null && matches.length <= offset + 25 && cursor < 2500) {
            const page = await this.list(query, cursor, signal, {sort});
            if (board && page.posts.some(post => !Object.hasOwn(post, 'board_name'))) {
                throw new RpcUnavailable('Board search requires the current search schema.');
            }
            matches.push(...page.posts.filter(post => (!category || post.category === category) &&
                (!board || post.board_name === board || post.board_name_arr?.includes(board))));
            cursor = page.nextOffset;
        }
        return {posts: matches.slice(offset, offset + 25), nextOffset: matches.length > offset + 25 ? offset + 25 : null};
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
        const timeout = AbortSignal.timeout(this.usesGateway ? 8200 : 2200);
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
        if (response.status >= 500 || (this.usesGateway && gatewayLimitReached(response))) throw new ApiUnavailable();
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
        if (response.status === 404) throw new RpcUnavailable('Supabase RPC has not been deployed.');
        if (!response.ok) throw new Error('Supabase API HTTP ' + response.status);
        return response.json();
    }
}

import {apiSettings,gatewayLimitReached} from '../next/api-settings.js?_v=gateway1';

if (globalThis.isSecureContext && ['www.nemuwiki.com','nemuwiki.com'].includes(globalThis.location?.hostname) &&
    navigator.serviceWorker) {
    navigator.serviceWorker.register('/wiki-media-sw.js').catch(() => {});
}

export class WikiApiError extends Error {
    constructor(status, detail) {
        super(detail ?? 'Wiki API HTTP ' + status);
        this.status = status;
        this.code = detail;
    }
}

export class HostedWikiClient {
    constructor(getUser = () => null, waitForSession, {
        settings = apiSettings, fetcher = globalThis.fetch.bind(globalThis), now = Date.now
    } = {}) {
        this.getUser = getUser;
        this.waitForSession = waitForSession;
        this.settings = settings;
        this.fetcher = fetcher;
        this.now = now;
        this.retryPrimaryAt = 0;
    }

    async request(path, {method = 'GET',body,user = this.getUser()} = {}) {
        const image = body instanceof Blob;
        const token = user ? await user.getIdToken() : null;
        const options = {
            method, cache:'no-store', credentials:'omit',
            headers:{
                ...(token && {'X-Firebase-Authorization':'Bearer ' + token}),
                ...(method !== 'GET' && {'X-Wiki-Request-Id':crypto.randomUUID()}),
                ...(image && {'X-Wiki-Upload-Time':String(this.now())}),
                ...(body !== undefined && {'Content-Type':image ? body.type || 'application/octet-stream' : 'application/json'})
            },
            ...(body !== undefined && {body:image ? body : JSON.stringify(body)})
        };

        if (this.settings.mode === 'primary-with-fallback' && this.now() >= this.retryPrimaryAt) {
            const gateway = this.settings.gatewayOrigin;
            const primary = new URL('/next/api/' + path,gateway ?? this.settings.primaryOrigin);
            const timeout = gateway ? (image ? 35000 : 22000) : (image ? 22000 : 7500);
            let response;
            try {
                response = await this.fetcher(primary,{...options,signal:AbortSignal.timeout(timeout)});
            } catch (error) {
                if (!(error instanceof TypeError) && !['TimeoutError','AbortError'].includes(error.name)) throw error;
            }
                        if (response && response.status < 500 && !(gateway && gatewayLimitReached(response)) &&
                !(image && response.status === 404)) {
                if (!response.ok) return this.readResponse(response);
                try { return await this.readResponse(response); }
                catch (error) {
                    if (!(error instanceof SyntaxError || error instanceof TypeError) &&
                        !['TimeoutError','AbortError'].includes(error.name)) throw error;
                }
            }
            this.retryPrimaryAt = this.now() + 6000;
        }

        const cloud = new URL('/functions/v1/wiki/api/' + path,this.settings.supabaseOrigin);
        const response = await this.fetcher(cloud,{
            ...options,signal:AbortSignal.timeout(image ? 22000 : 18000),
            headers:{...options.headers,apikey:this.settings.supabaseKey}
        });
        return this.readResponse(response);
    }

    async readResponse(response) {
        if (!response.ok) {
            const failure = await response.json().catch(() => null);
            throw new WikiApiError(response.status,failure?.error);
        }
        return response.json();
    }

    async uploadImage(file) {
        if (this.waitForSession) await this.waitForSession();
        return this.request('media',{method:'POST',body:file});
    }

    async call(op, group, options) {
        if (this.waitForSession) await this.waitForSession();
        return this.request('legacy',{method:'POST',body:{op,group,options}});
    }
}

export class WikiTimestamp {
    constructor(seconds,nanoseconds = 0) {
        this.seconds = seconds;
        this.nanoseconds = nanoseconds;
    }

    static fromDate(date) {
        const millis = date.getTime();
        const seconds = Math.floor(millis / 1000);
        return new WikiTimestamp(seconds,(millis - seconds * 1000) * 1000000);
    }

    toDate() {
        return new Date(this.seconds * 1000 + this.nanoseconds / 1000000);
    }
}

export function hydrate(value) {
    if (Array.isArray(value)) return value.map(hydrate);
    if (!value || typeof value !== 'object') return value;
    if (Object.keys(value).length === 2 && Number.isFinite(value.seconds) &&
        Number.isFinite(value.nanoseconds)) return new WikiTimestamp(value.seconds,value.nanoseconds);
    return Object.fromEntries(Object.entries(value).map(([key, child]) => [key,hydrate(child)]));
}

function snapshot(row, id = row?.id) {
    return {id,version:row?.version,exists:()=>Boolean(row),data:()=>row ? hydrate(row.data) : undefined};
}

const rowsSnapshot = (rows = []) => {
    const docs = rows.map(row => snapshot(row));
    return {docs,size:docs.length,empty:!docs.length,forEach:fn=>docs.forEach(fn)};
};

function toFilters(search, operator) {
    return Object.entries(search).flatMap(([field,value]) => {
        if (value === '' || value == null) return [];
        const values = typeof value === 'object' ? value : {op:operator,key:value};
        const op = values.op === '==' ? 'equal' : values.op;
        return [{field,op,value:values.key}];
    });
}

export class LegacyWikiData {
    constructor(client) {
        this.client = client;
        this.postVersions = new Map();
        this.listeners = new Set();
        this.post = this.collection('postList',{revision:true});
        this.dialog = this.collection('dialog');
        this.notice = this.collection('notice');
        this.board = this.collection('boardList');
        this.categories = this.collection('categories');
        this.board.query = () => 'boardList';
        this.categories.query = () => 'categories';
        this.notice.getNewest = async () => rowsSnapshot(await client.call('list','notice',{
            filters:[{field:'use',op:'equal',value:true}],limit:1,sort:'recent'
        }));
        this.notice.list = () => this.paginator('notice',{},'equal',25,'recent');
        this.search = {
            list:(search,operator,size)=>this.searchPager(search,size),
            random:()=>client.call('random','postList'),
            async set() {},
            async unset() {}
        };
        this.post.random = this.search.random;
        this.dialogIndex = {
            list:() => {
                let done = false;
                return {next:async () => {
                    if (done) return [];
                    done = true;
                    const rows = await client.call('dialog_index','dialog');
                    const list = [];
                    for (const row of rows) {
                        const index = Number(row.doc_index);
                        if (row.doc_index != null && Number.isInteger(index) && index >= 0 && index < 10000 && !list[index]) list[index] = row;
                        else list.push(row);
                    }
                    return [snapshot({id:'hosted',data:{list:Array.from(list,row=>row ?? {deleted:true})}})];
                }};
            },
            async set() {},
            async unset() {}
        };
        this.storage = {
            getStaticUrl:fileName=>'https://storage.googleapis.com/nemuwiki-f3a72.appspot.com/' + fileName
        };
        this.resources = {
            upload:file=>client.uploadImage(file),
            all:async () => {
                const user = client.getUser();
                if (!user) return rowsSnapshot();
                const records = [];
                for (let offset = 0;;offset += 100) {
                    const page = await client.call('list','resources',{offset,limit:100,filters:[{field:'owner_id',op:'equal',value:user.uid}]});
                    records.push(...page);
                    if (page.length < 100) return rowsSnapshot(records);
                }
            },
            regist:async data=> client.call('create','resources',{id:data.id,data:{
                link:data.link,deletehash:data.deletehash,uploaded_dt:Number(data.datetime) * 1000 || Date.now(),
                size:data.size,mime:data.type,width:data.width,height:data.height
            }}),
            delete:id=>client.call('delete','resources',{id})
        };
        this.history = {
            insertOne:async ({crud,target,text=''}) => this.log({crud,target,text}),
            insertError:async ({type,message,stack}) => this.log({crud:'ERROR',target:type,text:stack || message})
        };
        this.auth = {
            users:search=>this.paginator('users',search,'contains'),
            getUser:async (uid = client.getUser()?.uid) => uid ? snapshot(await client.call('read','users',{id:uid}),uid) : snapshot(),
            updateUser:(id,data)=>client.call('update','users',{id,data})
        };
    }

    async log(data) {
        if (!this.client.getUser()) return;
        try {
            await this.client.call('create','history',{id:crypto.randomUUID(),data:{...data,agent:navigator.userAgent}});
        } catch { /* Logging cannot block the operation that produced it. */ }
    }

    collection(group,{revision = false} = {}) {
        return {
            selectOne:async id => {
                const row = await this.client.call('read',group,{id});
                if (revision && row) this.postVersions.set(id,row.version);
                return snapshot(row,id);
            },
            insertOne:async data=> this.mutate('create',group,'nw-' + crypto.randomUUID(),data),
            updateOne:(id,data)=>this.mutate('update',group,id,data,revision),
            deleteOne:id=>this.mutate('delete',group,id,undefined,revision),
            deleteTemporary:id=>this.mutate('delete',group,id,undefined,revision),
            recover:id=>this.mutate('restore',group,id,undefined,revision),
            list:(search = {},hidden = false,operator = 'contains')=> {
                if (group === 'postList') return this.paginator(group,{...search,...(hidden !== null && {hidden:{op:'equal',key:hidden}})},operator);
                return this.listSnapshot(group);
            },
            list_paginator:search=>this.paginator(group,search,'contains')
        };
    }

    async mutate(op,group,id,data,revision) {
        let version = revision ? this.postVersions.get(id) : undefined;
        if (revision && version === undefined) version = (await this.post.selectOne(id)).version;
        const result = await this.client.call(op,group,{id,data,version});
        if (result?.version !== undefined) this.postVersions.set(id,result.version);
        for (const listener of this.listeners) if (listener.group === group) listener.refresh();
        return result;
    }

    paginator(group,search = {},operator = 'contains',limit = 25,sort = 'id') {
        let offset = 0;
        let done = false;
        return {next:async () => {
            if (done) return [];
            const rows = await this.client.call('list',group,{offset,limit,sort,filters:toFilters(search,operator)});
            offset += rows.length;
            done = rows.length < limit;
            return rows.map(row=>snapshot(row));
        }};
    }

    async listSnapshot(group) {
        const paginator = this.paginator(group,{},'equal',100);
        const docs = [];
        for (;;) {
            const page = await paginator.next();
            docs.push(...page);
            if (page.length < 100) break;
        }
        return {docs,size:docs.length,empty:!docs.length,forEach:fn=>docs.forEach(fn)};
    }

    searchPager(search = {}, size = 25) {
        const query = search.title_arr?.key ?? search.title_arr ?? search.title?.key ?? search.title ?? '';
        const category = search.category?.key ?? search.category ?? '';
        const board = search.board_name_arr?.key ?? search.board_name_arr ?? search.board_name?.key ?? search.board_name ?? '';
        const author = search.author?.key ?? search.author;
        let returned = [];
        let cursor = 0;
        return {next:async () => {
            while (cursor !== null && returned.length < size) {
                const page = await this.client.call('search','postList',{query,category,board,author,offset:cursor});
                cursor = page.nextOffset;
                returned.push(...page.posts);
            }
            const batch = returned.splice(0,size);
            return batch.map(({id,...data}) => snapshot({id,data}));
        }};
    }

    listen(group,callback) {
        let stopped = false;
        let busy = false;
        let previous = '';
        const refresh = async () => {
            if (stopped || busy) return;
            busy = true;
            try {
                const snapshot = await this.listSnapshot(group);
                const key = JSON.stringify(snapshot.docs.map(doc=>[doc.id,doc.data()]));
                if (stopped || key === previous) return;
                previous = key;
                callback(snapshot);
            } catch (error) {
                console.warn('Could not refresh wiki options.',error?.code);
            } finally {
                busy = false;
            }
        };
        const listener = {group,refresh};
        this.listeners.add(listener);
        refresh();
        const interval = setInterval(() => { if (!document.hidden) refresh(); },60000);
        return () => {
            stopped = true;
            this.listeners.delete(listener);
            clearInterval(interval);
        };
    }
}

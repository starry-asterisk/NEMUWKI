import {hydrate} from '/js/wiki-backend.js?_v=hosted3';

export function makeChatBackend(fb) {
    const getRoom = async id => {
        const room = await fb.client.call('read','chat',{id});
        return room ? {id,...hydrate(room.data)} : null;
    };
    const messageAction = (op,id,data) => fb.client.call(op,'chat',{id,data}).then(hydrate);

    return {
        async createRoom(data) {
            const id = 'nw-' + crypto.randomUUID();
            await fb.client.call('create','chat',{id,data});
            return getRoom(id);
        },
        getRoom,
        sendMessage:(id,data) => messageAction('send_message',id,{...data,id:crypto.randomUUID()}),
        editMessage:(id,messageId,text) => messageAction('edit_message',id,{id:messageId,text}),
        deleteMessage:(id,messageId) => messageAction('delete_message',id,{id:messageId}),
        async getMessagesPaging(id,limit=50) {
            const room = await getRoom(id);
            return room?.messages?.slice(-limit) ?? [];
        },
        getMessages(id,callback) {
            getRoom(id).then(room=>callback(room?.messages ?? [])).catch(error=>console.warn(error.code));
        },
        async getRooms(userId,callback) {
            try {
                const rooms = await fb.client.call('list','chat',{sort:'recent',limit:100});
                callback(rooms.map(row=>({id:row.id,...hydrate(row.data)})));
            } catch (error) {
                console.warn('채팅방 목록을 불러오지 못했습니다.',error.code);
            }
        },
        updateRoom(id,data) {
            const patch = {};
            const arrays = {};
            for (const [key,value] of Object.entries(data)) {
                if (value && ['narrators','speakers'].includes(key) && ['add','remove'].includes(value.method)) arrays[key] = value;
                else patch[key] = value;
            }
            return fb.client.call('update','chat',{id,data:patch,arrays});
        },
        deleteRoom:id => fb.client.call('delete','chat',{id}),
        history:fb.history,
        resources:fb.resources
    };
}
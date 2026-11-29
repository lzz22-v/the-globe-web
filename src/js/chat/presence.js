import { supabase } from '../config/supabase.js';
import { chatState, dom } from './state.js';
import { ICONS } from './utils.js';

export function captureInitialUnreadBaseline() {
    if (!chatState.roomId || !chatState.currentUser.id) return;
    const roomKey = String(chatState.roomId);

    const sessionKey = `chatUnreadSince_${roomKey}`;
    const fromSession = Number(sessionStorage.getItem(sessionKey) || 0);
    if (fromSession > 0) {
        sessionStorage.removeItem(sessionKey);
        chatState.unreadSinceTimestamp = fromSession;
        return;
    }

    try {
        const readKey = `roomLastRead_${chatState.currentUser.id}`;
        const readMap = JSON.parse(localStorage.getItem(readKey) || '{}');
        const lastRead = Number(readMap[roomKey] || 0);
        chatState.unreadSinceTimestamp = lastRead > 0 ? lastRead : null;
    } catch {
        chatState.unreadSinceTimestamp = null;
    }
}

export function removeUnreadDivider() {
    document.getElementById('chat-unread-divider')?.remove();
    chatState.unreadDividerInserted = false;
    chatState.unreadSinceTimestamp = null;
}

export function createUnreadDividerElement() {
    const divider = document.createElement('div');
    divider.id = 'chat-unread-divider';
    divider.className = 'chat-unread-divider';
    divider.setAttribute('role', 'separator');
    divider.setAttribute('aria-label', 'Não lida');
    divider.innerHTML = '<span>Não lida</span>';
    return divider;
}

export function markCurrentRoomAsViewed(timestamp = Date.now()) {
    if (!chatState.roomId || !chatState.currentUser.id) return;
    if (document.visibilityState === 'hidden') return;

    const roomKey = String(chatState.roomId);
    const readKey = `roomLastRead_${chatState.currentUser.id}`;
    const usedKey = `roomLastUsed_${chatState.currentUser.id}`;

    try {
        const readMap = JSON.parse(localStorage.getItem(readKey) || '{}');
        readMap[roomKey] = Math.max(Number(readMap[roomKey] || 0), timestamp);
        localStorage.setItem(readKey, JSON.stringify(readMap));

        const usedMap = JSON.parse(localStorage.getItem(usedKey) || '{}');
        usedMap[roomKey] = Math.max(Number(usedMap[roomKey] || 0), timestamp);
        localStorage.setItem(usedKey, JSON.stringify(usedMap));
    } catch (error) {
        console.warn('Não foi possível atualizar o status de visualização da sala:', error);
    }
}

export function updateMessageAvatars() {
    if (!dom.chatMessagesContainer) return;

    dom.chatMessagesContainer.querySelectorAll('.message-user-avatar[data-user-id]').forEach(avatar => {
        const user = chatState.roomUsers.get(avatar.dataset.userId) || chatState.onlineUsers.get(avatar.dataset.userId);
        if (!user?.avatar) return;

        if (avatar.tagName === 'IMG') {
            if (avatar.src !== user.avatar) avatar.src = user.avatar;
            avatar.alt = `Foto de ${user.name || 'usuário'}`;
            return;
        }

        const image = document.createElement('img');
        image.className = 'message-avatar message-user-avatar';
        image.dataset.userId = avatar.dataset.userId;
        image.src = user.avatar;
        image.alt = `Foto de ${user.name || 'usuário'}`;
        image.loading = 'lazy';
        avatar.replaceWith(image);
    });
}

export function updateMessageSenderNames() {
    if (!dom.chatMessagesContainer) return;
    dom.chatMessagesContainer.querySelectorAll('.message-sender-name[data-user-id]').forEach(label => {
        const user = chatState.roomUsers.get(label.dataset.userId) || chatState.onlineUsers.get(label.dataset.userId);
        if (user?.name) label.textContent = user.name;
    });
}

export function updatePresenceUI() {
    const count = chatState.onlineUsers.size;

    if (dom.roomSubtitle) {
        dom.roomSubtitle.textContent = `${count} membro${count !== 1 ? 's' : ''} online`;
    }

    if (dom.roomMembersAvatars) {
        dom.roomMembersAvatars.innerHTML = '';
        dom.roomMembersAvatars.style.display = 'flex';
        dom.roomMembersAvatars.style.alignItems = 'center';

        const usersArray = Array.from(chatState.onlineUsers.values());
        const displayUsers = usersArray.slice(0, 4);
        const extraCount = usersArray.length - 4;

        displayUsers.forEach((user, index) => {
            const avatarEl = document.createElement('div');
            avatarEl.style.width = '28px';
            avatarEl.style.height = '28px';
            avatarEl.style.borderRadius = '50%';
            avatarEl.style.border = '2px solid #13141a';
            avatarEl.style.marginLeft = index > 0 ? '-8px' : '0';
            avatarEl.style.display = 'inline-flex';
            avatarEl.style.alignItems = 'center';
            avatarEl.style.justifyContent = 'center';
            avatarEl.style.backgroundColor = '#9333ea';
            avatarEl.style.color = '#fff';
            avatarEl.style.fontSize = '11px';
            avatarEl.style.fontWeight = 'bold';
            avatarEl.style.overflow = 'hidden';
            avatarEl.style.zIndex = 10 - index;
            avatarEl.title = user.name;

            if (user.avatar) {
                avatarEl.innerHTML = `<img src="${user.avatar}" alt="${user.name}" style="width:100%; height:100%; object-fit:cover;">`;
            } else {
                avatarEl.innerHTML = ICONS.user;
            }

            dom.roomMembersAvatars.appendChild(avatarEl);
        });

        if (extraCount > 0) {
            const extraEl = document.createElement('div');
            extraEl.style.width = '28px';
            extraEl.style.height = '28px';
            extraEl.style.borderRadius = '50%';
            extraEl.style.border = '2px solid #13141a';
            extraEl.style.marginLeft = '-8px';
            extraEl.style.display = 'inline-flex';
            extraEl.style.alignItems = 'center';
            extraEl.style.justifyContent = 'center';
            extraEl.style.backgroundColor = '#2f334d';
            extraEl.style.color = 'white';
            extraEl.style.fontSize = '10px';
            extraEl.style.fontWeight = 'bold';
            extraEl.style.zIndex = 0;
            extraEl.textContent = `+${extraCount}`;
            dom.roomMembersAvatars.appendChild(extraEl);
        }
    }
}

export function setupPresence({ onPeerLeft, onBroadcastNeeded } = {}) {
    if (!chatState.roomId) return;

    chatState.presenceChannel = supabase.channel(`room_${chatState.roomId}_presence`);

    chatState.presenceChannel
        .on('presence', { event: 'sync' }, () => {
            const state = chatState.presenceChannel.presenceState();
            const uniqueUsers = new Map();

            for (const id in state) {
                state[id].forEach(client => {
                    uniqueUsers.set(client.id, client);
                });
            }

            if (chatState.isMediaBroadcaster && typeof onPeerLeft === 'function') {
                for (const peerId of chatState.hostPeerConnections.keys()) {
                    if (!uniqueUsers.has(peerId)) {
                        onPeerLeft(peerId);
                    }
                }
            }

            chatState.onlineUsers = uniqueUsers;
            if (chatState.isMediaBroadcaster && chatState.activeMedia && typeof onBroadcastNeeded === 'function') {
                for (const peerId of uniqueUsers.keys()) {
                    if (peerId !== chatState.currentUser.id) onBroadcastNeeded(peerId);
                }
            }
            updatePresenceUI();
            updateMessageAvatars();
            updateMessageSenderNames();
        })
        .subscribe(async (status) => {
            if (status === 'SUBSCRIBED') {
                await chatState.presenceChannel.track({
                    id: chatState.currentUser.id,
                    name: chatState.currentUser.name,
                    avatar: chatState.currentUser.avatar
                });
            }
        });
}

export async function loadRoomDetails({ onRoomLoaded } = {}) {
    const { data: room, error } = await supabase
        .from('rooms')
        .select('title, wallpaper_url, invite_code, created_by')
        .eq('id', chatState.roomId)
        .single();

    if (room && !error) {
        chatState.hostUserId = room.created_by;
        chatState.isHost = room.created_by === chatState.currentUser.id;
        if (dom.hostMediaControls) dom.hostMediaControls.classList.remove('hidden');
        if (dom.mediaControlsToggle) dom.mediaControlsToggle.classList.remove('hidden');
        if (typeof onRoomLoaded === 'function') onRoomLoaded();
        if (dom.roomTitle) dom.roomTitle.textContent = room.title;

        if (dom.roomInviteCode) {
            dom.roomInviteCode.textContent = room.invite_code || '------';
        }

        if (dom.btnCopyInvite && room.invite_code) {
            dom.btnCopyInvite.addEventListener('click', async () => {
                try {
                    await navigator.clipboard.writeText(room.invite_code);
                    if (dom.inviteCopyIcon) dom.inviteCopyIcon.classList.add('hidden');
                    if (dom.inviteCopyFeedback) dom.inviteCopyFeedback.classList.remove('hidden');
                    setTimeout(() => {
                        if (dom.inviteCopyFeedback) dom.inviteCopyFeedback.classList.add('hidden');
                        if (dom.inviteCopyIcon) dom.inviteCopyIcon.classList.remove('hidden');
                    }, 1800);
                } catch {}
            });
        }

        if (room.wallpaper_url && dom.chatMessagesContainer) {
            dom.chatMessagesContainer.style.backgroundImage = `linear-gradient(rgba(19, 20, 26, 0.75), rgba(19, 20, 26, 0.75)), url('${room.wallpaper_url}')`;
            dom.chatMessagesContainer.style.backgroundSize = 'cover';
            dom.chatMessagesContainer.style.backgroundPosition = 'center';
            dom.chatMessagesContainer.style.backgroundRepeat = 'no-repeat';
        }
    }
}

export async function loadRoomUserProfiles() {
    if (!chatState.roomId) return;
    const { data, error } = await supabase.rpc('get_room_user_profiles', { p_room_id: chatState.roomId });
    if (error) {
        console.error('Não foi possível carregar os nomes dos integrantes da sala. Verifique se a migração de perfis foi aplicada.', error);
        return;
    }
    (data || []).forEach(profile => chatState.roomUsers.set(profile.user_id, {
        id: profile.user_id,
        name: profile.display_name || 'Usuário',
        avatar: profile.avatar_url || null
    }));
    chatState.roomUsers.set(chatState.currentUser.id, {
        id: chatState.currentUser.id,
        name: chatState.currentUser.name,
        avatar: chatState.currentUser.avatar
    });
    updateMessageAvatars();
    updateMessageSenderNames();
}
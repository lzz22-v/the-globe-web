import { supabase } from '../config/supabase.js';
import {
    chatState,
    uiState,
    dom,
    MESSAGES_PAGE_SIZE,
    MESSAGE_GROUP_WINDOW_MS
} from './state.js';
import { ICONS, escapeHtml, classifyMessageStyle } from './utils.js';
import { createUnreadDividerElement, markCurrentRoomAsViewed } from './presence.js';
import {
    formatMessageContentWithMentions,
    captureMessageStylePrefix,
    updateMessageStylePreview,
    focusCharacterInRoomList,
    closeMentionDropdown,
    renderMentionDropdown,
    updateMentionAutocomplete,
    selectMentionCharacter
} from './mentions.js';
import {
    getSortedCharacters,
    renderDeck,
    updateInputUI,
    setActiveCharacterPage,
    hydrateCharacterAvatarBatch,
    showCharacterProfile,
    syncRoomCharacters
} from './characters.js';

const MESSAGE_BASE_SELECT = `
    id, content, created_at, user_id, is_encenacao,
    characters ( id, name, avatar_url, color, initials )
`;
const MESSAGE_FEATURE_SELECT = `
    id, content, created_at, user_id, is_encenacao, reply_to_id, deleted_at,
    characters ( id, name, avatar_url, color, initials )
`;

function isOptionalMessageSchemaError(error) {
    const details = `${error?.code || ''} ${error?.message || ''} ${error?.details || ''}`.toLowerCase();
    return /42703|pgrst200|pgrst204|reply_to_id|deleted_at|relationship.*messages|schema cache/.test(details);
}

async function queryRoomMessages({ since = null, before = null, limit = null, ascending = true } = {}) {
    const runQuery = async select => {
        let query = supabase
            .from('messages')
            .select(select)
            .eq('room_id', chatState.roomId);

        if (since) query = query.gte('created_at', since);
        if (before?.created_at && before?.id) {
            query = query.or(`created_at.lt."${before.created_at}",and(created_at.eq."${before.created_at}",id.lt."${before.id}")`);
        } else if (before?.created_at) {
            query = query.lt('created_at', before.created_at);
        }

        query = query
            .order('created_at', { ascending })
            .order('id', { ascending });

        if (limit) query = query.limit(limit);
        return query;
    };

    let result = await runQuery(MESSAGE_FEATURE_SELECT);
    if (result.error && isOptionalMessageSchemaError(result.error)) {
        console.warn('Campos de resposta/exclusão ainda não disponíveis; carregando mensagens sem esses recursos.');
        result = await runQuery(MESSAGE_BASE_SELECT);
    }
    return result;
}

async function hydrateMessageReplies(messages) {
    if (!messages?.length) return;

    const messageById = new Map(chatState.messagesById);
    messages.forEach(message => {
        if (message.id) messageById.set(String(message.id), message);
    });
    const missingReplyIds = [...new Set(messages
        .map(message => message.reply_to_id)
        .filter(id => id && !messageById.has(String(id))))];

    if (missingReplyIds.length) {
        const { data, error } = await supabase
            .from('messages')
            .select('id, content, user_id, deleted_at')
            .in('id', missingReplyIds);
        if (error) console.error('Não foi possível carregar as mensagens respondidas:', error);
        (data || []).forEach(message => messageById.set(String(message.id), message));
    }

    messages.forEach(message => {
        if (message.reply_to_id) message.reply = messageById.get(String(message.reply_to_id)) || null;
    });
}

function updateOldestCursor(messages) {
    if (!messages?.length) return;
    const oldest = messages[0];
    if (!oldest?.created_at) return;

    if (!chatState.oldestMessageCursor) {
        chatState.oldestMessageCursor = { created_at: oldest.created_at, id: oldest.id };
        return;
    }

    const currentOldestTs = Date.parse(chatState.oldestMessageCursor.created_at);
    const candidateTs = Date.parse(oldest.created_at);
    if (candidateTs < currentOldestTs || (candidateTs === currentOldestTs && String(oldest.id) < String(chatState.oldestMessageCursor.id))) {
        chatState.oldestMessageCursor = { created_at: oldest.created_at, id: oldest.id };
    }
}

function showOlderMessagesLoader() {
    if (!dom.chatMessagesContainer) return;
    let loader = document.getElementById('older-messages-loader');
    if (!loader) {
        loader = document.createElement('div');
        loader.id = 'older-messages-loader';
        loader.setAttribute('role', 'status');
        loader.setAttribute('aria-live', 'polite');
        loader.style.cssText = 'display:flex;align-items:center;justify-content:center;gap:8px;padding:12px 16px;margin:0 auto 12px;width:fit-content;border-radius:999px;background:rgba(24,25,36,0.92);border:1px solid #2f334d;color:#c084fc;font-size:12px;font-weight:500;';
        loader.innerHTML = `${ICONS.spinner}<span>Carregando mensagens anteriores...</span>`;
    }
    dom.chatMessagesContainer.insertBefore(loader, dom.chatMessagesContainer.firstChild);
}

export function hideOlderMessagesLoader() {
    document.getElementById('older-messages-loader')?.remove();
}

export function scrollToLatestMessage() {
    if (!dom.chatMessagesContainer) return;
    requestAnimationFrame(() => {
        dom.chatMessagesContainer.scrollTop = dom.chatMessagesContainer.scrollHeight;
        requestAnimationFrame(() => {
            dom.chatMessagesContainer.scrollTop = dom.chatMessagesContainer.scrollHeight;
        });
    });
}

function rememberMessageTimestamp(value) {
    const timestamp = Date.parse(value);
    if (Number.isFinite(timestamp)) {
        chatState.latestMessageTimestamp = Math.max(chatState.latestMessageTimestamp, timestamp);
    }
}

function getMessageSenderIdentityKey(msg) {
    const userId = String(msg?.user_id || '');
    const charId = msg?.is_encenacao && msg?.characters?.id
        ? String(msg.characters.id)
        : (msg?.is_encenacao && msg?.character_id ? String(msg.character_id) : 'user');
    return `${userId}:${charId}`;
}

export function syncMessageGroupingInContainer(container) {
    if (!container) return;
    const items = Array.from(container.children).filter(el => el.classList?.contains('chat-message-item'));

    items.forEach((currentEl, index) => {
        const prevEl = items[index - 1] || null;
        const nextEl = items[index + 1] || null;

        const currentIdentity = currentEl.dataset.senderIdentity || '';
        const currentTs = Number(currentEl.dataset.createdAt || 0);
        const currentHasReply = currentEl.dataset.hasReply === 'true';

        const prevSameSender = Boolean(
            prevEl
            && !currentHasReply
            && prevEl.dataset.senderIdentity === currentIdentity
            && (currentTs - Number(prevEl.dataset.createdAt || 0)) >= 0
            && (currentTs - Number(prevEl.dataset.createdAt || 0)) <= MESSAGE_GROUP_WINDOW_MS
        );

        const nextSameSender = Boolean(
            nextEl
            && nextEl.dataset.hasReply !== 'true'
            && nextEl.dataset.senderIdentity === currentIdentity
            && (Number(nextEl.dataset.createdAt || 0) - currentTs) >= 0
            && (Number(nextEl.dataset.createdAt || 0) - currentTs) <= MESSAGE_GROUP_WINDOW_MS
        );

        currentEl.classList.toggle('is-grouped-prev', prevSameSender);
        currentEl.classList.toggle('is-grouped-next', nextSameSender);
    });
}

export function appendMessageToUI(msg, { container = dom.chatMessagesContainer, skipScroll = false } = {}) {
    if (!container) return;
    if (msg.id) {
        const msgKey = String(msg.id);
        chatState.messagesById.set(msgKey, msg);
        if (chatState.renderedMessageIds.has(msgKey)) return;
        chatState.renderedMessageIds.add(msgKey);
    }
    rememberMessageTimestamp(msg.created_at);
    const msgTs = Date.parse(msg.created_at);
    markCurrentRoomAsViewed(Math.max(Date.now(), Number.isFinite(msgTs) ? msgTs : 0));

    const isMine = msg.user_id === chatState.currentUser.id;
    const time = new Date(msg.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const char = msg.characters;
    const isDeleted = Boolean(msg.deleted_at);
    const presentation = classifyMessageStyle(msg.content);
    const messageText = isDeleted
        ? 'Esta mensagem foi apagada'
        : `${presentation.label ? `<span class="message-kind-label">${escapeHtml(presentation.label)}</span>` : ''}${formatMessageContentWithMentions(presentation.content)}`;

    const msgElement = document.createElement('div');
    msgElement.className = `chat-message-item ${isMine ? 'is-mine' : 'is-other'}`;
    if (msg.id) msgElement.dataset.messageId = String(msg.id);
    msgElement.dataset.createdAt = String(Date.parse(msg.created_at) || 0);
    msgElement.dataset.senderIdentity = getMessageSenderIdentityKey(msg);
    msgElement.dataset.hasReply = msg.reply ? 'true' : 'false';

    const onlineSender = chatState.onlineUsers.get(msg.user_id);
    const senderProfile = chatState.roomUsers.get(msg.user_id) || onlineSender;
    const senderName = isMine ? chatState.currentUser.name : (senderProfile?.name || 'Usuário');
    const isCharacterMessage = Boolean(msg.is_encenacao && char);
    const senderAvatar = isCharacterMessage
        ? char.avatar_url
        : (isMine ? chatState.currentUser.avatar : senderProfile?.avatar);
    const senderInitials = msg.is_encenacao && char
        ? (char.initials || char.name.substring(0, 2).toUpperCase())
        : senderName.substring(0, 2).toUpperCase();
    const avatarAlt = isCharacterMessage ? `Foto de ${char.name}` : `Foto de ${senderName}`;
    const avatarContent = senderAvatar
        ? `<img class="message-avatar${isCharacterMessage ? '' : ' message-user-avatar'}" src="${senderAvatar}" alt="${avatarAlt}" ${isCharacterMessage ? '' : `data-user-id="${msg.user_id}"`} loading="lazy" style="width:36px; height:36px; border-radius:50%; object-fit:cover;">`
        : `<div class="message-avatar message-avatar-fallback${isCharacterMessage ? '' : ' message-user-avatar'}" ${isCharacterMessage ? 'aria-hidden="true"' : `data-user-id="${msg.user_id}"`} style="width:36px; height:36px; border-radius:50%; background:#282436; color:${char?.color || '#c084fc'}; display:flex; align-items:center; justify-content:center; font-size:12px; font-weight:bold;">${isCharacterMessage ? senderInitials : ICONS.user}</div>`;
    const avatarHTML = isCharacterMessage
        ? `<button type="button" class="message-avatar-button" data-character-id="${char.id}" aria-label="Abrir perfil de ${char.name}" title="Ver perfil de ${char.name}" style="background:none; border:none; cursor:pointer; padding:0; outline:none;">${avatarContent}</button>`
        : avatarContent;
    let headerHTML = '';
    const characterColor = /^#[\da-f]{3,8}$/i.test(String(char?.color || '')) ? char.color : '#9B30FF';
    const bubbleStyle = isCharacterMessage
        ? `background-color: ${char.color}; color: #fff;`
        : (isMine ? `background-color: #9B30FF; color: #fff;` : `background-color: #1a1b26; color: #d4d4d8; border: 1px solid #2f334d;`);

    if (msg.is_encenacao && char) {
        if (!isMine) {
            headerHTML = `<div class="message-sender-header" style="font-size: 12px; color: #a1a1aa; margin-bottom: 4px; display: flex; align-items: center; gap: 6px;"><span style="width: 8px; height: 8px; border-radius: 50%; background-color: ${char.color};"></span><strong style="color: #ffffff;">${char.name}</strong> · <span class="message-sender-name" data-user-id="${msg.user_id}">${escapeHtml(senderName)}</span></div>`;
        } else {
            headerHTML = `<div class="message-sender-header" style="font-size: 12px; color: #a1a1aa; margin-bottom: 4px; display: flex; align-items: center; gap: 6px; justify-content: flex-end;">Você · <strong style="color: #ffffff;">${char.name}</strong><span style="width: 8px; height: 8px; border-radius: 50%; background-color: ${char.color};"></span></div>`;
        }
    } else {
        headerHTML = `<div class="message-sender-header" style="font-size: 12px; color: #a1a1aa; margin-bottom: 4px;">${isMine ? 'Você' : `<span class="message-sender-name" data-user-id="${msg.user_id}">${escapeHtml(senderName)}</span>`}</div>`;
    }

    const replyHTML = msg.reply
        ? `<button type="button" class="message-reply-reference" data-reply-id="${escapeHtml(msg.reply.id)}"><strong>${msg.reply.user_id === chatState.currentUser.id ? 'Você' : escapeHtml(chatState.roomUsers.get(msg.reply.user_id)?.name || chatState.onlineUsers.get(msg.reply.user_id)?.name || 'Integrante')}</strong><span>${msg.reply.deleted_at ? 'Esta mensagem foi apagada' : escapeHtml(msg.reply.content || '')}</span></button>`
        : '';

    msgElement.innerHTML = `<div class="message-layout-row" style="flex-direction: ${isMine ? 'row-reverse' : 'row'};">${avatarHTML}<div class="message-layout-column" style="align-items: ${isMine ? 'flex-end' : 'flex-start'};">${headerHTML}${replyHTML}<div class="message-bubble${isDeleted ? ' is-deleted' : ''}" data-message-type="${isDeleted ? 'deleted' : presentation.type}" style="--message-accent: ${characterColor}; ${bubbleStyle}">${messageText}</div><span class="message-timestamp">${time}</span></div></div>`;

    const timestamp = Number(msgElement.dataset.createdAt);
    const nextMessage = Array.from(container.children).find(element =>
        element.dataset.messageId && Number(element.dataset.createdAt || 0) > timestamp
    );

    const isUnreadFromOther = !isMine
        && !chatState.unreadDividerInserted
        && Number.isFinite(chatState.unreadSinceTimestamp)
        && chatState.unreadSinceTimestamp > 0
        && timestamp > chatState.unreadSinceTimestamp;

    if (isUnreadFromOther) {
        chatState.unreadDividerInserted = true;
        container.insertBefore(createUnreadDividerElement(), nextMessage || null);
    }

    container.insertBefore(msgElement, nextMessage || null);
    syncMessageGroupingInContainer(container);
    if (!skipScroll) scrollToLatestMessage();
}

export function renderAllMessages(messages) {
    if (!dom.chatMessagesContainer) return;

    const fragment = document.createDocumentFragment();
    messages.forEach(msg => appendMessageToUI(msg, { container: fragment, skipScroll: true }));
    dom.chatMessagesContainer.replaceChildren(fragment);
    syncMessageGroupingInContainer(dom.chatMessagesContainer);
    scrollToLatestMessage();
}

export async function fetchMessages() {
    if (!dom.chatMessagesContainer) return;

    chatState.renderedMessageIds.clear();
    chatState.messagesById.clear();
    chatState.oldestMessageCursor = null;

    const { data, error } = await queryRoomMessages({
        limit: MESSAGES_PAGE_SIZE,
        ascending: false
    });

    if (error) {
        console.error('Erro ao buscar mensagens:', error);
        return;
    }

    const batch = (data || []).reverse();
    chatState.hasMoreOlderMessages = (data || []).length === MESSAGES_PAGE_SIZE;
    updateOldestCursor(batch);

    await hydrateMessageReplies(batch);
    renderAllMessages(batch);
    batch.forEach(msg => rememberMessageTimestamp(msg.created_at));
    chatState.messagesLoaded = true;
    markCurrentRoomAsViewed(Math.max(Date.now(), chatState.latestMessageTimestamp));

    const pendingEvents = chatState.pendingMessageEvents.splice(0);
    pendingEvents.forEach(msg => appendMessageToUI(msg));
    scrollToLatestMessage();
}

export async function loadOlderMessages() {
    if (
        !dom.chatMessagesContainer ||
        !chatState.roomId ||
        !chatState.messagesLoaded ||
        !chatState.hasMoreOlderMessages ||
        chatState.isLoadingOlderMessages ||
        !chatState.oldestMessageCursor
    ) {
        return;
    }

    chatState.isLoadingOlderMessages = true;
    const beforeLoaderScrollHeight = dom.chatMessagesContainer.scrollHeight;
    const beforeLoaderScrollTop = dom.chatMessagesContainer.scrollTop;
    showOlderMessagesLoader();
    dom.chatMessagesContainer.scrollTop = beforeLoaderScrollTop + (dom.chatMessagesContainer.scrollHeight - beforeLoaderScrollHeight);

    try {
        const { data, error } = await queryRoomMessages({
            before: chatState.oldestMessageCursor,
            limit: MESSAGES_PAGE_SIZE,
            ascending: false
        });

        if (error) {
            console.error('Erro ao carregar mensagens anteriores:', error);
            return;
        }

        const rawRows = data || [];
        chatState.hasMoreOlderMessages = rawRows.length === MESSAGES_PAGE_SIZE;

        const olderBatch = rawRows
            .reverse()
            .filter(msg => !msg.id || !chatState.renderedMessageIds.has(String(msg.id)));

        if (!olderBatch.length) return;

        updateOldestCursor(olderBatch);
        await hydrateMessageReplies(olderBatch);

        hideOlderMessagesLoader();
        const previousScrollHeight = dom.chatMessagesContainer.scrollHeight;
        const previousScrollTop = dom.chatMessagesContainer.scrollTop;

        const fragment = document.createDocumentFragment();
        olderBatch.forEach(msg => appendMessageToUI(msg, { container: fragment, skipScroll: true }));
        dom.chatMessagesContainer.insertBefore(fragment, dom.chatMessagesContainer.firstChild);
        syncMessageGroupingInContainer(dom.chatMessagesContainer);

        const addedHeight = dom.chatMessagesContainer.scrollHeight - previousScrollHeight;
        dom.chatMessagesContainer.scrollTop = previousScrollTop + addedHeight;
    } finally {
        hideOlderMessagesLoader();
        chatState.isLoadingOlderMessages = false;
    }
}

export function setupMessageHistoryScroll() {
    if (!dom.chatMessagesContainer) return;

    let touchStartY = null;

    dom.chatMessagesContainer.addEventListener('scroll', () => {
        if (!chatState.messagesLoaded || !chatState.hasMoreOlderMessages || chatState.isLoadingOlderMessages) return;
        if (dom.chatMessagesContainer.scrollTop <= 80) {
            loadOlderMessages();
        }
    }, { passive: true });

    dom.chatMessagesContainer.addEventListener('wheel', event => {
        if (event.deltaY < 0 && dom.chatMessagesContainer.scrollTop <= 0) {
            loadOlderMessages();
        }
    }, { passive: true });

    dom.chatMessagesContainer.addEventListener('touchstart', event => {
        touchStartY = event.touches?.[0]?.clientY ?? null;
    }, { passive: true });

    dom.chatMessagesContainer.addEventListener('touchmove', event => {
        if (touchStartY === null) return;
        const currentY = event.touches?.[0]?.clientY ?? touchStartY;
        if (currentY - touchStartY > 36 && dom.chatMessagesContainer.scrollTop <= 0) {
            touchStartY = null;
            loadOlderMessages();
        }
    }, { passive: true });
}

export async function syncNewMessages() {
    if (!chatState.roomId || !chatState.messagesLoaded) return;

    const since = new Date(Math.max(0, chatState.latestMessageTimestamp - 5000)).toISOString();
    const { data, error } = await queryRoomMessages({ since, ascending: true });

    if (error) {
        console.error('Erro ao sincronizar mensagens recentes:', error);
        return;
    }

    await hydrateMessageReplies(data || []);
    (data || []).forEach(msg => appendMessageToUI(msg));
}

export function startMessageSyncLoop() {
    if (chatState.messageSyncTimer) clearInterval(chatState.messageSyncTimer);
    chatState.messageSyncTimer = null;
    if (document.visibilityState === 'hidden') return;
    chatState.messageSyncTimer = setInterval(() => {
        syncNewMessages();
    }, 10000);
}

export function stopMessageSyncLoop() {
    if (chatState.messageSyncTimer) clearInterval(chatState.messageSyncTimer);
    chatState.messageSyncTimer = null;
}

function closeMessageActionMenu() {
    document.getElementById('message-action-menu')?.remove();
}

function openMessageActionMenu(messageElement, x, y) {
    closeMessageActionMenu();
    const message = chatState.messagesById.get(messageElement.dataset.messageId);
    if (!message || message.deleted_at) return;

    const menu = document.createElement('div');
    menu.className = 'context-menu message-context-menu';
    menu.id = 'message-action-menu';
    menu.style.left = `${Math.max(8, Math.min(x, window.innerWidth - 190))}px`;
    menu.style.top = `${Math.max(8, Math.min(y, window.innerHeight - 100))}px`;
    menu.innerHTML = `<button type="button" class="context-menu-item" data-action="reply">Responder</button>${message.user_id === chatState.currentUser.id ? '<button type="button" class="context-menu-item danger" data-action="delete">Excluir mensagem</button>' : ''}`;
    document.body.appendChild(menu);
    menu.addEventListener('click', async event => {
        const action = event.target.closest('[data-action]')?.dataset.action;
        closeMessageActionMenu();
        if (action === 'reply') setReplyTarget(message);
        if (action === 'delete') await deleteOwnMessage(message);
    });
}

function setReplyTarget(message) {
    chatState.replyTarget = message;
    const sender = message.user_id === chatState.currentUser.id
        ? 'Você'
        : (chatState.roomUsers.get(message.user_id)?.name || chatState.onlineUsers.get(message.user_id)?.name || 'Integrante');
    dom.replyComposerName.textContent = sender;
    dom.replyComposerText.textContent = message.content;
    dom.replyComposer.classList.remove('hidden');
    dom.chatInput?.focus();
}

function clearReplyTarget() {
    chatState.replyTarget = null;
    dom.replyComposer?.classList.add('hidden');
    if (dom.replyComposerName) dom.replyComposerName.textContent = '';
    if (dom.replyComposerText) dom.replyComposerText.textContent = '';
}

async function deleteOwnMessage(message) {
    const { data, error } = await supabase.rpc('delete_own_room_message', { p_message_id: message.id });
    if (error) {
        console.error('Falha ao excluir mensagem:', error);
        alert('Não foi possível apagar a mensagem. Verifique se a migration de mensagens foi aplicada no Supabase.');
        return;
    }
    const updated = Array.isArray(data) ? data[0] : data;
    if (updated) applyMessageUpdate(updated);
}

function applyMessageUpdate(updated) {
    if (!updated?.id) return;
    const id = String(updated.id);
    const message = { ...(chatState.messagesById.get(id) || {}), ...updated };
    chatState.messagesById.set(id, message);

    const element = Array.from(dom.chatMessagesContainer?.children || []).find(item => item.dataset.messageId === id);
    if (element && message.deleted_at) {
        const bubble = element.querySelector('.message-bubble');
        if (bubble) {
            bubble.textContent = 'Esta mensagem foi apagada';
            bubble.classList.add('is-deleted');
        }
        element.dataset.deleted = 'true';
    }

    dom.chatMessagesContainer?.querySelectorAll('.message-reply-reference').forEach(reference => {
        if (reference.dataset.replyId === id && message.deleted_at) {
            const preview = reference.querySelector('span');
            if (preview) preview.textContent = 'Esta mensagem foi apagada';
        }
    });
}

async function processIncomingMessage(newMsg) {
    if (newMsg.character_id && !newMsg.characters) {
        const cachedChar = chatState.roomCharacters.find(c => c.id === newMsg.character_id);
        if (cachedChar) {
            newMsg.characters = {
                id: cachedChar.id,
                name: cachedChar.name,
                avatar_url: cachedChar.avatar,
                color: cachedChar.color,
                initials: cachedChar.initials
            };
        } else {
            const { data: charData } = await supabase
                .from('characters')
                .select('id, name, avatar_url, color, initials')
                .eq('id', newMsg.character_id)
                .single();
            newMsg.characters = charData;
        }
    }
    if (newMsg.reply_to_id && !newMsg.reply) {
        const cachedReply = chatState.messagesById.get(String(newMsg.reply_to_id));
        if (cachedReply) {
            newMsg.reply = {
                id: cachedReply.id,
                content: cachedReply.content,
                user_id: cachedReply.user_id,
                deleted_at: cachedReply.deleted_at
            };
        } else {
            const { data: reply } = await supabase
                .from('messages')
                .select('id, content, user_id, deleted_at')
                .eq('id', newMsg.reply_to_id)
                .maybeSingle();
            newMsg.reply = reply;
        }
    }
    const charData = newMsg.characters;
    if (charData && !chatState.roomCharacters.some(character => character.id === charData.id)) {
        chatState.roomCharacters.push({
            id: charData.id,
            name: charData.name,
            avatar: charData.avatar_url,
            initials: charData.initials || charData.name.substring(0, 2).toUpperCase(),
            color: charData.color || '#9333ea',
            description: ''
        });
    }

    if (chatState.messagesLoaded) {
        appendMessageToUI(newMsg);
    } else {
        chatState.pendingMessageEvents.push(newMsg);
    }
}

function handleTypingEvent(payload) {
    if (!payload || payload.user_id === chatState.currentUser.id) return;

    if (payload.typing) {
        chatState.typingUsers.set(payload.user_id, {
            name: payload.user_name || 'Alguém',
            expiresAt: Date.now() + 2800
        });
    } else {
        chatState.typingUsers.delete(payload.user_id);
    }
    clearTimeout(chatState.typingCleanupTimer);
    chatState.typingCleanupTimer = setTimeout(renderTypingIndicator, 2900);
    renderTypingIndicator();
}

function renderTypingIndicator() {
    if (!dom.typingIndicator) return;
    const now = Date.now();
    for (const [userId, user] of chatState.typingUsers) {
        if (user.expiresAt <= now) chatState.typingUsers.delete(userId);
    }

    const names = [...chatState.typingUsers.values()].map(user => user.name);
    if (!names.length) {
        dom.typingIndicator.classList.add('hidden');
        dom.typingIndicator.textContent = '';
        return;
    }

    dom.typingIndicator.textContent = names.length === 1
        ? `${names[0]} está digitando…`
        : `${names.slice(0, 2).join(' e ')} estão digitando…`;
    dom.typingIndicator.classList.remove('hidden');
}

async function sendTypingEvent(isTyping) {
    if (!chatState.messageSubscription || !chatState.messageRealtimeConnected) return;
    try {
        const result = await chatState.messageSubscription.send({
            type: 'broadcast',
            event: 'typing',
            payload: {
                user_id: chatState.currentUser.id,
                user_name: chatState.currentUser.name,
                typing: isTyping
            }
        });
        const status = typeof result === 'string' ? result : result?.status;
        if (status !== 'ok') console.error('Falha ao enviar indicador de digitação:', result?.error || result);
    } catch (error) {
        console.error('Falha ao enviar indicador de digitação:', error);
    }
}

export function updateTypingState() {
    if (!dom.chatInput?.value.trim()) {
        clearTimeout(chatState.typingStopTimer);
        sendTypingEvent(false);
        return;
    }

    const now = Date.now();
    if (now - chatState.lastTypingBroadcastAt >= 700) {
        chatState.lastTypingBroadcastAt = now;
        sendTypingEvent(true);
    }

    clearTimeout(chatState.typingStopTimer);
    chatState.typingStopTimer = setTimeout(() => sendTypingEvent(false), 1600);
}

async function broadcastMessage(message) {
    if (!chatState.messageRealtimeConnected || !chatState.messageSubscription) {
        chatState.pendingMessageBroadcasts.push(message);
        return;
    }

    const result = await chatState.messageSubscription.send({
        type: 'broadcast',
        event: 'new_message',
        payload: { message }
    });
    const status = typeof result === 'string' ? result : result?.status;
    if (status !== 'ok') {
        chatState.pendingMessageBroadcasts.unshift(message);
        console.error('Falha no broadcast da mensagem:', result?.error || result);
        return false;
    }
    return true;
}

async function flushPendingMessageBroadcasts() {
    while (chatState.messageRealtimeConnected && chatState.pendingMessageBroadcasts.length) {
        const message = chatState.pendingMessageBroadcasts.shift();
        const sent = await broadcastMessage(message);
        if (!sent) break;
    }
}

export function subscribeToMessages() {
    if (chatState.messageSubscription) return;

    const refreshMentionsCallback = () => updateMentionAutocomplete({
        getSortedCharacters,
        onSelectCharacter: handleSelectMentionCharacter
    });

    chatState.messageSubscription = supabase
        .channel(`room_${chatState.roomId}_messages`, {
            config: { broadcast: { ack: true, self: false } }
        })
        .on('broadcast', { event: 'new_message' }, ({ payload }) => {
            if (payload?.message) processIncomingMessage(payload.message);
        })
        .on('broadcast', { event: 'typing' }, ({ payload }) => handleTypingEvent(payload))
        .on('broadcast', { event: 'room_characters_changed' }, () => {
            syncRoomCharacters({ onMentionUpdate: refreshMentionsCallback });
        })
        .on('postgres_changes', {
            event: '*', schema: 'public', table: 'room_characters',
            filter: `room_id=eq.${chatState.roomId}`
        }, () => {
            syncRoomCharacters({ onMentionUpdate: refreshMentionsCallback });
        })
        .on('postgres_changes', {
            event: 'INSERT',
            schema: 'public',
            table: 'messages',
            filter: `room_id=eq.${chatState.roomId}`
        }, payload => {
            processIncomingMessage(payload.new);
        })
        .on('postgres_changes', {
            event: 'UPDATE', schema: 'public', table: 'messages',
            filter: `room_id=eq.${chatState.roomId}`
        }, payload => applyMessageUpdate(payload.new))
        .subscribe((status, error) => {
            chatState.messageRealtimeConnected = status === 'SUBSCRIBED';
            if (status === 'SUBSCRIBED') {
                flushPendingMessageBroadcasts();
                if (chatState.messagesLoaded) syncNewMessages();
            }
            if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
                console.error('Falha na assinatura de mensagens em tempo real:', status, error);
                syncNewMessages();
            }
        });
}

function handleSelectMentionCharacter(character) {
    selectMentionCharacter(character, { onAfterSelect: updateTypingState });
}

export async function sendMessage() {
    const messageBody = dom.chatInput.value.trim();
    if (!messageBody || !chatState.roomId) return;
    const messagePrefix = uiState.composerMessagePrefix;
    const content = `${messagePrefix}${messageBody}`;

    closeMentionDropdown();

    const activeChar = chatState.roomCharacters.find(
        c => c.id === chatState.activeCharacterId && c.ownerId === chatState.currentUser.id
    );
    const replyTarget = chatState.replyTarget;

    dom.chatInput.value = '';
    uiState.composerMessagePrefix = '';
    updateMessageStylePreview();
    clearTimeout(chatState.typingStopTimer);
    sendTypingEvent(false);

    const messageRecord = {
        room_id: chatState.roomId,
        user_id: chatState.currentUser.id,
        character_id: chatState.isEncenacaoEnabled && activeChar ? activeChar.id : null,
        content,
        is_encenacao: chatState.isEncenacaoEnabled && !!activeChar
    };
    const insertRequest = supabase
        .from('messages')
        .insert(replyTarget ? { ...messageRecord, reply_to_id: replyTarget.id } : messageRecord)
        .select(replyTarget
            ? 'id, room_id, user_id, character_id, content, created_at, is_encenacao, reply_to_id, deleted_at'
            : 'id, room_id, user_id, character_id, content, created_at, is_encenacao')
        .single();

    const { data: insertedMessage, error } = await insertRequest;
    if (error && replyTarget && isOptionalMessageSchemaError(error)) {
        dom.chatInput.value = messageBody;
        uiState.composerMessagePrefix = messagePrefix;
        updateMessageStylePreview();
        alert('Para responder mensagens, aplique a migration de respostas no Supabase e tente novamente.');
        return;
    }

    if (error) {
        console.error('Erro ao enviar mensagem:', error);
        dom.chatInput.value = messageBody;
        uiState.composerMessagePrefix = messagePrefix;
        updateMessageStylePreview();
        return;
    }

    const character = chatState.isEncenacaoEnabled && activeChar
        ? {
            id: activeChar.id,
            name: activeChar.name,
            avatar_url: activeChar.avatar,
            color: activeChar.color,
            initials: activeChar.initials
        }
        : null;
    const message = { ...insertedMessage, characters: character };
    if (replyTarget) message.reply = {
        id: replyTarget.id,
        content: replyTarget.content,
        user_id: replyTarget.user_id,
        deleted_at: replyTarget.deleted_at
    };
    clearReplyTarget();
    appendMessageToUI(message);
    await broadcastMessage(message);
}

export function initMessagesUI({ syncMobileViewport } = {}) {
    if (dom.chatInput) {
        dom.chatInput.title = 'Formatos: * ação · ~ sussurro · / pensamento · escreva em MAIÚSCULAS para gritar.';

        const triggerAutocomplete = () => updateMentionAutocomplete({
            getSortedCharacters,
            onSelectCharacter: handleSelectMentionCharacter
        });

        dom.chatInput.addEventListener('input', () => {
            captureMessageStylePrefix();
            updateMessageStylePreview();
            updateTypingState();
            triggerAutocomplete();
        });
        dom.chatInput.addEventListener('click', triggerAutocomplete);
        dom.chatInput.addEventListener('keyup', event => {
            if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) {
                triggerAutocomplete();
            }
        });
        dom.chatInput.addEventListener('focus', () => {
            triggerAutocomplete();
            setTimeout(() => {
                syncMobileViewport?.();
                window.scrollTo(0, 0);
                scrollToLatestMessage();
            }, 300);
        });
        dom.chatInput.addEventListener('blur', () => {
            clearTimeout(chatState.typingStopTimer);
            sendTypingEvent(false);
            setTimeout(() => {
                closeMentionDropdown();
                syncMobileViewport?.();
            }, 180);
        });
        dom.chatInput.addEventListener('keydown', async (e) => {
            if (e.key === 'Backspace' && !dom.chatInput.value && uiState.composerMessagePrefix) {
                e.preventDefault();
                uiState.composerMessagePrefix = '';
                updateMessageStylePreview();
                return;
            }

            if (chatState.mentionMenuOpen && chatState.mentionFilteredCharacters.length) {
                if (e.key === 'ArrowDown') {
                    e.preventDefault();
                    chatState.mentionSelectedIndex = (chatState.mentionSelectedIndex + 1) % chatState.mentionFilteredCharacters.length;
                    renderMentionDropdown({ onSelectCharacter: handleSelectMentionCharacter });
                    return;
                }
                if (e.key === 'ArrowUp') {
                    e.preventDefault();
                    chatState.mentionSelectedIndex = (chatState.mentionSelectedIndex - 1 + chatState.mentionFilteredCharacters.length) % chatState.mentionFilteredCharacters.length;
                    renderMentionDropdown({ onSelectCharacter: handleSelectMentionCharacter });
                    return;
                }
                if (e.key === 'Enter' || e.key === 'Tab') {
                    e.preventDefault();
                    const selected = chatState.mentionFilteredCharacters[chatState.mentionSelectedIndex];
                    if (selected) handleSelectMentionCharacter(selected);
                    return;
                }
                if (e.key === 'Escape') {
                    e.preventDefault();
                    closeMentionDropdown();
                    return;
                }
            }

            if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                await sendMessage();
            }
        });
    }

    dom.btnSend?.addEventListener('click', async (e) => {
        e.preventDefault();
        await sendMessage();
    });

    dom.replyComposerCancel?.addEventListener('click', clearReplyTarget);

    document.addEventListener('click', event => {
        if (!event.target.closest('#message-action-menu')) closeMessageActionMenu();
        if (!event.target.closest('#mention-dropdown') && event.target !== dom.chatInput) closeMentionDropdown();
    });

    if (dom.chatMessagesContainer) {
        const focusDeps = {
            getSortedCharacters,
            renderDeck,
            updateInputUI,
            setActiveCharacterPage,
            hydrateCharacterAvatarBatch
        };

        dom.chatMessagesContainer.addEventListener('click', event => {
            const mentionEl = event.target.closest('.character-mention[data-mention-character-id]');
            if (mentionEl) {
                event.preventDefault();
                event.stopPropagation();
                focusCharacterInRoomList(mentionEl.dataset.mentionCharacterId, focusDeps);
                return;
            }

            const avatarButton = event.target.closest('.message-avatar-button');
            if (avatarButton) showCharacterProfile(avatarButton.dataset.characterId);

            const replyReference = event.target.closest('.message-reply-reference');
            if (replyReference) {
                const target = Array.from(dom.chatMessagesContainer.children).find(
                    item => item.dataset.messageId === replyReference.dataset.replyId
                );
                target?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                target?.classList.add('message-reply-highlight');
                setTimeout(() => target?.classList.remove('message-reply-highlight'), 1200);
            }
        });

        dom.chatMessagesContainer.addEventListener('keydown', event => {
            if (event.key !== 'Enter' && event.key !== ' ') return;
            const mentionEl = event.target.closest('.character-mention[data-mention-character-id]');
            if (!mentionEl) return;
            event.preventDefault();
            focusCharacterInRoomList(mentionEl.dataset.mentionCharacterId, focusDeps);
        });

        dom.chatMessagesContainer.addEventListener('contextmenu', event => {
            const bubble = event.target.closest('.message-bubble');
            const messageElement = bubble?.closest('[data-message-id]');
            if (!bubble || !messageElement) return;
            event.preventDefault();
            openMessageActionMenu(messageElement, event.clientX, event.clientY);
        });
    }
}

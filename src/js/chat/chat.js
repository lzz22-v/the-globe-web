import { supabase } from '../config/supabase.js';
import { chatState, uiState, dom, DEFAULT_AVATAR } from './state.js';
import {
    captureInitialUnreadBaseline,
    removeUnreadDivider,
    markCurrentRoomAsViewed,
    setupPresence,
    loadRoomDetails,
    loadRoomUserProfiles
} from './presence.js';
import { closeMentionDropdown, refreshMessageMentionsInDOM } from './mentions.js';
import {
    fetchRoomCharacters,
    renderDeck,
    updateInputUI,
    removeContextMenu,
    initCharactersUI
} from './characters.js';
import {
    fetchMessages,
    subscribeToMessages,
    setupMessageHistoryScroll,
    startMessageSyncLoop,
    stopMessageSyncLoop,
    syncNewMessages,
    scrollToLatestMessage,
    hideOlderMessagesLoader,
    initMessagesUI
} from './messages.js';
import {
    renderLocalMediaLibrary,
    setupMediaBroadcast,
    closeMediaBroadcast,
    clearLocalMediaAssets,
    closeHostPeerConnection,
    createOfferForViewer,
    initMediaBroadcastUI
} from './media-broadcast.js';

// ==========================================
// VIEWPORT MOBILE / TECLADO VIRTUAL
// ==========================================
let baselineViewportHeight = window.innerHeight;

function syncMobileViewport() {
    const vv = window.visualViewport;
    const height = vv ? vv.height : window.innerHeight;

    if (height > baselineViewportHeight) baselineViewportHeight = height;

    document.documentElement.style.setProperty('--visual-viewport-height', `${height}px`);

    const keyboardOpen = baselineViewportHeight - height > 150;
    document.body.classList.toggle('keyboard-open', keyboardOpen);

    window.scrollTo(0, 0);

    if (keyboardOpen) scrollToLatestMessage();
}

function setupMobileViewportListeners() {
    window.addEventListener('orientationchange', () => {
        setTimeout(() => {
            baselineViewportHeight = window.visualViewport?.height || window.innerHeight;
            syncMobileViewport();
        }, 300);
    });

    syncMobileViewport();
    window.visualViewport?.addEventListener('resize', syncMobileViewport);
    window.visualViewport?.addEventListener('scroll', syncMobileViewport);
}

// ==========================================
// CICLO DE VIDA DA PÁGINA E SNAPSHOT DA SALA
// ==========================================
function clearRoomTransientState() {
    chatState.renderedMessageIds.clear();
    chatState.messagesById.clear();
    chatState.pendingMessageEvents.length = 0;
    chatState.oldestMessageCursor = null;
    chatState.hasMoreOlderMessages = false;
    chatState.isLoadingOlderMessages = false;
    chatState.latestMessageTimestamp = 0;
    chatState.messagesLoaded = false;
    closeMentionDropdown();
    removeUnreadDivider();
    hideOlderMessagesLoader();
    if (dom.chatMessagesContainer) {
        dom.chatMessagesContainer.replaceChildren();
    }

    if (uiState.characterAvatarObserver) {
        uiState.characterAvatarObserver.disconnect();
        uiState.characterAvatarObserver = null;
    }

    chatState.roomCharacters = [];
    chatState.activeCharacterId = null;
    uiState.activeCharacterPage = 0;
    chatState.unlockedCharacterPages = new Set([0]);
    removeContextMenu();
    if (uiState.characterProfileModal) {
        uiState.characterProfileModal.classList.add('hidden');
    }
    if (dom.characterList) {
        dom.characterList.replaceChildren();
        dom.characterList.style.transform = '';
    }
    if (dom.characterPageIndicators) {
        dom.characterPageIndicators.replaceChildren();
        dom.characterPageIndicators.hidden = true;
    }
    updateInputUI();
}

async function resetRoomToInitialSnapshot() {
    if (!chatState.roomId || chatState.isResettingRoomState) return;
    chatState.isResettingRoomState = true;
    try {
        clearRoomTransientState();
        markCurrentRoomAsViewed();
        await Promise.all([
            fetchRoomCharacters(),
            fetchMessages()
        ]);

        chatState.roomCharacters.forEach(char => {
            if (char.ownerId && char.ownerId !== chatState.currentUser.id) {
                char.ownerName = chatState.roomUsers.get(char.ownerId)?.name || chatState.onlineUsers.get(char.ownerId)?.name || char.ownerName || 'Usuário';
            }
        });

        refreshMessageMentionsInDOM();
        chatState.activeCharacterId = null;

        renderDeck();
        updateInputUI();
    } finally {
        chatState.isResettingRoomState = false;
    }
}

function setupPageLifecycleReset() {
    window.addEventListener('pagehide', () => {
        markCurrentRoomAsViewed();
        stopMessageSyncLoop();
        closeMediaBroadcast(chatState.isMediaBroadcaster);
        clearLocalMediaAssets();
        chatState.wasHiddenOrLeft = true;
        clearRoomTransientState();
    });

    window.addEventListener('beforeunload', () => {
        markCurrentRoomAsViewed();
        closeMediaBroadcast(chatState.isMediaBroadcaster);
        clearLocalMediaAssets();
        chatState.wasHiddenOrLeft = true;
        clearRoomTransientState();
    });

    window.addEventListener('pageshow', event => {
        if (event.persisted || chatState.wasHiddenOrLeft) {
            chatState.wasHiddenOrLeft = false;
            resetRoomToInitialSnapshot();
        }
    });

    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'hidden') {
            chatState.wasHiddenOrLeft = true;
            stopMessageSyncLoop();
        } else if (document.visibilityState === 'visible' && chatState.wasHiddenOrLeft) {
            chatState.wasHiddenOrLeft = false;
            startMessageSyncLoop();
            if (chatState.messagesLoaded) {
                Promise.all([syncNewMessages(), fetchRoomCharacters()]).catch(error => {
                    console.error('Falha ao atualizar a sala ao retornar ao chat:', error);
                });
            }
        }
    });
}

// ==========================================
// INICIALIZAÇÃO DA SESSÃO
// ==========================================
async function initChat() {
    const { data: { session }, error } = await supabase.auth.getSession();

    if (error || !session) {
        window.location.replace('index.html');
        return;
    }

    const metadata = session.user.user_metadata;
    chatState.currentUser.id = session.user.id;
    chatState.currentUser.name = metadata?.custom_name || metadata?.full_name || metadata?.name || 'Usuário';
    chatState.currentUser.email = session.user.email || '';
    chatState.currentUser.avatar = metadata?.custom_avatar_url || metadata?.avatar_url || DEFAULT_AVATAR;

    if (dom.sidebarName) dom.sidebarName.textContent = chatState.currentUser.name;
    if (dom.sidebarEmail) dom.sidebarEmail.textContent = chatState.currentUser.email;
    if (dom.sidebarAvatar) {
        dom.sidebarAvatar.src = chatState.currentUser.avatar;
        dom.sidebarAvatar.classList.remove('hidden');
    }

    const splashScreen = document.getElementById('splash-screen');
    splashScreen?.classList.add('hidden');

    setupMobileViewportListeners();
    initMediaBroadcastUI();
    initCharactersUI();
    initMessagesUI({ syncMobileViewport });
    setupPageLifecycleReset();

    const urlParams = new URLSearchParams(window.location.search);
    chatState.roomId = urlParams.get('id');

    if (chatState.roomId) {
        localStorage.setItem('lastRoomId', chatState.roomId);
        captureInitialUnreadBaseline();
        markCurrentRoomAsViewed();

        await loadRoomDetails({ onRoomLoaded: renderLocalMediaLibrary });
        setupPresence({
            onPeerLeft: closeHostPeerConnection,
            onBroadcastNeeded: createOfferForViewer
        });
        setupMediaBroadcast();
        subscribeToMessages();
        setupMessageHistoryScroll();

        await Promise.all([
            loadRoomUserProfiles(),
            fetchRoomCharacters(),
            fetchMessages()
        ]);

        chatState.roomCharacters.forEach(char => {
            if (char.ownerId && char.ownerId !== chatState.currentUser.id) {
                char.ownerName = chatState.roomUsers.get(char.ownerId)?.name || chatState.onlineUsers.get(char.ownerId)?.name || char.ownerName || 'Usuário';
            }
        });

        refreshMessageMentionsInDOM();
        chatState.activeCharacterId = null;

        startMessageSyncLoop();
    } else if (dom.roomTitle) {
        dom.roomTitle.textContent = 'Sala Desconhecida (Acesse pelo Dashboard)';
    }

    renderDeck();
    updateInputUI();

    document.addEventListener('click', removeContextMenu);

    if (dom.chatInput) {
        dom.chatInput.removeAttribute('disabled');
        dom.chatInput.placeholder = 'Digite sua mensagem...';
    }
    if (dom.btnSend) {
        dom.btnSend.removeAttribute('disabled');
    }
    if (dom.inputAvatar) {
        dom.inputAvatar.classList.remove('hidden');
    }
}

initChat();

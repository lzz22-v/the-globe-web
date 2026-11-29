export const DEFAULT_AVATAR = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='%23ccc'%3E%3Cpath d='M12 12c2.21 0 4-1.79 4-4s-1.79-4-4-4-4 1.79-4 4 1.79 4 4 4zm0 2c-2.67 0-8 1.34-8 4v2h16v-2c0-2.66-5.33-4-8-4z'/%3E%3C/svg%3E";
export const MESSAGES_PAGE_SIZE = 10;
export const MESSAGE_GROUP_WINDOW_MS = 120000;
export const CHARACTER_AVATAR_BATCH_SIZE = 10;
export const UNFILED_WALLET_FOLDER = '__unfiled__';

export const RTC_ICE_CONFIG = {
    iceCandidatePoolSize: 10,
    iceServers: [
        { urls: 'stun:stun.l.google.com:19302' },
        { urls: 'stun:stun1.l.google.com:19302' },
        { urls: 'stun:stun2.l.google.com:19302' },
        {
            urls: [
                'turn:openrelay.metered.ca:80',
                'turn:openrelay.metered.ca:443',
                'turn:openrelay.metered.ca:443?transport=tcp'
            ],
            username: 'openrelayproject',
            credential: 'openrelayproject'
        }
    ]
};

export const chatState = {
    roomId: null,
    currentUser: {
        id: '',
        name: 'Usuário',
        email: '',
        avatar: DEFAULT_AVATAR
    },
    roomCharacters: [],
    activeCharacterId: null,
    isEncenacaoEnabled: true,
    messageSubscription: null,
    pendingMessageEvents: [],
    messagesLoaded: false,
    latestMessageTimestamp: 0,
    oldestMessageCursor: null,
    hasMoreOlderMessages: false,
    isLoadingOlderMessages: false,
    isResettingRoomState: false,
    wasHiddenOrLeft: false,
    unreadSinceTimestamp: null,
    unreadDividerInserted: false,
    renderedMessageIds: new Set(),
    messageSyncTimer: null,
    messageRealtimeConnected: false,
    typingUsers: new Map(),
    typingStopTimer: null,
    typingCleanupTimer: null,
    lastTypingBroadcastAt: 0,
    pendingMessageBroadcasts: [],
    replyTarget: null,
    messagesById: new Map(),
    presenceChannel: null,
    hostUserId: null,
    isHost: false,
    mediaBroadcasterId: null,
    isMediaBroadcaster: false,
    mediaChannel: null,
    mediaRealtimeConnected: false,
    mediaRealtimeError: false,
    mediaAssets: [],
    isPreloadingMedia: false,
    activeMedia: null,
    localMediaStream: null,
    canvasCaptureCleanup: null,
    hostPeerConnections: new Map(),
    viewerPeerConnection: null,
    pendingViewerIceCandidates: [],
    pendingHostIceCandidates: new Map(),
    mediaMutedForAutoplay: false,
    playerHudTimer: null,
    isScrubbingTimeline: false,
    roomUsers: new Map(),
    onlineUsers: new Map(),
    loadedAvatarUrls: new Set(),
    unlockedCharacterPages: new Set([0]),
    characterDescriptionsCache: new Map(),
    mentionMenuOpen: false,
    mentionTriggerStart: -1,
    mentionQuery: '',
    mentionFilteredCharacters: [],
    mentionSelectedIndex: 0,
    mentionHighlightTimer: null
};

export const walletState = {
    characters: [],
    folders: [],
    activeFolderId: null,
    selectedCharIds: new Set()
};

export const uiState = {
    composerMessagePrefix: '',
    characterProfileModal: null,
    activeCharacterPage: 0,
    characterSwipeStartX: null,
    characterAvatarObserver: null
};

export const dom = {
    sidebarName: document.getElementById('sidebar-name'),
    sidebarEmail: document.getElementById('sidebar-email'),
    sidebarAvatar: document.getElementById('sidebar-avatar'),

    roomTitle: document.getElementById('room-title') || document.querySelector('.room-title'),
    roomSubtitle: document.getElementById('room-members-count') || document.querySelector('.room-subtitle'),
    roomMembersAvatars: document.getElementById('members-stack') || document.getElementById('room-members-avatars') || document.querySelector('.room-avatars') || document.querySelector('.header-avatars'),

    roomInviteCode: document.getElementById('room-invite-code'),
    btnCopyInvite: document.getElementById('btn-copy-invite'),
    inviteCopyIcon: document.getElementById('invite-copy-icon'),
    inviteCopyFeedback: document.getElementById('invite-copy-feedback'),

    chatBackgroundArea: document.getElementById('chat-background') || document.querySelector('.chat-area') || document.querySelector('.main-content'),
    chatMessagesContainer: document.getElementById('chat-messages') || document.querySelector('.messages-container') || document.querySelector('.chat-messages'),

    toggleEncenacao: document.getElementById('toggle-encenacao'),
    characterBar: document.getElementById('character-bar'),
    characterList: document.getElementById('character-list'),
    characterListViewport: document.getElementById('character-list-viewport'),
    characterPageIndicators: document.getElementById('character-page-indicators'),
    btnAddCharacterMobile: document.getElementById('btn-add-personagem-mobile'),

    hostMediaControls: document.getElementById('host-media-controls'),
    mediaControlsToggle: document.getElementById('media-controls-toggle'),
    chatHeader: document.querySelector('.chat-header'),
    mediaFileInput: document.getElementById('media-file-input'),
    btnAddMedia: document.getElementById('btn-add-media'),
    mediaPreloadProgress: document.getElementById('media-preload-progress'),
    mediaPreloadFill: document.getElementById('media-preload-fill'),
    mediaPreloadLabel: document.getElementById('media-preload-label'),
    mediaLibrary: document.getElementById('media-library'),
    btnBroadcastMedia: document.getElementById('btn-broadcast-media'),
    btnDeleteMedia: document.getElementById('btn-delete-media'),
    mediaChannelStatus: document.getElementById('media-channel-status'),
    mediaBroadcast: document.getElementById('media-broadcast'),
    mediaBroadcastVideo: document.getElementById('media-broadcast-video'),
    mediaBroadcastTitle: document.getElementById('media-broadcast-title'),
    btnStopMedia: document.getElementById('btn-stop-media'),
    btnEnableMediaAudio: document.getElementById('btn-enable-media-audio'),
    mediaAutoplayNotice: document.getElementById('media-autoplay-notice'),

    globePlayerCenterTrigger: document.getElementById('globe-player-center-trigger'),
    globePlayerCenterIcon: document.getElementById('globe-player-center-icon'),
    globeBtnPlayPause: document.getElementById('globe-btn-play-pause'),
    globeBtnRewind: document.getElementById('globe-btn-rewind'),
    globeBtnForward: document.getElementById('globe-btn-forward'),
    globeBtnMute: document.getElementById('globe-btn-mute'),
    globeVolumeSlider: document.getElementById('globe-volume-slider'),
    globeBtnFullscreen: document.getElementById('globe-btn-fullscreen'),
    globePlayerScrubber: document.getElementById('globe-player-scrubber'),
    globePlayerFill: document.getElementById('globe-player-fill'),
    globePlayerBuffer: document.getElementById('globe-player-buffer'),
    globePlayerCurrentTime: document.getElementById('globe-player-current-time'),
    globePlayerDuration: document.getElementById('globe-player-duration'),

    mentionDropdown: document.getElementById('mention-dropdown'),
    inputAvatar: document.getElementById('input-avatar'),
    inputRoleLabel: document.getElementById('input-role-label'),
    chatInput: document.getElementById('chat-input'),
    messageStylePreview: document.getElementById('message-style-preview'),
    btnSend: document.getElementById('btn-send'),
    typingIndicator: document.getElementById('typing-indicator'),
    replyComposer: document.getElementById('reply-composer'),
    replyComposerName: document.getElementById('reply-composer-name'),
    replyComposerText: document.getElementById('reply-composer-text'),
    replyComposerCancel: document.getElementById('reply-composer-cancel'),

    modalAddRoomChar: document.getElementById('modal-add-room-char'),
    btnCloseRoomCharModal: document.getElementById('btn-close-room-char-modal'),
    roomCharacterSelectGrid: document.getElementById('room-character-select-grid'),
    btnConfirmRoomChars: document.getElementById('btn-confirm-room-chars')
};
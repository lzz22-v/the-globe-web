import { chatState, uiState, dom, CHARACTER_AVATAR_BATCH_SIZE } from './state.js';
import {
    escapeHtml,
    escapeRegExp,
    normalizeMentionSearchText,
    classifyMessageStyle
} from './utils.js';

export function formatMessageContentWithMentions(rawContent) {
    const text = String(rawContent ?? '');
    if (!text) return '';

    const charactersWithNames = [...chatState.roomCharacters]
        .filter(char => char?.id && char?.name && char.name.trim())
        .sort((a, b) => b.name.trim().length - a.name.trim().length);

    if (!charactersWithNames.length) {
        return escapeHtml(text);
    }

    const nameLookup = new Map();
    const patterns = [];

    charactersWithNames.forEach(char => {
        const trimmedName = char.name.trim();
        const key = trimmedName.toLowerCase();
        if (!nameLookup.has(key)) {
            nameLookup.set(key, char);
            patterns.push(escapeRegExp(trimmedName));
        }
    });

    if (!patterns.length) return escapeHtml(text);

    const mentionRegex = new RegExp(`(^|[\\s([{"'“‘])@(${patterns.join('|')})(?=$|[\\s.,!?;:)\\]}"'”’])`, 'gi');
    let result = '';
    let lastIndex = 0;

    for (const match of text.matchAll(mentionRegex)) {
        const matchIndex = match.index ?? 0;
        const prefix = match[1] || '';
        const matchedName = match[2] || '';
        const matchedChar = nameLookup.get(matchedName.toLowerCase());

        result += escapeHtml(text.slice(lastIndex, matchIndex + prefix.length));

        if (matchedChar) {
            result += `<span class="character-mention" data-mention-character-id="${escapeHtml(matchedChar.id)}" role="button" tabindex="0" title="Localizar ${escapeHtml(matchedChar.name)} na lista da sala">@${escapeHtml(matchedName)}</span>`;
        } else {
            result += escapeHtml(`@${matchedName}`);
        }

        lastIndex = matchIndex + match[0].length;
    }

    result += escapeHtml(text.slice(lastIndex));
    return result;
}

export function captureMessageStylePrefix() {
    if (!dom.chatInput || uiState.composerMessagePrefix) return;
    const match = dom.chatInput.value.match(/^([*~/])\s?/);
    if (!match) return;

    uiState.composerMessagePrefix = match[1];
    const cursor = dom.chatInput.selectionStart ?? match[0].length;
    dom.chatInput.value = dom.chatInput.value.slice(match[0].length);
    const nextCursor = Math.max(0, cursor - match[0].length);
    dom.chatInput.setSelectionRange(nextCursor, nextCursor);
}

export function updateMessageStylePreview() {
    if (!dom.chatInput || !dom.messageStylePreview) return;
    const presentation = classifyMessageStyle(`${uiState.composerMessagePrefix}${dom.chatInput.value}`);
    if (!presentation.label) {
        dom.messageStylePreview.textContent = '';
        dom.messageStylePreview.classList.add('hidden');
        dom.messageStylePreview.removeAttribute('data-type');
        return;
    }

    const activeCharacter = chatState.isEncenacaoEnabled
        ? chatState.roomCharacters.find(character => character.id === chatState.activeCharacterId && character.ownerId === chatState.currentUser?.id && !character.isDead)
        : null;
    const color = /^#[\da-f]{3,8}$/i.test(String(activeCharacter?.color || ''))
        ? activeCharacter.color
        : '#a855f7';
    dom.messageStylePreview.textContent = presentation.label;
    dom.messageStylePreview.dataset.type = presentation.type;
    dom.messageStylePreview.style.setProperty('--message-accent', color);
    dom.messageStylePreview.classList.remove('hidden');
}

export function renderMessageBubbleContent(message, bubble) {
    if (!bubble) return;
    if (message.deleted_at) {
        bubble.textContent = 'Esta mensagem foi apagada';
        bubble.classList.add('is-deleted');
        return;
    }

    const character = message.characters
        || chatState.roomCharacters.find(item => item.id === message.character_id);
    const presentation = classifyMessageStyle(message.content);
    const color = /^#[\da-f]{3,8}$/i.test(String(character?.color || ''))
        ? character.color
        : '#9B30FF';
    bubble.dataset.messageType = presentation.type;
    bubble.style.setProperty('--message-accent', color);
    const label = presentation.label
        ? `<span class="message-kind-label">${escapeHtml(presentation.label)}</span>`
        : '';
    bubble.innerHTML = `${label}${formatMessageContentWithMentions(presentation.content)}`;
}

export function refreshMessageMentionsInDOM() {
    if (!dom.chatMessagesContainer) return;
    dom.chatMessagesContainer.querySelectorAll('[data-message-id]').forEach(element => {
        const message = chatState.messagesById.get(element.dataset.messageId);
        if (!message || message.deleted_at) return;
        const bubble = element.querySelector('.message-bubble');
        if (bubble) renderMessageBubbleContent(message, bubble);
    });
}

export function focusCharacterInRoomList(characterId, {
    getSortedCharacters,
    renderDeck,
    updateInputUI,
    setActiveCharacterPage,
    hydrateCharacterAvatarBatch
}) {
    if (!characterId) return;

    if (!chatState.isEncenacaoEnabled) {
        chatState.isEncenacaoEnabled = true;
        if (dom.toggleEncenacao) dom.toggleEncenacao.checked = true;
        if (dom.characterBar) dom.characterBar.classList.remove('hidden');
        renderDeck();
        updateInputUI();
    } else if (dom.characterBar?.classList.contains('hidden')) {
        dom.characterBar.classList.remove('hidden');
    }

    const sortedCharacters = getSortedCharacters();
    const targetIndex = sortedCharacters.findIndex(char => String(char.id) === String(characterId));
    if (targetIndex === -1) return;

    const targetPage = Math.floor(targetIndex / CHARACTER_AVATAR_BATCH_SIZE);
    const pageCount = Math.max(1, Math.ceil(sortedCharacters.length / CHARACTER_AVATAR_BATCH_SIZE));
    const isMobile = window.matchMedia('(max-width: 700px)').matches;

    if (isMobile) {
        setActiveCharacterPage(targetPage, pageCount);
    } else {
        hydrateCharacterAvatarBatch(targetPage);
    }

    requestAnimationFrame(() => {
        const targetItem = dom.characterList?.querySelector(`.char-item[data-id="${CSS.escape(String(characterId))}"]`);
        if (!targetItem) return;

        if (!isMobile) {
            targetItem.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' });
        }

        dom.characterList?.querySelectorAll('.char-item.mention-target-highlight').forEach(el => {
            el.classList.remove('mention-target-highlight');
        });
        void targetItem.offsetWidth;
        targetItem.classList.add('mention-target-highlight');

        clearTimeout(chatState.mentionHighlightTimer);
        chatState.mentionHighlightTimer = setTimeout(() => {
            targetItem.classList.remove('mention-target-highlight');
        }, 2400);
    });
}

export function getFilteredMentionCharacters(query, getSortedCharacters) {
    const normalizedQuery = normalizeMentionSearchText(query).trim();
    const sorted = getSortedCharacters();

    if (!normalizedQuery) return sorted;

    const startsWithMatches = [];
    const containsMatches = [];

    sorted.forEach(char => {
        const normalizedName = normalizeMentionSearchText(char.name);
        if (normalizedName.startsWith(normalizedQuery)) {
            startsWithMatches.push(char);
        } else if (normalizedName.includes(normalizedQuery)) {
            containsMatches.push(char);
        }
    });

    return [...startsWithMatches, ...containsMatches];
}

export function closeMentionDropdown() {
    chatState.mentionMenuOpen = false;
    chatState.mentionTriggerStart = -1;
    chatState.mentionQuery = '';
    chatState.mentionFilteredCharacters = [];
    chatState.mentionSelectedIndex = 0;
    if (dom.mentionDropdown) {
        dom.mentionDropdown.classList.add('hidden');
        dom.mentionDropdown.innerHTML = '';
    }
}

export function renderMentionDropdown({ onSelectCharacter } = {}) {
    if (!dom.mentionDropdown) return;

    const items = chatState.mentionFilteredCharacters;
    if (!chatState.mentionMenuOpen || !items.length) {
        dom.mentionDropdown.classList.add('hidden');
        dom.mentionDropdown.innerHTML = '';
        return;
    }

    chatState.mentionSelectedIndex = Math.max(0, Math.min(chatState.mentionSelectedIndex, items.length - 1));

    const header = document.createElement('div');
    header.className = 'mention-dropdown-header';
    header.textContent = chatState.mentionQuery
        ? `Personagens (${items.length})`
        : `Mencionar personagem na sala (${items.length})`;

    const fragment = document.createDocumentFragment();
    fragment.appendChild(header);

    items.forEach((char, index) => {
        const isActive = index === chatState.mentionSelectedIndex;
        const isDead = Boolean(char.isDead);
        const option = document.createElement('button');
        option.type = 'button';
        option.className = `mention-option${isActive ? ' is-active' : ''}${isDead ? ' is-dead' : ''}`;
        option.setAttribute('role', 'option');
        option.setAttribute('aria-selected', String(isActive));
        option.dataset.characterId = char.id;

        const statusLabel = isDead
            ? 'Morto na sala'
            : (char.ownerId === chatState.currentUser.id
                ? 'Seu personagem'
                : (char.ownerId ? `Com ${char.ownerName || 'outro jogador'}` : 'Livre na sala'));

        const avatarStyle = isDead ? 'filter:grayscale(100%) brightness(0.8);opacity:0.7;' : '';
        const avatarHTML = char.avatar
            ? `<img class="mention-option-avatar" src="${escapeHtml(char.avatar)}" alt="${escapeHtml(char.name)}" style="${avatarStyle}">`
            : `<span class="mention-option-avatar" style="color:${isDead ? '#9ca3af' : escapeHtml(char.color || '#c084fc')};border-color:${isDead ? '#6b7280' : escapeHtml(char.color || '#9d4edd')};${avatarStyle}">${escapeHtml(char.initials)}</span>`;

        const nameStyle = isDead ? 'text-decoration:line-through;color:#9ca3af;' : '';

        option.innerHTML = `
            ${avatarHTML}
            <span class="mention-option-info">
                <span class="mention-option-name" style="${nameStyle}">${escapeHtml(char.name)}</span>
                <span class="mention-option-status">${escapeHtml(statusLabel)}</span>
            </span>
            <span class="mention-option-at">@${escapeHtml(char.name.split(' ')[0])}</span>
        `;

        option.addEventListener('pointerdown', event => {
            event.preventDefault();
            if (typeof onSelectCharacter === 'function') onSelectCharacter(char);
        });

        fragment.appendChild(option);
    });

    dom.mentionDropdown.replaceChildren(fragment);
    dom.mentionDropdown.classList.remove('hidden');

    const activeOption = dom.mentionDropdown.querySelector('.mention-option.is-active');
    activeOption?.scrollIntoView({ block: 'nearest' });
}

export function updateMentionAutocomplete({ getSortedCharacters, onSelectCharacter } = {}) {
    if (!dom.chatInput || !dom.mentionDropdown) return;

    if (!chatState.roomCharacters.length) {
        closeMentionDropdown();
        return;
    }

    const value = dom.chatInput.value;
    const cursor = dom.chatInput.selectionStart ?? value.length;
    const textBeforeCursor = value.slice(0, cursor);

    const triggerMatch = textBeforeCursor.match(/(?:^|\s)@([^\s@][^@]{0,40}|)$/);
    if (!triggerMatch) {
        closeMentionDropdown();
        return;
    }

    const query = triggerMatch[1] ?? '';
    const triggerStart = textBeforeCursor.lastIndexOf('@');
    const filtered = getFilteredMentionCharacters(query, getSortedCharacters);

    if (!filtered.length) {
        closeMentionDropdown();
        return;
    }

    const queryChanged = chatState.mentionQuery !== query || chatState.mentionTriggerStart !== triggerStart;
    chatState.mentionMenuOpen = true;
    chatState.mentionTriggerStart = triggerStart;
    chatState.mentionQuery = query;
    chatState.mentionFilteredCharacters = filtered;
    if (queryChanged) {
        chatState.mentionSelectedIndex = 0;
    }

    renderMentionDropdown({ onSelectCharacter });
}

export function selectMentionCharacter(character, { onAfterSelect } = {}) {
    if (!dom.chatInput || !character) return;

    const value = dom.chatInput.value;
    const cursor = dom.chatInput.selectionStart ?? value.length;
    const start = chatState.mentionTriggerStart >= 0 ? chatState.mentionTriggerStart : cursor;

    const before = value.slice(0, start);
    const after = value.slice(cursor);
    const spacer = after.startsWith(' ') ? '' : ' ';
    const insertion = `@${character.name}${spacer}`;
    const nextValue = `${before}${insertion}${after}`;
    const nextCursor = before.length + insertion.length;

    dom.chatInput.value = nextValue;
    dom.chatInput.focus();
    dom.chatInput.setSelectionRange(nextCursor, nextCursor);
    closeMentionDropdown();
    updateMessageStylePreview();
    if (typeof onAfterSelect === 'function') onAfterSelect();
}
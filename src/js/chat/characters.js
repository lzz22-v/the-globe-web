import { supabase } from '../config/supabase.js';
import {
    chatState,
    walletState,
    uiState,
    dom,
    CHARACTER_AVATAR_BATCH_SIZE,
    UNFILED_WALLET_FOLDER
} from './state.js';
import { ICONS, escapeHtml } from './utils.js';
import {
    refreshMessageMentionsInDOM,
    updateMentionAutocomplete,
    updateMessageStylePreview
} from './mentions.js';

function showCharacterLoading() {
    if (!dom.characterList || dom.characterList.childElementCount > 0) return;
    if (dom.characterList.querySelector('.character-loading')) return;

    const loader = document.createElement('div');
    loader.className = 'character-loading';
    loader.id = 'character-loading';
    loader.setAttribute('role', 'status');
    loader.setAttribute('aria-live', 'polite');
    loader.innerHTML = `
        <span class="character-loading-globe" aria-hidden="true"><img class="character-loading-logo" src="src/icon-192.png" alt=""><span class="character-loading-orbit"></span></span>
        <span class="character-loading-label">Carregando personagens<span class="character-loading-dots" aria-hidden="true">...</span></span>
    `;
    dom.characterList.appendChild(loader);
}

export async function fetchRoomCharacters() {
    if (!chatState.roomId) return;

    showCharacterLoading();

    const { data, error } = await supabase
        .from('room_characters')
        .select(`
            id,
            room_id,
            character_id,
            owner_id,
            last_used_at,
            is_dead,
            characters:character_id (id, name, avatar_url, initials, color)
        `)
        .eq('room_id', chatState.roomId);

    if (error) {
        document.getElementById('character-loading')?.remove();
        console.error('Erro ao buscar personagens da sala:', error);
        return;
    }

    chatState.roomCharacters = (data || []).map(rc => {
        const char = rc.characters || {};
        const charId = char.id || rc.character_id;
        return {
            id: charId,
            roomCharId: rc.id,
            name: char.name || 'Sem nome',
            avatar: char.avatar_url || null,
            color: char.color || '#9333ea',
            initials: char.initials || (char.name ? char.name.substring(0, 2).toUpperCase() : '??'),
            description: chatState.characterDescriptionsCache.get(charId) || '',
            ownerId: rc.owner_id,
            ownerName: rc.owner_id === chatState.currentUser.id
                ? 'Você'
                : (rc.owner_id
                    ? (chatState.roomUsers.get(rc.owner_id)?.name || chatState.onlineUsers.get(rc.owner_id)?.name || 'Usuário')
                    : null),
            lastUsed: rc.last_used_at ? new Date(rc.last_used_at).getTime() : 0,
            isDead: Boolean(rc.is_dead)
        };
    });
}

export async function broadcastRoomCharactersChanged() {
    if (!chatState.messageSubscription || !chatState.messageRealtimeConnected) {
        console.error('Não foi possível avisar os outros integrantes sobre a alteração dos personagens: canal da sala desconectado.');
        return;
    }
    const result = await chatState.messageSubscription.send({
        type: 'broadcast',
        event: 'room_characters_changed',
        payload: { changed_by: chatState.currentUser.id, sent_at: Date.now() }
    });
    if (result !== 'ok' && result?.status !== 'ok') {
        console.error('Falha ao sincronizar os personagens da sala:', result?.error || result);
    }
}

export async function syncRoomCharacters({ onMentionUpdate } = {}) {
    const previousActiveId = chatState.activeCharacterId;
    await fetchRoomCharacters();

    if (previousActiveId) {
        const activeCharacter = chatState.roomCharacters.find(character =>
            character.id === previousActiveId
            && character.ownerId === chatState.currentUser.id
            && !character.isDead
        );
        if (!activeCharacter) {
            chatState.activeCharacterId = null;
        }
    } else {
        chatState.activeCharacterId = null;
    }

    renderDeck();
    updateInputUI();
    refreshMessageMentionsInDOM();
    if (chatState.mentionMenuOpen && typeof onMentionUpdate === 'function') {
        onMentionUpdate();
    }
    if (dom.modalAddRoomChar && !dom.modalAddRoomChar.classList.contains('hidden')) {
        renderModalCharacterGrid();
    }
}

export async function fetchUserWalletCharacters() {
    const [{ data: folderData, error: folderError }, { data, error }] = await Promise.all([
        supabase
            .from('character_folders')
            .select('id, name')
            .eq('user_id', chatState.currentUser.id)
            .order('created_at', { ascending: true }),
        supabase
            .from('characters')
            .select('id, folder_id, name, avatar_url, initials, color')
            .eq('user_id', chatState.currentUser.id)
    ]);

    if (folderError) {
        console.error('Erro ao carregar pastas da carteira:', folderError);
        walletState.folders = [];
    } else {
        walletState.folders = folderData || [];
    }
    if (error) return;

    walletState.characters = (data || []).map(c => ({
        id: c.id,
        folderId: c.folder_id || null,
        name: c.name,
        avatar: c.avatar_url,
        initials: c.initials || c.name.substring(0, 2).toUpperCase(),
        color: c.color || '#9333ea'
    }));
}

export function getSortedCharacters() {
    return [...chatState.roomCharacters].sort((a, b) => {
        if (a.isDead !== b.isDead) return a.isDead ? 1 : -1;

        const aIsMyChar = a.ownerId === chatState.currentUser.id;
        const bIsMyChar = b.ownerId === chatState.currentUser.id;

        if (aIsMyChar && !bIsMyChar) return -1;
        if (!aIsMyChar && bIsMyChar) return 1;

        if (aIsMyChar && bIsMyChar) {
            const aIsActive = a.id === chatState.activeCharacterId;
            const bIsActive = b.id === chatState.activeCharacterId;

            if (aIsActive) return -1;
            if (bIsActive) return 1;

            return (b.lastUsed || 0) - (a.lastUsed || 0);
        }
        return 0;
    });
}

export function loadCharacterSlotAvatar(slot) {
    if (!slot || slot.dataset.loading === 'true') return;
    const url = slot.getAttribute('data-avatar-src');
    const name = slot.getAttribute('data-char-name') || 'Personagem';
    const initials = slot.getAttribute('data-char-initials') || '??';
    const color = slot.getAttribute('data-char-color') || '#9333ea';

    if (!url) {
        const fallback = document.createElement('div');
        fallback.style.cssText = `width:100%;height:100%;display:flex;align-items:center;justify-content:center;background:#1a1b26;color:${color};font-weight:bold;`;
        fallback.textContent = initials;
        slot.replaceWith(fallback);
        return;
    }

    slot.dataset.loading = 'true';
    const loader = new Image();
    loader.decoding = 'async';
    loader.onload = () => {
        chatState.loadedAvatarUrls.add(url);
        if (!slot.isConnected) return;
        const img = document.createElement('img');
        img.src = url;
        img.alt = name;
        img.decoding = 'async';
        slot.replaceWith(img);
    };
    loader.onerror = () => {
        if (!slot.isConnected) return;
        const fallback = document.createElement('div');
        fallback.style.cssText = `width:100%;height:100%;display:flex;align-items:center;justify-content:center;background:#1a1b26;color:${color};font-weight:bold;`;
        fallback.textContent = initials;
        slot.replaceWith(fallback);
    };
    loader.src = url;
}

export function hydrateCharacterAvatarBatch(pageIndex) {
    if (!dom.characterList) return;
    chatState.unlockedCharacterPages.add(pageIndex);

    const pages = dom.characterList.querySelectorAll('.char-page');
    const targetPage = pages[pageIndex];
    if (!targetPage) return;

    targetPage.querySelectorAll('.char-avatar-slot[data-avatar-src]').forEach(slot => {
        loadCharacterSlotAvatar(slot);
    });
}

export function setupDesktopCharacterAvatarObserver() {
    if (uiState.characterAvatarObserver) {
        uiState.characterAvatarObserver.disconnect();
        uiState.characterAvatarObserver = null;
    }
    if (!dom.characterList || window.matchMedia('(max-width: 700px)').matches) return;

    const rootEl = dom.characterListViewport || dom.characterList;
    if (typeof IntersectionObserver !== 'function') {
        hydrateCharacterAvatarBatch(0);
        return;
    }

    uiState.characterAvatarObserver = new IntersectionObserver((entries) => {
        entries.forEach(entry => {
            if (!entry.isIntersecting) return;
            const slot = entry.target;
            const batchPage = Number(slot.dataset.batchPage || 0);
            hydrateCharacterAvatarBatch(batchPage);
            uiState.characterAvatarObserver?.unobserve(slot);
        });
    }, {
        root: rootEl,
        rootMargin: '0px 80px 0px 0px',
        threshold: 0.05
    });

    dom.characterList.querySelectorAll('.char-avatar-slot[data-avatar-src]').forEach(slot => {
        uiState.characterAvatarObserver.observe(slot);
    });
}

export function renderDeck() {
    if (!dom.characterList) return;
    document.getElementById('character-loading')?.remove();

    if (uiState.characterAvatarObserver) {
        uiState.characterAvatarObserver.disconnect();
        uiState.characterAvatarObserver = null;
    }

    dom.characterList.innerHTML = '';
    const sortedCharacters = getSortedCharacters();
    const pageCount = Math.max(1, Math.ceil(sortedCharacters.length / CHARACTER_AVATAR_BATCH_SIZE));
    uiState.activeCharacterPage = Math.min(uiState.activeCharacterPage, pageCount - 1);
    chatState.unlockedCharacterPages.add(uiState.activeCharacterPage);
    const isMobile = window.matchMedia('(max-width: 700px)').matches;

    const characterItems = sortedCharacters.map((char, index) => {
        const batchPage = Math.floor(index / CHARACTER_AVATAR_BATCH_SIZE);
        const isAlreadyCached = Boolean(char.avatar && chatState.loadedAvatarUrls.has(char.avatar));
        const shouldLoadAvatarNow = Boolean(
            char.avatar && (isAlreadyCached || chatState.unlockedCharacterPages.has(batchPage))
        );

        const isDead = Boolean(char.isDead);
        const isMyChar = !isDead && char.ownerId === chatState.currentUser.id;
        const isActive = isMyChar && char.id === chatState.activeCharacterId;
        const isStandby = isMyChar && !isActive;
        const isSolto = !isDead && char.ownerId === null;
        const isTaken = !isDead && char.ownerId && !isMyChar;

        const charItem = document.createElement('div');

        let stateClass = 'free';
        let badgeHTML = `<span class="status-badge free-icon">${ICONS.unlock}</span>`;
        let tooltipText = 'Personagem Solto - Clique para assumir';
        let wrapperStyle = !char.avatar ? `border-color: ${char.color};` : '';

        if (isDead) {
            stateClass = 'dead';
            badgeHTML = `<span class="status-badge dead-icon" title="Morto">${ICONS.skull}</span>`;
            tooltipText = 'Personagem Morto - Clique com o botão direito para reviver';
            wrapperStyle = 'border-color: #6b7280; border-style: solid;';
        } else if (isActive) {
            stateClass = 'active';
            badgeHTML = `<span class="status-badge active-check" style="background-color: ${char.color}; color: #fff;">${ICONS.check}</span>`;
            tooltipText = 'Personagem Ativo (Sua fala)';
            wrapperStyle = `border-color: ${char.color}; border-style: solid; box-shadow: 0 0 12px ${char.color}40;`;
        } else if (isStandby) {
            stateClass = 'standby';
            badgeHTML = `<span class="status-badge standby-icon" style="background-color: ${char.color}; color: #fff;">${ICONS.pause}</span>`;
            tooltipText = 'Em Standby - Clique para mudar para Ativo';
            wrapperStyle = `border-color: ${char.color}; border-style: dashed;`;
        } else if (isTaken) {
            stateClass = 'taken';
            badgeHTML = `<span class="status-badge taken-icon">${ICONS.lock}</span>`;
            tooltipText = `Possuído por ${char.ownerName || 'outro usuário'}`;
        }

        charItem.className = `char-item ${stateClass}`;
        charItem.setAttribute('data-id', char.id);

        let avatarImgOrInitials;
        if (char.avatar && isAlreadyCached) {
            avatarImgOrInitials = `<img src="${escapeHtml(char.avatar)}" alt="${escapeHtml(char.name)}" decoding="async">`;
        } else if (char.avatar) {
            avatarImgOrInitials = `<div class="char-avatar-slot" data-batch-page="${batchPage}" data-avatar-src="${escapeHtml(char.avatar)}" data-char-name="${escapeHtml(char.name)}" data-char-initials="${escapeHtml(char.initials)}" data-char-color="${escapeHtml(char.color)}" style="width:100%;height:100%;display:flex;align-items:center;justify-content:center;background:#1a1b26;color:${char.color};font-weight:bold;">${escapeHtml(char.initials)}</div>`;
        } else {
            avatarImgOrInitials = `<div style="width: 100%; height: 100%; display: flex; align-items: center; justify-content: center; background: #1a1b26; color: ${char.color}; font-weight: bold;">${escapeHtml(char.initials)}</div>`;
        }

        charItem.innerHTML = `
            <div class="char-avatar-wrapper" title="${escapeHtml(tooltipText)}" style="${wrapperStyle}">
                ${avatarImgOrInitials}
                ${badgeHTML}
            </div>
            <span>${escapeHtml(char.name.split(' ')[0])}</span>
        `;

        if (shouldLoadAvatarNow && !isAlreadyCached) {
            const slot = charItem.querySelector('.char-avatar-slot');
            if (slot) loadCharacterSlotAvatar(slot);
        }

        let longPressTimer = null;
        let longPressTriggeredAt = 0;
        let pointerStart = null;

        charItem.addEventListener('click', (event) => {
            if (Date.now() - longPressTriggeredAt < 1200) {
                event.preventDefault();
                event.stopPropagation();
                longPressTriggeredAt = 0;
                return;
            }
            if (isDead) {
                alert('Este personagem está morto. Clique com o botão direito para revivê-lo.');
            } else if (isSolto) {
                assumirPersonagem(char.id);
            } else if (isStandby) {
                setActiveCharacter(char.id);
            } else if (isTaken) {
                alert(`Este personagem é de ${char.ownerName || 'outro usuário'}.`);
            }
        });

        charItem.addEventListener('contextmenu', (e) => {
            e.preventDefault();
            e.stopPropagation();
            if (Date.now() - longPressTriggeredAt < 1200) return;
            showContextMenu(e, char);
        });

        charItem.addEventListener('pointerdown', event => {
            if (event.pointerType !== 'touch') return;
            pointerStart = { x: event.clientX, y: event.clientY };
            clearTimeout(longPressTimer);
            longPressTimer = setTimeout(() => {
                longPressTriggeredAt = Date.now();
                showContextMenu({ clientX: event.clientX, clientY: event.clientY }, char);
            }, 550);
        });
        const cancelLongPress = () => {
            clearTimeout(longPressTimer);
            pointerStart = null;
        };
        charItem.addEventListener('pointerup', cancelLongPress);
        charItem.addEventListener('pointercancel', cancelLongPress);
        charItem.addEventListener('pointermove', event => {
            if (!pointerStart) return;
            if (Math.hypot(event.clientX - pointerStart.x, event.clientY - pointerStart.y) > 12) cancelLongPress();
        });

        return charItem;
    });

    const fragment = document.createDocumentFragment();
    for (let pageIndex = 0; pageIndex < pageCount; pageIndex += 1) {
        const page = document.createElement('div');
        page.className = 'char-page';
        page.setAttribute('role', 'group');
        page.setAttribute('aria-label', `Página ${pageIndex + 1} de ${pageCount} de personagens`);
        characterItems
            .slice(pageIndex * CHARACTER_AVATAR_BATCH_SIZE, (pageIndex + 1) * CHARACTER_AVATAR_BATCH_SIZE)
            .forEach(item => page.appendChild(item));
        fragment.appendChild(page);
    }

    const addCard = document.createElement('div');
    addCard.className = 'char-item desktop-add-character';
    addCard.innerHTML = `
        <div class="char-avatar-wrapper placeholder add" title="Adicionar personagem à sala">+</div>
        <span>Novo</span>
    `;
    addCard.addEventListener('click', openAddCharacterModal);
    fragment.appendChild(addCard);
    dom.characterList.appendChild(fragment);

    renderCharacterPageIndicators(pageCount);
    updateCharacterPagePosition();
    if (!isMobile) {
        setupDesktopCharacterAvatarObserver();
    }
}

export function updateCharacterPagePosition() {
    if (!dom.characterList) return;
    const isMobile = window.matchMedia('(max-width: 700px)').matches;
    dom.characterList.style.transform = isMobile ? `translateX(-${uiState.activeCharacterPage * 100}%)` : '';
    if (isMobile) {
        hydrateCharacterAvatarBatch(uiState.activeCharacterPage);
    }

    dom.characterPageIndicators?.querySelectorAll('.character-page-dot').forEach((dot, index) => {
        dot.setAttribute('aria-current', String(index === uiState.activeCharacterPage));
    });
}

export function setActiveCharacterPage(pageIndex, pageCount) {
    uiState.activeCharacterPage = Math.max(0, Math.min(pageIndex, pageCount - 1));
    updateCharacterPagePosition();
}

export function renderCharacterPageIndicators(pageCount) {
    if (!dom.characterPageIndicators) return;
    dom.characterPageIndicators.innerHTML = '';
    dom.characterPageIndicators.hidden = pageCount < 2;

    for (let pageIndex = 0; pageIndex < pageCount; pageIndex += 1) {
        const dot = document.createElement('button');
        dot.type = 'button';
        dot.className = 'character-page-dot';
        dot.setAttribute('aria-label', `Ir para a página ${pageIndex + 1} de personagens`);
        dot.setAttribute('aria-current', String(pageIndex === uiState.activeCharacterPage));
        dot.addEventListener('click', () => setActiveCharacterPage(pageIndex, pageCount));
        dom.characterPageIndicators.appendChild(dot);
    }
}

export function setActiveCharacter(charId) {
    const char = chatState.roomCharacters.find(c => c.id === charId);
    if (!char || char.isDead || char.ownerId !== chatState.currentUser.id) return;

    const nowIso = new Date().toISOString();
    char.lastUsed = Date.now();
    chatState.activeCharacterId = charId;

    renderDeck();
    updateInputUI();

    supabase
        .from('room_characters')
        .update({ last_used_at: nowIso })
        .eq('room_id', chatState.roomId)
        .eq('character_id', charId)
        .eq('owner_id', chatState.currentUser.id)
        .then(({ error }) => {
            if (error) console.error('Falha ao salvar última utilização do personagem:', error);
        });
}

export function setCharacterStandby(charId) {
    if (chatState.activeCharacterId === charId) {
        chatState.activeCharacterId = null;
    }
    renderDeck();
    updateInputUI();
}

export async function openAddCharacterModal() {
    if (!chatState.roomId) {
        alert('Nenhuma sala ativa encontrada. Volte ao Dashboard e acesse uma sala válida.');
        return;
    }

    if (!dom.modalAddRoomChar) return;

    await fetchUserWalletCharacters();
    walletState.activeFolderId = null;

    walletState.selectedCharIds.clear();
    chatState.roomCharacters.forEach(rc => {
        walletState.selectedCharIds.add(rc.id);
    });

    renderModalCharacterGrid();
    dom.modalAddRoomChar.classList.remove('hidden');
}

export function closeAddCharacterModal() {
    if (!dom.modalAddRoomChar) return;
    dom.modalAddRoomChar.classList.add('hidden');
}

export function renderModalCharacterGrid() {
    if (!dom.roomCharacterSelectGrid) return;

    dom.roomCharacterSelectGrid.style.display = 'grid';
    dom.roomCharacterSelectGrid.style.gridTemplateColumns = 'repeat(auto-fill, minmax(150px, 1fr))';
    dom.roomCharacterSelectGrid.style.gap = '16px';
    dom.roomCharacterSelectGrid.innerHTML = '';

    const fragment = document.createDocumentFragment();

    const addFolderCard = (folderId, name, count) => {
        const card = document.createElement('button');
        card.type = 'button';
        card.className = 'room-wallet-folder-card';
        card.innerHTML = `<span class="room-wallet-folder-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7a2 2 0 0 1 2-2h5l2 2h7a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"></path></svg></span><strong></strong><small>${count} personagem${count !== 1 ? 's' : ''}</small>`;
        card.querySelector('strong').textContent = name;
        card.addEventListener('click', () => {
            walletState.activeFolderId = folderId;
            renderModalCharacterGrid();
        });
        fragment.appendChild(card);
    };

    if (walletState.activeFolderId === null) {
        const heading = document.createElement('p');
        heading.className = 'room-wallet-folder-heading';
        heading.textContent = 'Escolha uma pasta para ver os personagens';
        fragment.appendChild(heading);

        walletState.folders.forEach(folder => {
            const count = walletState.characters.filter(char => char.folderId === folder.id).length;
            addFolderCard(folder.id, folder.name, count);
        });
        const unfiledCount = walletState.characters.filter(char => !char.folderId).length;
        if (unfiledCount) addFolderCard(UNFILED_WALLET_FOLDER, 'Sem pasta', unfiledCount);

        if (!walletState.folders.length && !unfiledCount) {
            const empty = document.createElement('p');
            empty.className = 'room-wallet-empty';
            empty.textContent = 'Sua carteira está vazia. Crie pastas e personagens na Carteira de personagens.';
            fragment.appendChild(empty);
        }
        dom.roomCharacterSelectGrid.appendChild(fragment);
        return;
    }

    const backButton = document.createElement('button');
    backButton.type = 'button';
    backButton.className = 'room-wallet-back-button';
    backButton.textContent = '← Voltar às pastas';
    backButton.addEventListener('click', () => {
        walletState.activeFolderId = null;
        renderModalCharacterGrid();
    });
    fragment.appendChild(backButton);

    const folderName = walletState.activeFolderId === UNFILED_WALLET_FOLDER
        ? 'Sem pasta'
        : walletState.folders.find(folder => folder.id === walletState.activeFolderId)?.name || 'Pasta';
    const heading = document.createElement('p');
    heading.className = 'room-wallet-folder-heading';
    heading.textContent = folderName;
    fragment.appendChild(heading);

    const folderCharacters = walletState.characters.filter(char => walletState.activeFolderId === UNFILED_WALLET_FOLDER
        ? !char.folderId
        : char.folderId === walletState.activeFolderId);

    if (!folderCharacters.length) {
        const empty = document.createElement('p');
        empty.className = 'room-wallet-empty';
        empty.textContent = 'Esta pasta ainda não tem personagens.';
        fragment.appendChild(empty);
        dom.roomCharacterSelectGrid.appendChild(fragment);
        return;
    }

    folderCharacters.forEach(char => {
        const isSelected = walletState.selectedCharIds.has(char.id);
        const card = document.createElement('div');
        card.className = `modal-char-card ${isSelected ? 'selected' : ''}`;
        card.style.background = isSelected ? '#191328' : '#161422';
        card.style.border = isSelected ? '1px solid #9333ea' : '1px solid #282436';
        card.style.borderRadius = '12px';
        card.style.padding = '18px 12px 14px';
        card.style.display = 'flex';
        card.style.flexDirection = 'column';
        card.style.alignItems = 'center';
        card.style.cursor = 'pointer';

        const avatarHTML = char.avatar
            ? `<img src="${char.avatar}" alt="${char.name}" loading="lazy" style="width:52px;height:52px;border-radius:10px;object-fit:cover;">`
            : `<div style="width:52px;height:52px;border-radius:10px;border:2px dashed ${char.color};display:flex;align-items:center;justify-content:center;font-weight:700;color:#fff;">${char.initials}</div>`;
        card.innerHTML = `<div style="margin-bottom:10px;">${avatarHTML}</div><span class="room-wallet-character-name"></span><button type="button" class="room-wallet-character-toggle">${isSelected ? '✓ Adicionado' : '+ Adicionar'}</button>`;
        card.querySelector('.room-wallet-character-name').textContent = char.name;
        card.querySelector('.room-wallet-character-toggle').classList.toggle('selected', isSelected);
        card.addEventListener('click', () => {
            if (walletState.selectedCharIds.has(char.id)) walletState.selectedCharIds.delete(char.id);
            else walletState.selectedCharIds.add(char.id);
            renderModalCharacterGrid();
        });
        fragment.appendChild(card);
    });

    dom.roomCharacterSelectGrid.appendChild(fragment);
}

export async function confirmAddCharacters() {
    if (!chatState.roomId) return;

    const currentInRoom = new Set(chatState.roomCharacters.map(rc => rc.id));
    const toAdd = [...walletState.selectedCharIds].filter(id => !currentInRoom.has(id));
    const toRemove = chatState.roomCharacters.filter(rc => !walletState.selectedCharIds.has(rc.id)).map(rc => rc.id);

    let changed = false;
    if (toAdd.length > 0) {
        const records = toAdd.map(charId => ({
            room_id: chatState.roomId,
            character_id: charId,
            owner_id: chatState.currentUser.id,
            last_used_at: new Date().toISOString()
        }));

        const { error } = await supabase.from('room_characters').insert(records);
        if (error) {
            console.error('Falha ao adicionar personagens à sala:', error);
            if (changed) { await syncRoomCharacters(); await broadcastRoomCharactersChanged(); }
            alert('Não foi possível adicionar os personagens à sala.');
            return;
        }
        changed = true;
    }

    if (toRemove.length > 0) {
        const { error } = await supabase
            .from('room_characters')
            .delete()
            .eq('room_id', chatState.roomId)
            .in('character_id', toRemove);
        if (error) {
            console.error('Falha ao remover personagens da sala:', error);
            if (changed) { await syncRoomCharacters(); await broadcastRoomCharactersChanged(); }
            alert('Não foi possível remover os personagens da sala.');
            return;
        }
        changed = true;
    }

    await fetchRoomCharacters();

    if (chatState.activeCharacterId && !chatState.roomCharacters.some(c => c.id === chatState.activeCharacterId && c.ownerId === chatState.currentUser.id && !c.isDead)) {
        chatState.activeCharacterId = null;
    }

    closeAddCharacterModal();
    renderDeck();
    updateInputUI();
    refreshMessageMentionsInDOM();
    if (changed) await broadcastRoomCharactersChanged();
}

export function showContextMenu(event, character) {
    removeContextMenu();

    const isMyChar = character.ownerId === chatState.currentUser.id;
    const menu = document.createElement('div');
    menu.className = 'context-menu';
    menu.id = 'char-context-menu';
    menu.style.top = `${event.clientY}px`;
    menu.style.left = `${event.clientX}px`;
    menu.innerHTML = `<button type="button" class="context-menu-item" data-action="perfil">${ICONS.user} Visualizar perfil</button>`;

    if (character.isDead) {
        menu.innerHTML += `
            <div class="context-menu-item" data-action="reviver">${ICONS.heartPulse} Reviver</div>
            <div class="context-menu-item danger" data-action="excluir">${ICONS.trash} Remover da sala</div>
        `;
    } else if (isMyChar) {
        menu.innerHTML += `
            <div class="context-menu-item" data-action="standby">${ICONS.pause} Stand-by</div>
            <div class="context-menu-item" data-action="soltar">${ICONS.unlock} Soltar</div>
            <div class="context-menu-item danger" data-action="matar">${ICONS.skull} Matar</div>
            <div class="context-menu-item danger" data-action="excluir">${ICONS.trash} Remover da sala</div>
        `;
    } else if (character.ownerId === null) {
        menu.innerHTML += `
            <div class="context-menu-item" data-action="assumir">${ICONS.hand} Assumir</div>
            <div class="context-menu-item danger" data-action="matar">${ICONS.skull} Matar</div>
            <div class="context-menu-item danger" data-action="excluir">${ICONS.trash} Remover da sala</div>
        `;
    } else {
        menu.innerHTML += `<div class="context-menu-item context-menu-owner" aria-disabled="true">${ICONS.user} ${escapeHtml(character.ownerName || 'Outro jogador')}</div>`;
    }

    document.body.appendChild(menu);
    const bounds = menu.getBoundingClientRect();
    menu.style.left = `${Math.max(8, Math.min(event.clientX, window.innerWidth - bounds.width - 8))}px`;
    menu.style.top = `${Math.max(8, Math.min(event.clientY, window.innerHeight - bounds.height - 8))}px`;

    menu.addEventListener('click', (e) => {
        const action = e.target.closest('.context-menu-item')?.getAttribute('data-action');
        if (action === 'perfil') showCharacterProfile(character.id);
        if (action === 'standby') setCharacterStandby(character.id);
        if (action === 'assumir') assumirPersonagem(character.id);
        if (action === 'soltar') soltarPersonagem(character.id);
        if (action === 'matar') matarPersonagem(character.id);
        if (action === 'reviver') reviverPersonagem(character.id);
        if (action === 'excluir') excluirPersonagem(character.id);
        removeContextMenu();
    });
}

export function removeContextMenu() {
    document.getElementById('char-context-menu')?.remove();
}

export async function matarPersonagem(charId) {
    const char = chatState.roomCharacters.find(c => c.id === charId);
    if (!char || char.isDead) return;
    if (!confirm(`Marcar "${char.name}" como morto nesta sala?`)) return;

    const prevIsDead = char.isDead;
    const prevOwnerId = char.ownerId;
    const prevOwnerName = char.ownerName;
    const prevLastUsed = char.lastUsed;
    const prevActiveId = chatState.activeCharacterId;

    char.isDead = true;
    char.ownerId = null;
    char.ownerName = null;
    char.lastUsed = 0;
    if (chatState.activeCharacterId === charId) chatState.activeCharacterId = null;

    renderDeck();
    updateInputUI();

    const { data, error } = await supabase
        .from('room_characters')
        .update({ is_dead: true, owner_id: null, last_used_at: null })
        .eq('room_id', chatState.roomId)
        .eq('character_id', charId)
        .or(`owner_id.eq.${chatState.currentUser.id},owner_id.is.null`)
        .select('id');

    if (error || !data?.length) {
        char.isDead = prevIsDead;
        char.ownerId = prevOwnerId;
        char.ownerName = prevOwnerName;
        char.lastUsed = prevLastUsed;
        chatState.activeCharacterId = prevActiveId;
        console.error('Falha ao matar personagem:', error);
        await syncRoomCharacters();
        return;
    }

    await broadcastRoomCharactersChanged();
}

export async function reviverPersonagem(charId) {
    const char = chatState.roomCharacters.find(c => c.id === charId);
    if (!char || !char.isDead) return;

    const prevIsDead = char.isDead;
    char.isDead = false;
    renderDeck();
    updateInputUI();

    const { data, error } = await supabase
        .from('room_characters')
        .update({ is_dead: false })
        .eq('room_id', chatState.roomId)
        .eq('character_id', charId)
        .select('id');

    if (error || !data?.length) {
        char.isDead = prevIsDead;
        console.error('Falha ao reviver personagem:', error);
        await syncRoomCharacters();
        return;
    }

    await broadcastRoomCharactersChanged();
}

export async function assumirPersonagem(charId) {
    const char = chatState.roomCharacters.find(c => c.id === charId);
    if (!char || char.isDead || char.ownerId !== null) return;

    const prevOwnerId = char.ownerId;
    const prevOwnerName = char.ownerName;
    const prevLastUsed = char.lastUsed;
    const prevActiveId = chatState.activeCharacterId;
    const nowIso = new Date().toISOString();

    char.ownerId = chatState.currentUser.id;
    char.ownerName = 'Você';
    char.lastUsed = Date.now();
    chatState.activeCharacterId = charId;
    renderDeck();
    updateInputUI();

    const { data, error } = await supabase
        .from('room_characters')
        .update({ owner_id: chatState.currentUser.id, last_used_at: nowIso })
        .eq('room_id', chatState.roomId)
        .eq('character_id', charId)
        .is('owner_id', null)
        .eq('is_dead', false)
        .select('id');

    if (error || !data?.length) {
        char.ownerId = prevOwnerId;
        char.ownerName = prevOwnerName;
        char.lastUsed = prevLastUsed;
        chatState.activeCharacterId = prevActiveId;
        await syncRoomCharacters();
        if (!error) {
            alert('Outro integrante assumiu esse personagem primeiro ou ele morreu. A lista foi atualizada.');
        } else {
            console.error('Falha ao assumir personagem:', error);
        }
        return;
    }

    broadcastRoomCharactersChanged();
}

export async function soltarPersonagem(charId) {
    const char = chatState.roomCharacters.find(c => c.id === charId);
    if (!char || char.ownerId !== chatState.currentUser.id) return;

    const prevOwnerId = char.ownerId;
    const prevOwnerName = char.ownerName;
    const prevLastUsed = char.lastUsed;
    const prevActiveId = chatState.activeCharacterId;

    char.ownerId = null;
    char.ownerName = null;
    char.lastUsed = 0;
    if (chatState.activeCharacterId === charId) chatState.activeCharacterId = null;
    renderDeck();
    updateInputUI();

    const { data, error } = await supabase
        .from('room_characters')
        .update({ owner_id: null, last_used_at: null })
        .eq('room_id', chatState.roomId)
        .eq('character_id', charId)
        .eq('owner_id', chatState.currentUser.id)
        .select('id');

    if (error) {
        char.ownerId = prevOwnerId;
        char.ownerName = prevOwnerName;
        char.lastUsed = prevLastUsed;
        chatState.activeCharacterId = prevActiveId;
        console.error('Falha ao soltar personagem:', error);
        await syncRoomCharacters();
        return;
    }

    if (data?.length) broadcastRoomCharactersChanged();
}

export async function excluirPersonagem(charId) {
    if (!confirm('Remover este personagem da sala?')) return;

    const { data, error } = await supabase
        .from('room_characters')
        .delete()
        .eq('room_id', chatState.roomId)
        .eq('character_id', charId)
        .or(`owner_id.eq.${chatState.currentUser.id},owner_id.is.null`)
        .select('id');

    if (!error) {
        await fetchRoomCharacters();
        if (chatState.activeCharacterId === charId) chatState.activeCharacterId = null;
        renderDeck();
        updateInputUI();
        refreshMessageMentionsInDOM();
        if (data?.length) await broadcastRoomCharactersChanged();
    } else {
        console.error('Falha ao remover personagem da sala:', error);
        await syncRoomCharacters();
    }
}

export async function showCharacterProfile(characterId) {
    const character = chatState.roomCharacters.find(item => item.id === characterId);
    if (!character) return;

    if (!uiState.characterProfileModal) {
        uiState.characterProfileModal = document.createElement('div');
        uiState.characterProfileModal.className = 'modal-overlay character-profile-overlay';
        uiState.characterProfileModal.innerHTML = `
            <section class="modal-card character-profile-card" role="dialog" aria-modal="true" aria-labelledby="character-profile-name">
                <button type="button" class="character-profile-close" aria-label="Fechar perfil">×</button>
                <div class="character-profile-avatar"></div>
                <h2 id="character-profile-name"></h2>
                <p class="character-profile-description"></p>
            </section>`;
        uiState.characterProfileModal.addEventListener('click', event => {
            if (event.target === uiState.characterProfileModal || event.target.closest('.character-profile-close')) {
                uiState.characterProfileModal.classList.add('hidden');
            }
        });
        document.body.appendChild(uiState.characterProfileModal);
    }

    const avatar = uiState.characterProfileModal.querySelector('.character-profile-avatar');
    avatar.classList.toggle('dead', Boolean(character.isDead));
    avatar.innerHTML = character.avatar
        ? `<img src="${character.avatar}" alt="Foto de ${character.name}">`
        : `<span style="color:${character.color}">${character.initials}</span>`;
    avatar.style.setProperty('--character-color', character.isDead ? '#6b7280' : (character.color || '#9d4edd'));
    uiState.characterProfileModal.querySelector('#character-profile-name').textContent = character.name;

    const descEl = uiState.characterProfileModal.querySelector('.character-profile-description');
    const cachedDesc = chatState.characterDescriptionsCache.get(character.id) ?? character.description;
    descEl.textContent = cachedDesc || 'Carregando descrição...';
    uiState.characterProfileModal.classList.remove('hidden');

    if (!chatState.characterDescriptionsCache.has(character.id)) {
        const { data } = await supabase
            .from('characters')
            .select('description')
            .eq('id', character.id)
            .maybeSingle();
        const loadedDesc = data?.description || '';
        chatState.characterDescriptionsCache.set(character.id, loadedDesc);
        character.description = loadedDesc;
        if (!uiState.characterProfileModal.classList.contains('hidden')) {
            descEl.textContent = loadedDesc || 'Este personagem ainda não possui uma descrição.';
        }
    }
}

export function updateInputUI() {
    const activeChar = chatState.roomCharacters.find(
        c => c.id === chatState.activeCharacterId && c.ownerId === chatState.currentUser.id && !c.isDead
    );
    if (chatState.isEncenacaoEnabled && activeChar) {
        if (dom.inputAvatar && activeChar.avatar) dom.inputAvatar.src = activeChar.avatar;
        if (dom.inputRoleLabel) {
            dom.inputRoleLabel.textContent = `Falando como ${activeChar.name}`;
            dom.inputRoleLabel.classList.remove('hidden');
        }
        if (dom.chatInput && !dom.chatInput.disabled) dom.chatInput.placeholder = `${activeChar.name} diz...`;
    } else {
        if (dom.inputAvatar) dom.inputAvatar.src = chatState.currentUser.avatar;
        if (dom.inputRoleLabel) dom.inputRoleLabel.classList.add('hidden');
        if (dom.chatInput && !dom.chatInput.disabled) dom.chatInput.placeholder = 'Digite sua mensagem base...';
    }
    updateMessageStylePreview();
}

export function initCharactersUI() {
    dom.btnAddCharacterMobile?.addEventListener('click', openAddCharacterModal);
    dom.btnCloseRoomCharModal?.addEventListener('click', closeAddCharacterModal);
    dom.btnConfirmRoomChars?.addEventListener('click', confirmAddCharacters);

    dom.modalAddRoomChar?.addEventListener('click', (e) => {
        if (e.target === dom.modalAddRoomChar) closeAddCharacterModal();
    });

    dom.toggleEncenacao?.addEventListener('change', (e) => {
        chatState.isEncenacaoEnabled = e.target.checked;
        if (dom.characterBar) dom.characterBar.classList.toggle('hidden', !chatState.isEncenacaoEnabled);
        renderDeck();
        updateInputUI();
    });

    if (dom.characterListViewport) {
        dom.characterListViewport.addEventListener('pointerdown', event => {
            if (window.matchMedia('(max-width: 700px)').matches) uiState.characterSwipeStartX = event.clientX;
        });

        dom.characterListViewport.addEventListener('pointerup', event => {
            if (uiState.characterSwipeStartX === null) return;
            const distance = event.clientX - uiState.characterSwipeStartX;
            uiState.characterSwipeStartX = null;
            const pageCount = dom.characterList?.querySelectorAll('.char-page').length || 1;
            if (Math.abs(distance) < 40 || pageCount < 2) return;
            setActiveCharacterPage(uiState.activeCharacterPage + (distance < 0 ? 1 : -1), pageCount);
        });

        dom.characterListViewport.addEventListener('pointercancel', () => {
            uiState.characterSwipeStartX = null;
        });

        dom.characterListViewport.addEventListener('wheel', event => {
            if (window.matchMedia('(max-width: 700px)').matches) return;
            const scrollTarget = dom.characterListViewport.scrollWidth > dom.characterListViewport.clientWidth
                ? dom.characterListViewport
                : dom.characterList;
            if (!scrollTarget || scrollTarget.scrollWidth <= scrollTarget.clientWidth) return;
            if (Math.abs(event.deltaY) > Math.abs(event.deltaX)) {
                event.preventDefault();
                scrollTarget.scrollLeft += event.deltaY;
            }
        }, { passive: false });
    }

    window.addEventListener('resize', () => {
        updateCharacterPagePosition();
        setupDesktopCharacterAvatarObserver();
    });
}

import { supabase } from '../config/supabase.js';
import { chatState, dom, RTC_ICE_CONFIG } from './state.js';
import { ICONS, formatMediaTime } from './utils.js';

function revealGlobePlayerHud() {
    if (!dom.mediaBroadcast || dom.mediaBroadcast.classList.contains('hidden')) return;
    dom.mediaBroadcast.classList.add('hud-visible');
    clearTimeout(chatState.playerHudTimer);
    if (dom.mediaBroadcastVideo && !dom.mediaBroadcastVideo.paused) {
        chatState.playerHudTimer = setTimeout(() => {
            dom.mediaBroadcast.classList.remove('hud-visible');
        }, 2800);
    }
}

function syncGlobePlayerControlsUI() {
    if (!dom.mediaBroadcastVideo || !dom.mediaBroadcast) return;

    const isPaused = dom.mediaBroadcastVideo.paused;
    dom.mediaBroadcast.classList.toggle('is-paused', isPaused);
    dom.mediaBroadcast.classList.toggle('is-viewer', !chatState.isMediaBroadcaster);

    if (dom.globeBtnPlayPause) {
        dom.globeBtnPlayPause.innerHTML = isPaused ? ICONS.playerPlay : ICONS.playerPause;
        dom.globeBtnPlayPause.setAttribute('aria-label', isPaused ? 'Reproduzir' : 'Pausar');
    }
    if (dom.globePlayerCenterIcon) {
        dom.globePlayerCenterIcon.innerHTML = isPaused ? ICONS.playerPlayLarge : ICONS.playerPauseLarge;
    }

    const isMuted = dom.mediaBroadcastVideo.muted || dom.mediaBroadcastVideo.volume === 0;
    if (dom.globeBtnMute) {
        dom.globeBtnMute.innerHTML = isMuted ? ICONS.volumeMuted : ICONS.volumeHigh;
    }
    if (dom.globeVolumeSlider) {
        dom.globeVolumeSlider.value = isMuted ? '0' : String(dom.mediaBroadcastVideo.volume);
    }

    const duration = dom.mediaBroadcastVideo.duration;
    const current = dom.mediaBroadcastVideo.currentTime || 0;
    if (dom.globePlayerCurrentTime) dom.globePlayerCurrentTime.textContent = formatMediaTime(current);
    if (dom.globePlayerDuration) {
        dom.globePlayerDuration.textContent = Number.isFinite(duration) && duration > 0 ? formatMediaTime(duration) : 'AO VIVO';
    }

    if (!chatState.isScrubbingTimeline && dom.globePlayerFill) {
        const pct = Number.isFinite(duration) && duration > 0 ? Math.min(100, Math.max(0, (current / duration) * 100)) : 100;
        dom.globePlayerFill.style.width = `${pct}%`;
        dom.globePlayerScrubber?.setAttribute('aria-valuenow', String(Math.round(pct)));
    }

    if (dom.globePlayerBuffer && Number.isFinite(duration) && duration > 0 && dom.mediaBroadcastVideo.buffered?.length) {
        const bufferedEnd = dom.mediaBroadcastVideo.buffered.end(dom.mediaBroadcastVideo.buffered.length - 1);
        const bufPct = Math.min(100, Math.max(0, (bufferedEnd / duration) * 100));
        dom.globePlayerBuffer.style.width = `${bufPct}%`;
    }

    if (dom.globeBtnFullscreen) {
        const isFs = document.fullscreenElement === dom.mediaBroadcast;
        dom.globeBtnFullscreen.innerHTML = isFs ? ICONS.fullscreenExit : ICONS.fullscreenEnter;
    }

    if (isPaused) {
        dom.mediaBroadcast.classList.add('hud-visible');
        clearTimeout(chatState.playerHudTimer);
    }
}

function scrubGlobePlayerToClientX(clientX) {
    if (!chatState.isMediaBroadcaster || !dom.globePlayerScrubber || !dom.mediaBroadcastVideo) return;
    const duration = dom.mediaBroadcastVideo.duration;
    if (!Number.isFinite(duration) || duration <= 0) return;

    const rect = dom.globePlayerScrubber.getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
    dom.mediaBroadcastVideo.currentTime = ratio * duration;
    if (dom.globePlayerFill) dom.globePlayerFill.style.width = `${ratio * 100}%`;
    syncGlobePlayerControlsUI();
}

export function setupGlobePlayerInteractions() {
    if (!dom.mediaBroadcast || !dom.mediaBroadcastVideo) return;

    dom.mediaBroadcastVideo.controls = false;
    dom.mediaBroadcastVideo.disablePictureInPicture = true;

    ['mousemove', 'pointerdown', 'touchstart'].forEach(evt => {
        dom.mediaBroadcast.addEventListener(evt, revealGlobePlayerHud, { passive: true });
    });

    const toggleHostPlayPause = () => {
        if (!chatState.isMediaBroadcaster) {
            revealGlobePlayerHud();
            return;
        }
        if (dom.mediaBroadcastVideo.paused) {
            dom.mediaBroadcastVideo.play().catch(() => {});
        } else {
            dom.mediaBroadcastVideo.pause();
        }
        syncGlobePlayerControlsUI();
        revealGlobePlayerHud();
    };

    dom.globePlayerCenterTrigger?.addEventListener('click', toggleHostPlayPause);
    dom.globeBtnPlayPause?.addEventListener('click', toggleHostPlayPause);

    dom.globeBtnRewind?.addEventListener('click', () => {
        if (!chatState.isMediaBroadcaster) return;
        dom.mediaBroadcastVideo.currentTime = Math.max(0, (dom.mediaBroadcastVideo.currentTime || 0) - 10);
        syncGlobePlayerControlsUI();
        revealGlobePlayerHud();
    });

    dom.globeBtnForward?.addEventListener('click', () => {
        if (!chatState.isMediaBroadcaster) return;
        const maxTime = Number.isFinite(dom.mediaBroadcastVideo.duration) ? dom.mediaBroadcastVideo.duration : Infinity;
        dom.mediaBroadcastVideo.currentTime = Math.min(maxTime, (dom.mediaBroadcastVideo.currentTime || 0) + 10);
        syncGlobePlayerControlsUI();
        revealGlobePlayerHud();
    });

    dom.globeBtnMute?.addEventListener('click', () => {
        dom.mediaBroadcastVideo.muted = !dom.mediaBroadcastVideo.muted;
        if (!dom.mediaBroadcastVideo.muted && dom.mediaBroadcastVideo.volume === 0) {
            dom.mediaBroadcastVideo.volume = 0.8;
        }
        syncGlobePlayerControlsUI();
        revealGlobePlayerHud();
    });

    dom.globeVolumeSlider?.addEventListener('input', () => {
        const val = Number(dom.globeVolumeSlider.value);
        dom.mediaBroadcastVideo.volume = val;
        dom.mediaBroadcastVideo.muted = val === 0;
        syncGlobePlayerControlsUI();
        revealGlobePlayerHud();
    });

    dom.globeBtnFullscreen?.addEventListener('click', () => {
        if (document.fullscreenElement === dom.mediaBroadcast) {
            document.exitFullscreen().catch(() => {});
        } else if (dom.mediaBroadcast.requestFullscreen) {
            dom.mediaBroadcast.requestFullscreen().catch(() => {});
        }
        revealGlobePlayerHud();
    });

    document.addEventListener('fullscreenchange', syncGlobePlayerControlsUI);

    if (dom.globePlayerScrubber) {
        dom.globePlayerScrubber.addEventListener('pointerdown', (e) => {
            if (!chatState.isMediaBroadcaster) return;
            chatState.isScrubbingTimeline = true;
            dom.globePlayerScrubber.setPointerCapture?.(e.pointerId);
            scrubGlobePlayerToClientX(e.clientX);
        });

        dom.globePlayerScrubber.addEventListener('pointermove', (e) => {
            if (!chatState.isScrubbingTimeline) return;
            scrubGlobePlayerToClientX(e.clientX);
        });

        const stopScrubbing = () => {
            if (!chatState.isScrubbingTimeline) return;
            chatState.isScrubbingTimeline = false;
            syncGlobePlayerControlsUI();
        };

        dom.globePlayerScrubber.addEventListener('pointerup', stopScrubbing);
        dom.globePlayerScrubber.addEventListener('pointercancel', stopScrubbing);
    }

    ['play', 'pause', 'timeupdate', 'durationchange', 'progress', 'volumechange'].forEach(evt => {
        dom.mediaBroadcastVideo.addEventListener(evt, syncGlobePlayerControlsUI);
    });
}

function setMediaPreloadProgressUI({ visible, percent = 0, label = '' }) {
    if (!dom.mediaPreloadProgress) return;
    dom.mediaPreloadProgress.classList.toggle('hidden', !visible);
    const clamped = Math.max(0, Math.min(100, Math.round(percent)));
    dom.mediaPreloadProgress.setAttribute('aria-valuenow', String(clamped));
    if (dom.mediaPreloadFill) {
        dom.mediaPreloadFill.style.width = `${clamped}%`;
    }
    if (dom.mediaPreloadLabel && label) {
        dom.mediaPreloadLabel.textContent = label;
    }
}

export function renderLocalMediaLibrary() {
    if (!dom.mediaLibrary) return;
    const previous = dom.mediaLibrary.value;
    dom.mediaLibrary.replaceChildren(
        new Option(chatState.mediaAssets.length ? 'Selecione um vídeo' : 'Nenhum vídeo adicionado', '')
    );
    chatState.mediaAssets.forEach(asset => {
        const label = asset.ready ? asset.name : `${asset.name} (carregando...)`;
        dom.mediaLibrary.add(new Option(label, asset.id));
    });
    dom.mediaLibrary.value = chatState.mediaAssets.some(asset => asset.id === previous)
        ? previous
        : (chatState.mediaAssets[0]?.id || '');
    dom.mediaLibrary.disabled = !chatState.mediaAssets.length || chatState.isPreloadingMedia;
    updateMediaButtons();
}

export function updateMediaButtons() {
    const selectedAsset = chatState.mediaAssets.find(asset => asset.id === dom.mediaLibrary?.value);
    const isReady = Boolean(selectedAsset && selectedAsset.ready);
    if (dom.btnAddMedia) dom.btnAddMedia.disabled = chatState.isPreloadingMedia;
    if (dom.btnBroadcastMedia) {
        dom.btnBroadcastMedia.disabled = !isReady || chatState.isPreloadingMedia || !chatState.mediaRealtimeConnected;
    }
    if (dom.btnDeleteMedia) {
        dom.btnDeleteMedia.disabled = !selectedAsset || chatState.isPreloadingMedia;
    }
    if (dom.mediaChannelStatus) {
        dom.mediaChannelStatus.textContent = chatState.mediaRealtimeError
            ? 'Canal de sinalização indisponível'
            : '';
        dom.mediaChannelStatus.classList.toggle('hidden', !chatState.mediaRealtimeError);
        dom.mediaChannelStatus.classList.toggle('media-channel-status-error', chatState.mediaRealtimeError);
    }
}

function preloadFileIntoMemoryBlob(file, onProgress) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();

        reader.onprogress = (event) => {
            if (event.lengthComputable && typeof onProgress === 'function') {
                onProgress((event.loaded / event.total) * 100);
            }
        };

        reader.onload = () => {
            try {
                const buffer = reader.result;
                const memoryBlob = new Blob([buffer], { type: file.type || 'video/mp4' });
                const blobUrl = URL.createObjectURL(memoryBlob);
                resolve(blobUrl);
            } catch (err) {
                reject(err);
            }
        };

        reader.onerror = () => {
            reject(reader.error || new Error('Falha ao carregar o arquivo de vídeo em memória.'));
        };

        reader.readAsArrayBuffer(file);
    });
}

function warmupVideoMetadataAndFirstFrame(blobUrl) {
    return new Promise((resolve, reject) => {
        const probeVideo = document.createElement('video');
        probeVideo.preload = 'auto';
        probeVideo.muted = true;
        probeVideo.playsInline = true;
        probeVideo.src = blobUrl;

        let settled = false;
        const cleanup = () => {
            probeVideo.removeEventListener('loadeddata', onReady);
            probeVideo.removeEventListener('canplaythrough', onReady);
            probeVideo.removeEventListener('error', onError);
            probeVideo.pause();
            probeVideo.removeAttribute('src');
            probeVideo.load();
        };

        const onReady = () => {
            if (settled) return;
            settled = true;
            cleanup();
            resolve();
        };

        const onError = () => {
            if (settled) return;
            settled = true;
            cleanup();
            reject(new Error('O navegador não conseguiu decodificar este vídeo.'));
        };

        probeVideo.addEventListener('loadeddata', onReady, { once: true });
        probeVideo.addEventListener('canplaythrough', onReady, { once: true });
        probeVideo.addEventListener('error', onError, { once: true });
        probeVideo.load();
    });
}

export async function addLocalMediaFiles(files) {
    if (!files?.length || chatState.isPreloadingMedia) return;

    const videoFiles = Array.from(files).filter(file => file.type.startsWith('video/'));
    if (!videoFiles.length) return;

    chatState.isPreloadingMedia = true;
    renderLocalMediaLibrary();
    updateMediaButtons();

    let addedLastId = null;

    try {
        for (let i = 0; i < videoFiles.length; i += 1) {
            const file = videoFiles[i];
            const prefix = videoFiles.length > 1 ? `(${i + 1}/${videoFiles.length}) ` : '';

            setMediaPreloadProgressUI({
                visible: true,
                percent: 0,
                label: `${prefix}Carregando vídeo... 0%`
            });

            const objectUrl = await preloadFileIntoMemoryBlob(file, (pct) => {
                const scaledPct = Math.round(pct * 0.9);
                setMediaPreloadProgressUI({
                    visible: true,
                    percent: scaledPct,
                    label: `${prefix}Carregando vídeo... ${scaledPct}%`
                });
            });

            setMediaPreloadProgressUI({
                visible: true,
                percent: 95,
                label: `${prefix}Preparando vídeo... 95%`
            });

            try {
                await warmupVideoMetadataAndFirstFrame(objectUrl);
            } catch (decodeError) {
                URL.revokeObjectURL(objectUrl);
                throw decodeError;
            }

            const id = crypto.randomUUID();
            chatState.mediaAssets.push({
                id,
                name: file.name,
                file,
                url: objectUrl,
                ready: true
            });
            addedLastId = id;

            setMediaPreloadProgressUI({
                visible: true,
                percent: 100,
                label: `${prefix}Vídeo pronto (100%)`
            });
        }
    } catch (error) {
        console.error('Erro ao pré-carregar vídeo:', error);
        alert(error?.message || 'Não foi possível carregar este vídeo.');
        setMediaPreloadProgressUI({ visible: false });
    } finally {
        chatState.isPreloadingMedia = false;
        renderLocalMediaLibrary();
        if (addedLastId && dom.mediaLibrary) {
            dom.mediaLibrary.value = addedLastId;
        }
        updateMediaButtons();

        if (addedLastId) {
            setTimeout(() => {
                if (!chatState.isPreloadingMedia) {
                    setMediaPreloadProgressUI({ visible: false });
                }
            }, 1800);
        }
    }
}

export function clearLocalMediaAssets() {
    chatState.mediaAssets.forEach(asset => {
        if (asset.url) URL.revokeObjectURL(asset.url);
    });
    chatState.mediaAssets = [];
    chatState.isPreloadingMedia = false;
    setMediaPreloadProgressUI({ visible: false });
    if (dom.mediaLibrary) {
        dom.mediaLibrary.replaceChildren(new Option('Nenhum vídeo adicionado', ''));
        dom.mediaLibrary.value = '';
        dom.mediaLibrary.disabled = true;
    }
    updateMediaButtons();
}

async function sendMediaSignal(event, payload) {
    if (!chatState.mediaChannel) return false;
    const result = await chatState.mediaChannel.send({
        type: 'broadcast',
        event,
        payload: {
            ...payload,
            from_id: chatState.currentUser.id,
            sent_at: Date.now()
        }
    });
    const status = typeof result === 'string' ? result : result?.status;
    return status === 'ok';
}

export function closeHostPeerConnection(peerId) {
    const pc = chatState.hostPeerConnections.get(peerId);
    if (pc) {
        try { pc.close(); } catch (_) {}
        chatState.hostPeerConnections.delete(peerId);
    }
    chatState.pendingHostIceCandidates.delete(peerId);
}

function closeAllHostPeerConnections() {
    for (const peerId of [...chatState.hostPeerConnections.keys()]) {
        closeHostPeerConnection(peerId);
    }
}

function closeViewerPeerConnection() {
    if (chatState.viewerPeerConnection) {
        try { chatState.viewerPeerConnection.close(); } catch (_) {}
        chatState.viewerPeerConnection = null;
    }
    chatState.pendingViewerIceCandidates = [];
}

function waitForRenderedVideoFrame(videoEl, timeoutMs = 4000) {
    if (!videoEl) return Promise.resolve();
    return new Promise(resolve => {
        let settled = false;
        const finish = () => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            resolve();
        };
        const timer = setTimeout(finish, timeoutMs);

        if (typeof videoEl.requestVideoFrameCallback === 'function') {
            videoEl.requestVideoFrameCallback(() => finish());
            return;
        }

        const checkFrame = () => {
            if (videoEl.readyState >= 2 && videoEl.videoWidth > 0 && videoEl.currentTime > 0) {
                finish();
            } else if (!settled) {
                requestAnimationFrame(checkFrame);
            }
        };
        requestAnimationFrame(checkFrame);
    });
}

function buildReliableLocalStream(videoEl) {
    if (!videoEl) return null;

    if (typeof chatState.canvasCaptureCleanup === 'function') {
        chatState.canvasCaptureCleanup();
        chatState.canvasCaptureCleanup = null;
    }

    let rawStream = null;
    if (typeof videoEl.captureStream === 'function') {
        rawStream = videoEl.captureStream(30);
    } else if (typeof videoEl.mozCaptureStream === 'function') {
        rawStream = videoEl.mozCaptureStream(30);
    }

    const rawVideoTracks = rawStream ? rawStream.getVideoTracks() : [];
    const rawAudioTracks = rawStream ? rawStream.getAudioTracks() : [];
    const hasLiveUnmutedVideo = rawVideoTracks.some(
        t => t.readyState === 'live' && !t.muted
    );

    if (rawStream && hasLiveUnmutedVideo) {
        return rawStream;
    }

    const width = videoEl.videoWidth || 1280;
    const height = videoEl.videoHeight || 720;
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d', { alpha: false });

    let stopped = false;
    const drawFrame = () => {
        if (stopped) return;
        if (videoEl.readyState >= 2 && !videoEl.paused && !videoEl.ended) {
            if (canvas.width !== videoEl.videoWidth && videoEl.videoWidth > 0) {
                canvas.width = videoEl.videoWidth;
                canvas.height = videoEl.videoHeight;
            }
            ctx.drawImage(videoEl, 0, 0, canvas.width, canvas.height);
        }
        if (typeof videoEl.requestVideoFrameCallback === 'function') {
            videoEl.requestVideoFrameCallback(drawFrame);
        } else {
            requestAnimationFrame(drawFrame);
        }
    };
    ctx.drawImage(videoEl, 0, 0, canvas.width, canvas.height);
    drawFrame();

    const canvasStream = canvas.captureStream(30);
    rawAudioTracks.forEach(track => canvasStream.addTrack(track));

    chatState.canvasCaptureCleanup = () => {
        stopped = true;
        canvasStream.getTracks().forEach(t => t.stop());
    };

    return canvasStream;
}

function preferCompatibleVideoCodecs(pc) {
    if (!pc || typeof pc.getTransceivers !== 'function') return;
    const capabilities = RTCRtpReceiver.getCapabilities?.('video');
    if (!capabilities?.codecs?.length) return;

    const preferredOrder = ['video/VP8', 'video/H264', 'video/VP9'];
    const sortedCodecs = [...capabilities.codecs].sort((a, b) => {
        const idxA = preferredOrder.findIndex(m => m.toLowerCase() === a.mimeType.toLowerCase());
        const idxB = preferredOrder.findIndex(m => m.toLowerCase() === b.mimeType.toLowerCase());
        const rankA = idxA === -1 ? 99 : idxA;
        const rankB = idxB === -1 ? 99 : idxB;
        return rankA - rankB;
    });

    pc.getTransceivers().forEach(transceiver => {
        if (transceiver.sender?.track?.kind === 'video' && typeof transceiver.setCodecPreferences === 'function') {
            try {
                transceiver.setCodecPreferences(sortedCodecs);
            } catch (_) {}
        }
    });
}

export async function createOfferForViewer(viewerId) {
    if (!chatState.isMediaBroadcaster || !chatState.activeMedia || !chatState.localMediaStream) return;
    if (!viewerId || viewerId === chatState.currentUser.id) return;

    const existingConnection = chatState.hostPeerConnections.get(viewerId);
    if (existingConnection && !['failed', 'closed'].includes(existingConnection.connectionState)) return;

    closeHostPeerConnection(viewerId);

    const pc = new RTCPeerConnection(RTC_ICE_CONFIG);
    chatState.hostPeerConnections.set(viewerId, pc);

    chatState.localMediaStream.getTracks().forEach(track => {
        pc.addTrack(track, chatState.localMediaStream);
    });
    preferCompatibleVideoCodecs(pc);

    pc.onicecandidate = ({ candidate }) => {
        if (candidate) {
            sendMediaSignal('webrtc_ice', {
                to_id: viewerId,
                candidate: candidate.toJSON()
            });
        }
    };

    pc.onconnectionstatechange = () => {
        if (['failed', 'closed'].includes(pc.connectionState)) {
            closeHostPeerConnection(viewerId);
        }
    };

    try {
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        await sendMediaSignal('webrtc_offer', {
            to_id: viewerId,
            title: chatState.activeMedia.name,
            sdp: pc.localDescription
        });
    } catch (error) {
        console.error('Erro ao criar oferta WebRTC para espectador:', error);
        closeHostPeerConnection(viewerId);
    }
}

async function handleViewerOffer(payload) {
    if (chatState.isMediaBroadcaster) return;
    if (!payload.from_id || payload.from_id === chatState.currentUser.id) return;
    if (payload.to_id && payload.to_id !== chatState.currentUser.id) return;
    if (!payload.sdp || !dom.mediaBroadcast || !dom.mediaBroadcastVideo) return;

    closeViewerPeerConnection();
    chatState.mediaBroadcasterId = payload.from_id;

    const pc = new RTCPeerConnection(RTC_ICE_CONFIG);
    chatState.viewerPeerConnection = pc;
    const inboundStream = new MediaStream();

    pc.ontrack = (event) => {
        if (event.track && !inboundStream.getTracks().some(t => t.id === event.track.id)) {
            inboundStream.addTrack(event.track);
        }
        const remoteStream = event.streams?.[0] || inboundStream;

        dom.mediaBroadcast.classList.remove('hidden');
        dom.mediaBroadcastTitle.textContent = payload.title || 'Transmissão da sala';
        dom.btnStopMedia?.classList.add('hidden');
        dom.mediaBroadcastVideo.controls = false;
        dom.mediaBroadcastVideo.playsInline = true;
        dom.mediaBroadcastVideo.setAttribute('playsinline', '');
        dom.mediaBroadcastVideo.setAttribute('webkit-playsinline', '');

        if (dom.mediaBroadcastVideo.srcObject !== remoteStream) {
            dom.mediaBroadcastVideo.srcObject = remoteStream;
        }

        dom.mediaBroadcastVideo.muted = false;
        chatState.mediaMutedForAutoplay = false;
        dom.btnEnableMediaAudio?.classList.add('hidden');
        dom.mediaAutoplayNotice?.classList.add('hidden');

        const tryPlayRemote = () => {
            syncGlobePlayerControlsUI();
            revealGlobePlayerHud();

            dom.mediaBroadcastVideo.play().then(() => {
                syncGlobePlayerControlsUI();
                revealGlobePlayerHud();
            }).catch(() => {
                showAutoplayFallback();
            });
        };

        tryPlayRemote();
        event.track.onunmute = () => {
            tryPlayRemote();
        };
    };

    pc.onicecandidate = ({ candidate }) => {
        if (candidate) {
            sendMediaSignal('webrtc_ice', {
                to_id: chatState.mediaBroadcasterId,
                candidate: candidate.toJSON()
            });
        }
    };

    pc.onconnectionstatechange = () => {
        if (['failed', 'closed'].includes(pc.connectionState)) {
            closeMediaBroadcast(false);
        }
    };

    try {
        await pc.setRemoteDescription(new RTCSessionDescription(payload.sdp));

        const queued = chatState.pendingViewerIceCandidates.splice(0);
        for (const candidate of queued) {
            await pc.addIceCandidate(new RTCIceCandidate(candidate)).catch(() => {});
        }

        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        await sendMediaSignal('webrtc_answer', {
            to_id: chatState.mediaBroadcasterId,
            sdp: pc.localDescription
        });
    } catch (error) {
        console.error('Erro ao aceitar transmissão WebRTC:', error);
        closeMediaBroadcast(false);
    }
}

async function handleHostAnswer(payload) {
    if (!chatState.isMediaBroadcaster) return;
    if (payload.to_id && payload.to_id !== chatState.currentUser.id) return;
    const pc = chatState.hostPeerConnections.get(payload.from_id);
    if (!pc || !payload.sdp) return;

    try {
        await pc.setRemoteDescription(new RTCSessionDescription(payload.sdp));
        const queued = chatState.pendingHostIceCandidates.get(payload.from_id) || [];
        chatState.pendingHostIceCandidates.delete(payload.from_id);
        for (const candidate of queued) {
            await pc.addIceCandidate(new RTCIceCandidate(candidate)).catch(() => {});
        }
    } catch (error) {
        console.error('Erro ao aplicar resposta WebRTC:', error);
    }
}

async function handleIceCandidate(payload) {
    if (payload.to_id && payload.to_id !== chatState.currentUser.id) return;
    if (!payload.candidate) return;

    if (chatState.isMediaBroadcaster) {
        const pc = chatState.hostPeerConnections.get(payload.from_id);
        if (pc && pc.remoteDescription) {
            await pc.addIceCandidate(new RTCIceCandidate(payload.candidate)).catch(() => {});
        } else {
            const list = chatState.pendingHostIceCandidates.get(payload.from_id) || [];
            list.push(payload.candidate);
            chatState.pendingHostIceCandidates.set(payload.from_id, list);
        }
    } else if (payload.from_id === chatState.mediaBroadcasterId) {
        const pc = chatState.viewerPeerConnection;
        if (pc && pc.remoteDescription) {
            await pc.addIceCandidate(new RTCIceCandidate(payload.candidate)).catch(() => {});
        } else {
            chatState.pendingViewerIceCandidates.push(payload.candidate);
        }
    }
}

export function setupMediaBroadcast() {
    if (!chatState.roomId) return;
    chatState.mediaChannel = supabase.channel(`room_${chatState.roomId}_media`, {
        config: { broadcast: { ack: false, self: false } }
    });

    chatState.mediaChannel
        .on('broadcast', { event: 'webrtc_join' }, ({ payload }) => {
            if (!payload || !chatState.isMediaBroadcaster || !chatState.activeMedia) return;
            if (payload.to_id === chatState.currentUser.id && payload.from_id && payload.from_id !== chatState.currentUser.id) {
                createOfferForViewer(payload.from_id);
            }
        })
        .on('broadcast', { event: 'webrtc_live' }, ({ payload }) => {
            if (!payload || payload.from_id === chatState.currentUser.id || chatState.isMediaBroadcaster) return;
            if (chatState.mediaBroadcasterId && chatState.mediaBroadcasterId !== payload.from_id) return;
            if (payload.from_id) {
                chatState.mediaBroadcasterId = payload.from_id;
                sendMediaSignal('webrtc_join', { to_id: payload.from_id });
            }
        })
        .on('broadcast', { event: 'webrtc_offer' }, ({ payload }) => {
            if (payload) handleViewerOffer(payload);
        })
        .on('broadcast', { event: 'webrtc_answer' }, ({ payload }) => {
            if (payload) handleHostAnswer(payload);
        })
        .on('broadcast', { event: 'webrtc_ice' }, ({ payload }) => {
            if (payload) handleIceCandidate(payload);
        })
        .on('broadcast', { event: 'webrtc_stop' }, ({ payload }) => {
            if (!payload || chatState.isMediaBroadcaster) return;
            if (payload.from_id === chatState.mediaBroadcasterId) {
                closeMediaBroadcast(false);
            }
        })
        .subscribe((status, error) => {
            if (status === 'SUBSCRIBED') {
                chatState.mediaRealtimeConnected = true;
                chatState.mediaRealtimeError = false;
                updateMediaButtons();

                if (chatState.isMediaBroadcaster && chatState.activeMedia) {
                    sendMediaSignal('webrtc_live', { title: chatState.activeMedia.name });
                } else if (!chatState.isMediaBroadcaster) {
                    sendMediaSignal('webrtc_join', { to_id: chatState.mediaBroadcasterId });
                }
            }
            if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
                chatState.mediaRealtimeConnected = false;
                chatState.mediaRealtimeError = true;
                updateMediaButtons();
                console.error('Canal de transmissão indisponível:', status, error);
            }
        });
}

function showAutoplayFallback() {
    chatState.mediaMutedForAutoplay = true;
    if (dom.mediaBroadcastVideo) dom.mediaBroadcastVideo.muted = true;
    dom.btnEnableMediaAudio?.classList.remove('hidden');
    dom.mediaAutoplayNotice?.classList.remove('hidden');
    syncGlobePlayerControlsUI();
    revealGlobePlayerHud();
    dom.mediaBroadcastVideo?.play().catch(() => {});
}

export async function startMediaBroadcast() {
    if (chatState.isPreloadingMedia) return;
    if (!chatState.mediaRealtimeConnected) {
        alert('Aguarde a conexão do canal da sala para iniciar a transmissão.');
        return;
    }

    const asset = chatState.mediaAssets.find(item => item.id === dom.mediaLibrary?.value);
    if (!asset || !asset.ready) return;

    closeViewerPeerConnection();

    if (chatState.activeMedia) {
        closeAllHostPeerConnections();
        if (typeof chatState.canvasCaptureCleanup === 'function') {
            chatState.canvasCaptureCleanup();
            chatState.canvasCaptureCleanup = null;
        }
        if (chatState.localMediaStream) {
            chatState.localMediaStream.getTracks().forEach(track => track.stop());
            chatState.localMediaStream = null;
        }
    }

    chatState.activeMedia = asset;
    chatState.mediaBroadcasterId = chatState.currentUser.id;
    chatState.isMediaBroadcaster = true;
    dom.mediaBroadcastVideo.srcObject = null;
    dom.mediaBroadcastVideo.src = asset.url;
    dom.mediaBroadcastVideo.controls = false;
    dom.mediaBroadcastVideo.muted = false;
    dom.mediaBroadcastVideo.playsInline = true;
    dom.mediaBroadcastVideo.setAttribute('playsinline', '');
    dom.mediaBroadcastTitle.textContent = asset.name;
    dom.mediaBroadcast.classList.remove('hidden');
    dom.btnStopMedia?.classList.remove('hidden');
    dom.btnEnableMediaAudio?.classList.add('hidden');
    dom.mediaAutoplayNotice?.classList.add('hidden');

    try {
        await dom.mediaBroadcastVideo.play();
        await waitForRenderedVideoFrame(dom.mediaBroadcastVideo);
    } catch (error) {
        console.error('Não foi possível reproduzir o vídeo local:', error);
        alert('Seu navegador não conseguiu reproduzir este formato de vídeo.');
        await closeMediaBroadcast(false);
        return;
    }

    syncGlobePlayerControlsUI();
    revealGlobePlayerHud();

    const stream = buildReliableLocalStream(dom.mediaBroadcastVideo);
    if (!stream) {
        alert('Este navegador não suporta captura direta de stream de vídeo.');
        await closeMediaBroadcast(false);
        return;
    }

    chatState.localMediaStream = stream;

    await sendMediaSignal('webrtc_live', { title: asset.name });

    if (dom.mediaBroadcast.requestFullscreen) {
        dom.mediaBroadcast.requestFullscreen().catch(() => {});
    }
}

export async function closeMediaBroadcast(notify = false) {
    if (notify && chatState.isMediaBroadcaster && chatState.mediaChannel && chatState.mediaRealtimeConnected) {
        await sendMediaSignal('webrtc_stop', {});
    }

    clearTimeout(chatState.playerHudTimer);
    chatState.activeMedia = null;
    chatState.isMediaBroadcaster = false;
    chatState.mediaBroadcasterId = null;
    closeAllHostPeerConnections();
    closeViewerPeerConnection();

    if (typeof chatState.canvasCaptureCleanup === 'function') {
        chatState.canvasCaptureCleanup();
        chatState.canvasCaptureCleanup = null;
    }

    if (chatState.localMediaStream) {
        chatState.localMediaStream.getTracks().forEach(track => track.stop());
        chatState.localMediaStream = null;
    }

    if (dom.mediaBroadcastVideo) {
        dom.mediaBroadcastVideo.pause();
        dom.mediaBroadcastVideo.srcObject = null;
        dom.mediaBroadcastVideo.removeAttribute('src');
        dom.mediaBroadcastVideo.load();
    }

    dom.mediaBroadcast?.classList.add('hidden');
    dom.btnStopMedia?.classList.add('hidden');
    dom.btnEnableMediaAudio?.classList.add('hidden');
    dom.mediaAutoplayNotice?.classList.add('hidden');
    if (document.fullscreenElement === dom.mediaBroadcast) {
        document.exitFullscreen().catch(() => {});
    }
}

export function initMediaBroadcastUI() {
    setupGlobePlayerInteractions();

    dom.btnAddMedia?.addEventListener('click', () => !chatState.isPreloadingMedia && dom.mediaFileInput?.click());
    dom.mediaFileInput?.addEventListener('change', async () => {
        const selectedFiles = dom.mediaFileInput.files ? Array.from(dom.mediaFileInput.files) : [];
        dom.mediaFileInput.value = '';
        await addLocalMediaFiles(selectedFiles);
    });
    dom.mediaLibrary?.addEventListener('change', updateMediaButtons);
    dom.mediaControlsToggle?.addEventListener('click', () => {
        const expanded = dom.mediaControlsToggle.getAttribute('aria-expanded') !== 'true';
        dom.mediaControlsToggle.setAttribute('aria-expanded', String(expanded));
        dom.chatHeader?.classList.toggle('mobile-room-options-expanded', expanded);
        const label = dom.mediaControlsToggle.querySelector('.media-controls-toggle-label');
        if (label) label.textContent = expanded ? 'Recolher opções' : 'Expandir opções';
        dom.mediaControlsToggle.setAttribute('aria-label', expanded ? 'Recolher opções de mídia' : 'Mostrar opções de mídia');
        dom.mediaControlsToggle.title = expanded ? 'Recolher opções de mídia' : 'Opções de mídia';
    });
    dom.btnBroadcastMedia?.addEventListener('click', startMediaBroadcast);
    dom.btnDeleteMedia?.addEventListener('click', async () => {
        if (chatState.isPreloadingMedia) return;
        const index = chatState.mediaAssets.findIndex(item => item.id === dom.mediaLibrary.value);
        if (index === -1) return;
        const [removed] = chatState.mediaAssets.splice(index, 1);
        if (chatState.activeMedia?.id === removed.id) {
            await closeMediaBroadcast(true);
        }
        if (removed.url) URL.revokeObjectURL(removed.url);
        renderLocalMediaLibrary();
    });
    dom.btnStopMedia?.addEventListener('click', () => chatState.isMediaBroadcaster && closeMediaBroadcast(true));
    dom.btnEnableMediaAudio?.addEventListener('click', async () => {
        chatState.mediaMutedForAutoplay = false;
        dom.mediaBroadcastVideo.muted = false;
        dom.btnEnableMediaAudio.classList.add('hidden');
        dom.mediaAutoplayNotice?.classList.add('hidden');
        syncGlobePlayerControlsUI();
        try { await dom.mediaBroadcastVideo.play(); } catch (_) { showAutoplayFallback(); }
    });
    dom.mediaBroadcastVideo?.addEventListener('ended', () => {
        if (chatState.isMediaBroadcaster && chatState.activeMedia) {
            closeMediaBroadcast(true);
        }
    });
}
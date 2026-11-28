if ('serviceWorker' in navigator) {
    const clientVersion = 'theglobe-pwa-v5';
    const hadController = Boolean(navigator.serviceWorker.controller);

    navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (!hadController || sessionStorage.getItem('pwa-client-version') === clientVersion) return;
        sessionStorage.setItem('pwa-client-version', clientVersion);
        window.location.reload();
    });

    navigator.serviceWorker
        .register('/sw.js', { scope: '/', updateViaCache: 'none' })
        .then(registration => registration.update())
        .catch((err) => console.warn('[PWA] Falha ao atualizar Service Worker:', err));
}

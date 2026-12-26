import { supabase } from '../config/supabase.js';

// ==========================================
// 1. MAPEAMENTO DOS ELEMENTOS
// ==========================================
const sidebarName = document.getElementById('sidebar-name');
const sidebarEmail = document.getElementById('sidebar-email');
const mainProfileName = document.getElementById('main-profile-name');
const mainProfileEmail = document.getElementById('main-profile-email');

const sidebarAvatar = document.getElementById('sidebar-avatar');
const mainProfileAvatar = document.getElementById('main-profile-avatar');
const avatarFileInput = document.getElementById('avatar-file-input');

const profileBanner = document.getElementById('profile-banner');
const bannerColorPicker = document.getElementById('banner-color-picker');

const btnLogout = document.getElementById('btn-logout');
const btnChangeUsername = document.getElementById('btn-change-username');
const usernameModal = document.getElementById('username-modal');
const usernameForm = document.getElementById('username-form');
const usernameInput = document.getElementById('username-input');
const btnCancelUsername = document.getElementById('btn-cancel-username');

const welcomeModal = document.getElementById('welcome-modal');
const btnCloseWelcome = document.getElementById('btn-close-welcome');

// Contadores de Estatísticas
const statRooms = document.getElementById('stat-rooms');
// Você pode adicionar os próximos depois aqui:
// const statCharacters = document.getElementById('stat-characters');
// const statMessages = document.getElementById('stat-messages');

// Elementos dos Novos Modais
const loadingOverlay = document.getElementById('loading-overlay');
const loadingMessage = document.getElementById('loading-message');

const customAlertModal = document.getElementById('custom-alert-modal');
const customAlertIcon = document.getElementById('custom-alert-icon');
const customAlertTitle = document.getElementById('custom-alert-title');
const customAlertMessage = document.getElementById('custom-alert-message');
const btnCloseAlert = document.getElementById('btn-close-alert');

// Ícone padrão em base64 (SVG cinza genérico)
const DEFAULT_AVATAR = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='%23ccc'%3E%3Cpath d='M12 12c2.21 0 4-1.79 4-4s-1.79-4-4-4-4 1.79-4 4 1.79 4 4 4zm0 2c-2.67 0-8 1.34-8 4v2h16v-2c0-2.66-5.33-4-8-4z'/%3E%3C/svg%3E";

// ==========================================
// 2. FUNÇÕES AUXILIARES (MODAIS E IMAGEM)
// ==========================================
function showLoading(message) {
    loadingMessage.textContent = message;
    loadingOverlay.classList.remove('hidden');
}

function hideLoading() {
    loadingOverlay.classList.add('hidden');
}

function showAlert(title, message, type = 'success') {
    customAlertTitle.textContent = title;
    customAlertMessage.textContent = message;
    
    // Injeção de SVGs estilizados em vez de Emojis
    if (type === 'success') {
        customAlertIcon.innerHTML = `
            <svg viewBox="0 0 24 24" width="64" height="64" stroke="#4ade80" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round" style="filter: drop-shadow(0px 4px 8px rgba(74, 222, 128, 0.3));">
                <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"></path>
                <polyline points="22 4 12 14.01 9 11.01"></polyline>
            </svg>
        `;
    } else if (type === 'error') {
        customAlertIcon.innerHTML = `
            <svg viewBox="0 0 24 24" width="64" height="64" stroke="#f87171" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round" style="filter: drop-shadow(0px 4px 8px rgba(248, 113, 113, 0.3));">
                <circle cx="12" cy="12" r="10"></circle>
                <line x1="15" y1="9" x2="9" y2="15"></line>
                <line x1="9" y1="9" x2="15" y2="15"></line>
            </svg>
        `;
    }

    customAlertModal.classList.remove('hidden');
}

function compressProfileImageToWebP(file, size = 256, quality = 0.8) {
    return new Promise((resolve, reject) => {
        const objectUrl = URL.createObjectURL(file);
        const img = new Image();

        img.onload = () => {
            URL.revokeObjectURL(objectUrl);
            const minSide = Math.min(img.width, img.height);
            const sx = (img.width - minSide) / 2;
            const sy = (img.height - minSide) / 2;

            const canvas = document.createElement('canvas');
            canvas.width = size;
            canvas.height = size;
            const ctx = canvas.getContext('2d');
            ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, size, size);

            canvas.toBlob(blob => {
                if (!blob) {
                    reject(new Error('Falha ao converter a imagem para WebP.'));
                    return;
                }
                resolve(blob);
            }, 'image/webp', quality);
        };

        img.onerror = () => {
            URL.revokeObjectURL(objectUrl);
            reject(new Error('Falha ao carregar o arquivo de imagem.'));
        };

        img.src = objectUrl;
    });
}

// Fechar o alerta customizado
btnCloseAlert.addEventListener('click', () => {
    customAlertModal.classList.add('hidden');
});

// ==========================================
// 3. ESTATÍSTICAS DO USUÁRIO
// ==========================================
async function fetchUserStats(userId) {
    try {
        // head: true retorna apenas a contagem exata sem baixar registros
        const { count, error: roomsError } = await supabase
            .from('rooms')
            .select('id', { count: 'exact', head: true })
            .eq('created_by', userId);

        if (roomsError) throw roomsError;

        // Se o elemento statRooms existir no HTML, atualiza com o número do banco
        if (statRooms) {
            statRooms.textContent = count || 0;
        }

    } catch (error) {
        console.error("Erro ao buscar estatísticas:", error);
    }
}

// ==========================================
// 4. INICIALIZAÇÃO DA PÁGINA
// ==========================================
let profileRendered = false;

function safeOAuthErrorMessage(message) {
    const value = String(message || 'Erro desconhecido no login com Google.');
    if (/unable to exchange external code/i.test(value)) {
        return 'O Google autorizou a conta, mas o Supabase não conseguiu validar o código. Confira se o Client ID e o Client Secret do Google no Supabase pertencem ao mesmo cliente OAuth e se o callback do Supabase está autorizado no Google Cloud.';
    }
    return value.length > 240 ? `${value.slice(0, 237)}...` : value;
}

function renderProfile(session) {
    if (profileRendered || !session) return;
    profileRendered = true;
    sessionStorage.removeItem('googleAuthPending');
    sessionStorage.removeItem('googleAuthError');

    // Remove parâmetros OAuth (?code=... ou #access_token=...) da barra de endereço
    if (window.location.search.includes('code=') || window.location.hash.includes('access_token=')) {
        window.history.replaceState({}, document.title, window.location.pathname);
    }

    const user = session.user;
    const metadata = user.user_metadata;

    // Prioriza custom_name para não ser sobrescrito pelo login com Google
    const userName = metadata?.custom_name || metadata?.full_name || metadata?.name || 'Usuário theGlobe';
    const userEmail = user.email;

    sidebarName.textContent = userName;
    mainProfileName.textContent = userName;
    sidebarEmail.textContent = userEmail;
    mainProfileEmail.textContent = userEmail;

    // Prioriza custom_avatar_url para não ser sobrescrito pelo login com Google
    const userAvatar = metadata?.custom_avatar_url || metadata?.avatar_url || DEFAULT_AVATAR;
    sidebarAvatar.src = userAvatar;
    mainProfileAvatar.src = userAvatar;

    if (metadata?.banner_color) {
        profileBanner.style.background = metadata.banner_color;
        bannerColorPicker.value = metadata.banner_color;
    }

    if (!metadata?.profile_setup_completed) {
        welcomeModal.classList.remove('hidden');
    }

    // Chama a função que busca o número de salas
    if (statRooms) statRooms.textContent = '…';
    fetchUserStats(user.id);
}

async function initProfile() {
    const searchParams = new URLSearchParams(window.location.search);
    const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ''));
    const oauthError = searchParams.get('error_description') || hashParams.get('error_description') || searchParams.get('error') || hashParams.get('error');

    if (oauthError) {
        const safeMessage = safeOAuthErrorMessage(oauthError);
        console.error('Erro no retorno do login com Google:', safeMessage);
        sessionStorage.removeItem('googleAuthPending');
        sessionStorage.setItem('googleAuthError', safeMessage);
        window.location.replace('index.html');
        return;
    }

    const authCode = searchParams.get('code');
    if (authCode) {
        const { data, error } = await supabase.auth.exchangeCodeForSession(authCode);
        if (data?.session) {
            renderProfile(data.session);
            return;
        }

        const safeMessage = safeOAuthErrorMessage(error?.message || 'A resposta não trouxe uma sessão.');
        console.error('Falha ao concluir o login Google:', safeMessage);
        const { data: { session } } = await supabase.auth.getSession();
        if (session) {
            renderProfile(session);
            return;
        }
        sessionStorage.setItem('googleAuthError', safeMessage);
        window.location.replace('index.html');
        return;
    }

    if (hashParams.has('access_token') && hashParams.has('refresh_token')) {
        const { data, error } = await supabase.auth.setSession({
            access_token: hashParams.get('access_token'),
            refresh_token: hashParams.get('refresh_token')
        });
        if (data?.session) {
            renderProfile(data.session);
            return;
        }
        if (error) console.error('Falha ao concluir o login Google:', error.message);
    }

    const { data: { session }, error } = await supabase.auth.getSession();
    if (error) console.error('Erro ao recuperar a sessão:', error.message);
    if (session) renderProfile(session);
    else window.location.replace('index.html');
}

// ==========================================
// 5. INTERAÇÕES E SALVAMENTO DE FOTO
// ==========================================

btnCloseWelcome.addEventListener('click', async () => {
    welcomeModal.classList.add('hidden');
    await supabase.auth.updateUser({
        data: { profile_setup_completed: true }
    });
});

profileBanner.addEventListener('click', () => bannerColorPicker.click());
bannerColorPicker.addEventListener('input', (e) => {
    profileBanner.style.background = e.target.value;
});
bannerColorPicker.addEventListener('change', async (e) => {
    const { error } = await supabase.auth.updateUser({
        data: { banner_color: e.target.value }
    });
    if (error) console.error("Erro no banner:", error);
});

// Lógica de Upload da Foto com Loader e Modal Customizado
avatarFileInput.addEventListener('change', async (e) => {
    const file = e.target.files[0];
    avatarFileInput.value = '';
    if (!file) return;

    // Inicia a animação de carregamento
    showLoading("Salvando sua foto no theGlobe...");

    // Mostra a foto instantaneamente pro usuário ver como ficou
    const objectUrl = URL.createObjectURL(file);
    mainProfileAvatar.src = objectUrl;
    sidebarAvatar.src = objectUrl;

    try {
        const { data: { user } } = await supabase.auth.getUser();
        const optimizedBlob = await compressProfileImageToWebP(file, 256, 0.8);
        const fileName = `${user.id}/profile.webp`;

        // Upload pro Storage com cache longo e sobrescrita do arquivo anterior
        const { error: uploadError } = await supabase.storage
            .from('avatars')
            .upload(fileName, optimizedBlob, {
                contentType: 'image/webp',
                cacheControl: '31536000',
                upsert: true
            });

        if (uploadError) throw uploadError;

        // Pega URL pública com versão para invalidar cache apenas na troca
        const { data: { publicUrl } } = supabase.storage
            .from('avatars')
            .getPublicUrl(fileName);
        const versionedUrl = `${publicUrl}?v=${Date.now()}`;

        // Atualiza perfil salvando em custom_avatar_url para persistir após login com Google
        const { error: updateError } = await supabase.auth.updateUser({
            data: {
                custom_avatar_url: versionedUrl,
                avatar_url: versionedUrl
            }
        });

        if (updateError) throw updateError;

        mainProfileAvatar.src = versionedUrl;
        sidebarAvatar.src = versionedUrl;

        // Oculta loading e exibe modal de SUCESSO com Vetor
        hideLoading();
        showAlert("Foto Atualizada!", "Sua foto de perfil foi salva com sucesso e não sumirá mais.", "success");

    } catch (error) {
        console.error("Erro ao salvar a foto:", error);
        
        // Oculta loading e exibe modal de ERRO com Vetor
        hideLoading();
        showAlert("Falha no Upload", "Não foi possível salvar a foto. Verifique as permissões do seu banco de dados.", "error");
        
        // Reverte a imagem
        mainProfileAvatar.src = DEFAULT_AVATAR;
        sidebarAvatar.src = DEFAULT_AVATAR;
    } finally {
        URL.revokeObjectURL(objectUrl);
    }
});

// ==========================================
// 6. LOGOUT
// ==========================================
btnLogout.addEventListener('click', async () => {
    showLoading("Desconectando...");
    const { error } = await supabase.auth.signOut();
    hideLoading();
    
    if (error) {
        showAlert("Erro", "Ocorreu um erro ao tentar sair da conta.", "error");
    } else {
        window.location.replace('index.html');
    }
});

initProfile();

function openUsernameModal() {
    usernameInput.value = mainProfileName.textContent.trim();
    usernameModal.classList.remove('hidden');
    usernameInput.focus();
    usernameInput.select();
}

function closeUsernameModal() {
    usernameModal.classList.add('hidden');
}

btnChangeUsername.addEventListener('click', openUsernameModal);
btnCancelUsername.addEventListener('click', closeUsernameModal);
usernameModal.addEventListener('click', event => {
    if (event.target === usernameModal) closeUsernameModal();
});

usernameForm.addEventListener('submit', async event => {
    event.preventDefault();
    const name = usernameInput.value.trim();
    if (name.length < 2 || name.length > 40) {
        showAlert('Nome inválido', 'Use um nome entre 2 e 40 caracteres.', 'error');
        return;
    }

    showLoading('Salvando nome de usuário...');
    const { data, error } = await supabase.auth.updateUser({
        data: {
            custom_name: name,
            full_name: name,
            name
        }
    });
    hideLoading();

    if (error) {
        console.error('Erro ao alterar nome de usuário:', error);
        showAlert('Não foi possível salvar', 'Tente novamente em alguns instantes.', 'error');
        return;
    }

    const savedName = data.user?.user_metadata?.custom_name || data.user?.user_metadata?.full_name || name;
    sidebarName.textContent = savedName;
    mainProfileName.textContent = savedName;
    closeUsernameModal();
    showAlert('Nome atualizado', 'Seu novo nome já está salvo no perfil.');
});
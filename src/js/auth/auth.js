// =========================================
// IMPORTAÇÃO DO SUPABASE
// =========================================
import { supabase } from '../config/supabase.js';

// =========================================
// SELETORES DE INTERFACE
// =========================================
const registerContainer = document.getElementById('register-container');
const loginContainer = document.getElementById('login-container');
const linkToLogin = document.getElementById('link-to-login');
const linkToRegister = document.getElementById('link-to-register');
const brandSubtitle = document.getElementById('brand-subtitle');

// Seletores de Formulários e Botões
const registerForm = document.getElementById('register-form');
const loginForm = document.getElementById('login-form');
const btnRegister = document.getElementById('btn-register');
const btnLogin = document.getElementById('btn-login');
const btnGoogleRegister = document.getElementById('btn-google-register');
const btnGoogleLogin = document.getElementById('btn-google-login');

// =========================================
// TEXTOS DINÂMICOS
// =========================================
const textRegister = `Junte-se à comunidade. Crie personagens,<br>
                      entre em salas e co-escreva histórias<br>
                      inesquecíveis.`;

const textLogin = `O palco digital para histórias colaborativas.<br>
                   Roleplay, exibição e convivência — tudo em um<br>
                   só lugar.`;

// =========================================
// FUNÇÕES DE ALTERNNCIA DE TELA
// =========================================

function showLogin(e) {
    if (e) e.preventDefault();

    registerContainer.classList.add('hidden');
    loginContainer.classList.remove('hidden');

    brandSubtitle.innerHTML = textLogin;
}

function showRegister(e) {
    if (e) e.preventDefault();

    loginContainer.classList.add('hidden');
    registerContainer.classList.remove('hidden');

    brandSubtitle.innerHTML = textRegister;
}

// =========================================
// LÓGICA DO OLHO (REVELAR/OCULTAR SENHA)
// =========================================

function initPasswordToggle() {
    document.querySelectorAll('.toggle-password-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            const wrapper = btn.closest('.password-input-wrapper');
            const input = wrapper.querySelector('input');
            const isPassword = input.getAttribute('type') === 'password';

            input.setAttribute('type', isPassword ? 'text' : 'password');
            wrapper.classList.toggle('visible', isPassword);
        });
    });
}

// =========================================
// UTILITÁRIOS
// =========================================

function setLoading(button, isLoading) {
    if (!button) return;
    button.disabled = isLoading;
    button.style.opacity = isLoading ? '0.7' : '';
}

function safeGoogleErrorMessage(message) {
    const value = String(message || 'Erro desconhecido no login com Google.');
    if (/unable to exchange external code/i.test(value)) {
        return 'O Google autorizou a conta, mas o Supabase não conseguiu validar o código. Confira se o Client ID e o Client Secret do Google no Supabase pertencem ao mesmo cliente OAuth e se o callback do Supabase está autorizado no Google Cloud.';
    }
    return value.length > 240 ? `${value.slice(0, 237)}...` : value;
}

// Retorna sempre para index.html para concluir o OAuth antes de ir ao perfil
const AUTH_CALLBACK_URL = new URL('index.html', window.location.href).href;

let isRedirecting = false;
function goToProfile() {
    if (isRedirecting) return;
    isRedirecting = true;
    sessionStorage.removeItem('googleAuthPending');
    window.location.replace('profile.html');
}

// =========================================
// LÓGICA DE AUTENTICAÇÃO (SUPABASE)
// =========================================

// 1. Cadastro via E-mail e Senha
async function handleEmailRegister(e) {
    e.preventDefault();

    const name = document.getElementById('reg-name').value.trim();
    const email = document.getElementById('reg-email').value.trim();
    const password = document.getElementById('reg-password').value;
    const confirmPassword = document.getElementById('reg-confirm-password').value;

    if (password.length < 8) {
        alert("A senha precisa ter no mínimo 8 caracteres.");
        return;
    }

    if (password !== confirmPassword) {
        alert("As senhas não coincidem. Tente novamente.");
        return;
    }

    setLoading(btnRegister, true);

    try {
        const { data, error } = await supabase.auth.signUp({
            email,
            password,
            options: {
                data: {
                    full_name: name
                }
            }
        });

        if (error) throw error;

        if (!data.session) {
            alert("Conta criada! Confirme seu e-mail para entrar.");
            showLogin();
            return;
        }

        goToProfile();

    } catch (error) {
        console.error("Erro no cadastro:", error.message);
        alert("Erro ao criar conta: " + error.message);
    } finally {
        setLoading(btnRegister, false);
    }
}

// 2. Login via E-mail e Senha
async function handleEmailLogin(e) {
    e.preventDefault();

    const email = document.getElementById('login-email').value.trim();
    const password = document.getElementById('login-password').value;

    setLoading(btnLogin, true);

    try {
        const { error } = await supabase.auth.signInWithPassword({ email, password });

        if (error) throw error;

        goToProfile();

    } catch (error) {
        console.error("Erro no login:", error.message);
        alert("E-mail ou senha incorretos.");
    } finally {
        setLoading(btnLogin, false);
    }
}

// 3. Autenticação via Google (Serve tanto para Login quanto para Cadastro)
async function handleGoogleAuth() {
    sessionStorage.removeItem('googleAuthError');
    sessionStorage.setItem('googleAuthPending', 'true');
    setLoading(btnGoogleRegister, true);
    setLoading(btnGoogleLogin, true);

    try {
        const { error } = await supabase.auth.signInWithOAuth({
            provider: 'google',
            options: {
                redirectTo: AUTH_CALLBACK_URL,
                queryParams: {
                    access_type: 'offline',
                    prompt: 'consent',
                }
            }
        });

        if (error) throw error;

    } catch (error) {
        sessionStorage.removeItem('googleAuthPending');
        console.error("Erro na autenticação com Google:", error.message);
        alert("Não foi possível conectar com o Google.");
        setLoading(btnGoogleRegister, false);
        setLoading(btnGoogleLogin, false);
    }
}

// =========================================
// EVENT LISTENERS E INICIALIZAÇÃO
// =========================================

linkToLogin.addEventListener('click', showLogin);
linkToRegister.addEventListener('click', showRegister);

registerForm.addEventListener('submit', handleEmailRegister);
loginForm.addEventListener('submit', handleEmailLogin);

btnGoogleRegister.addEventListener('click', handleGoogleAuth);
btnGoogleLogin.addEventListener('click', handleGoogleAuth);

initPasswordToggle();

// Escuta a conclusão da sessão (tanto sessão já existente quanto retorno OAuth)
supabase.auth.onAuthStateChange((event, session) => {
    if (session && ['SIGNED_IN', 'INITIAL_SESSION', 'TOKEN_REFRESHED'].includes(event)) {
        goToProfile();
    }
});

async function initAuthPage() {
    const savedGoogleAuthError = sessionStorage.getItem('googleAuthError');
    if (savedGoogleAuthError) {
        sessionStorage.removeItem('googleAuthError');
        showLogin();
        alert(`Não foi possível concluir o login com Google: ${savedGoogleAuthError}`);
        return;
    }

    const params = new URLSearchParams(window.location.search);
    const oauthError = params.get('error_description') || params.get('error');
    if (oauthError) {
        sessionStorage.removeItem('googleAuthPending');
        const safeMessage = safeGoogleErrorMessage(oauthError);
        window.history.replaceState({}, document.title, window.location.pathname);
        showLogin();
        alert(`Não foi possível concluir o login com Google: ${safeMessage}`);
        return;
    }

    const code = params.get('code');
    if (code) {
        setLoading(btnGoogleRegister, true);
        setLoading(btnGoogleLogin, true);

        // Aguarda primeiro o SDK concluir o PKCE automaticamente; só troca manualmente se ainda não houver sessão
        const { data: existing } = await supabase.auth.getSession();
        if (existing?.session) {
            goToProfile();
            return;
        }

        const { data, error } = await supabase.auth.exchangeCodeForSession(code);
        if (data?.session) {
            goToProfile();
            return;
        }

        const message = safeGoogleErrorMessage(error?.message || 'O Google não retornou uma sessão válida.');
        sessionStorage.removeItem('googleAuthPending');
        window.history.replaceState({}, document.title, window.location.pathname);
        setLoading(btnGoogleRegister, false);
        setLoading(btnGoogleLogin, false);
        showLogin();
        alert(`Não foi possível concluir o login com Google: ${message}`);
        return;
    }

    // Sem ?code= na URL: verifica se já existe sessão ativa
    const { data } = await supabase.auth.getSession();
    if (data?.session) {
        goToProfile();
        return;
    }

    if (sessionStorage.getItem('googleAuthPending') === 'true') {
        sessionStorage.removeItem('googleAuthPending');
        showLogin();
        alert('O Google retornou sem o código de autenticação. Confira a URL de redirecionamento configurada no Supabase e tente novamente.');
    }
}

initAuthPage();
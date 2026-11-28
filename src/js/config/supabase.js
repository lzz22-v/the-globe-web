import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm';

// URL base do projeto (sem o /rest/v1/)
const supabaseUrl = 'https://ckshsdypyeyppppyjews.supabase.co';

// Chave pública (Publishable Key)
const supabaseKey = 'sb_publishable_MQjyhJJz8nw6ktSKDkFYnw_O-OI4eQh';

// Cria e exporta o cliente do Supabase com persistência e detecção de sessão OAuth garantidas
export const supabase = createClient(supabaseUrl, supabaseKey, {
    auth: {
        persistSession: true,
        autoRefreshToken: true,
        // OAuth code exchange is handled explicitly by auth.js/profile.js so
        // the SDK and the page never race to consume the one-time PKCE code.
        detectSessionInUrl: false,
        flowType: 'pkce',
        storage: window.localStorage
    }
});

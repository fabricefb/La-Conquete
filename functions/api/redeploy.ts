interface Env {
  SUPABASE_URL?: string;
  SUPABASE_ANON_KEY?: string;
  VITE_SUPABASE_URL?: string;
  VITE_SUPABASE_ANON_KEY?: string;
  DEPLOY_HOOK_URL?: string;
}

const UPSTREAM_TIMEOUT_MS = 8000;

function json(body: unknown, status: number) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

function readToken(request: Request): string {
  const header = request.headers.get('authorization') ?? '';
  return header.startsWith('Bearer ') ? header.slice(7).trim() : '';
}

async function fetchWithTimeout(url: string, init: RequestInit = {}): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

function isValidHookUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return (
      url.protocol === 'https:' &&
      !url.username &&
      !url.password &&
      (url.hostname === 'api.cloudflare.com' || url.hostname.endsWith('.cloudflare.com'))
    );
  } catch {
    return false;
  }
}

export async function onRequestPost(context: { request: Request; env: Env }) {
  const { request, env } = context;
  const supabaseUrl = (env.SUPABASE_URL || env.VITE_SUPABASE_URL || '').replace(/\/+$/, '');
  const supabaseAnonKey = env.SUPABASE_ANON_KEY || env.VITE_SUPABASE_ANON_KEY || '';
  const deployHookUrl = (env.DEPLOY_HOOK_URL || '').trim();

  if (!deployHookUrl || !isValidHookUrl(deployHookUrl)) {
    return json(
      {
        error:
          "Le redéploiement automatique n'est pas configuré. Ajoutez la variable serveur DEPLOY_HOOK_URL dans Cloudflare Pages (Deploy hook du projet).",
      },
      503,
    );
  }
  if (!supabaseUrl || !supabaseAnonKey) {
    return json({ error: 'Variables Supabase serveur manquantes sur Cloudflare Pages.' }, 503);
  }

  const token = readToken(request);
  if (!token) return json({ error: 'Authentification requise.' }, 401);

  const authHeaders = {
    apikey: supabaseAnonKey,
    Authorization: `Bearer ${token}`,
  };

  let userId = '';
  try {
    const userResponse = await fetchWithTimeout(`${supabaseUrl}/auth/v1/user`, {
      headers: authHeaders,
    });
    if (!userResponse.ok) return json({ error: 'Session expirée. Reconnectez-vous.' }, 401);
    const user = (await userResponse.json()) as { id?: string };
    if (!user.id) return json({ error: 'Session invalide.' }, 401);
    userId = user.id;
  } catch {
    return json({ error: 'Service d\'authentification indisponible. Réessayez.' }, 502);
  }

  try {
    const profileResponse = await fetchWithTimeout(
      `${supabaseUrl}/rest/v1/user_profiles?select=is_admin&id=eq.${encodeURIComponent(userId)}`,
      { headers: authHeaders },
    );
    if (!profileResponse.ok) {
      return json({ error: 'Profil administrateur illisible.' }, 403);
    }
    const rows = (await profileResponse.json()) as Array<{ is_admin?: boolean }>;
    const profile = Array.isArray(rows) ? rows[0] : undefined;
    if (profile?.is_admin !== true) {
      return json({ error: 'Seul un administrateur peut lancer un redéploiement.' }, 403);
    }
  } catch {
    return json({ error: 'Vérification du profil impossible. Réessayez.' }, 502);
  }

  try {
    const hookResponse = await fetchWithTimeout(deployHookUrl, { method: 'POST' });
    if (!hookResponse.ok) {
      return json({ error: 'Le redéploiement a échoué. Réessayez plus tard.' }, 502);
    }
  } catch {
    return json({ error: 'Le redéploiement a échoué. Réessayez plus tard.' }, 502);
  }

  return json(
    {
      ok: true,
      message: 'Redéploiement lancé. Le site sera à jour dans quelques minutes.',
      requestedAt: new Date().toISOString(),
    },
    200,
  );
}

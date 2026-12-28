// Fonction Supabase « lancer-veille »
// Relais sécurisé entre le bouton « Lancer la veille » de la page et la tâche programmée Claude.
// Le jeton de la tâche reste ici, côté serveur : il n'apparaît jamais dans le code public de la page.
//
// Secrets à définir dans Supabase (Edge Functions > lancer-veille > Secrets) :
//   ROUTINE_ID     identifiant de la tâche (commence par trig_)
//   ROUTINE_TOKEN  jeton de l'accès API de la tâche (commence par sk-ant-oat01-)
//   ALLOWED_EMAIL  ton adresse de connexion à la page (seule autorisée à lancer la veille)
// SUPABASE_URL et SUPABASE_ANON_KEY sont fournis automatiquement par Supabase.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const CORS = {
  'Access-Control-Allow-Origin': 'https://opportunites.expert-geomatique.fr',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS'
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'Méthode non autorisée' }, 405);

  // 1. Vérifier que l'appel vient bien de toi, connecté à la page
  const auth = req.headers.get('Authorization') ?? '';
  const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: auth } }
  });
  const { data: { user }, error } = await sb.auth.getUser();
  if (error || !user) return json({ error: 'Connexion requise' }, 401);
  const allowed = (Deno.env.get('ALLOWED_EMAIL') ?? '').toLowerCase().trim();
  if (allowed && (user.email ?? '').toLowerCase() !== allowed) return json({ error: 'Accès refusé' }, 403);

  // 2. Lancer la tâche programmée Claude
  const id = Deno.env.get('ROUTINE_ID'), token = Deno.env.get('ROUTINE_TOKEN');
  if (!id || !token) return json({ error: 'Fonction non configurée (ROUTINE_ID / ROUTINE_TOKEN manquants)' }, 500);
  let note = '';
  try { note = (await req.json())?.note ?? ''; } catch { /* corps vide */ }

  const r = await fetch(`https://api.anthropic.com/v1/claude_code/routines/${id}/fire`, {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${token}`,
      'anthropic-version': '2023-06-01',
      'anthropic-beta': 'experimental-cc-routine-2026-04-01',
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      text: `Passage lancé à la main par Bathie depuis la page Opportunités, le ${new Date().toLocaleString('fr-FR', { timeZone: 'Europe/Paris' })}.` +
        (note ? ` Précision : ${String(note).slice(0, 2000)}` : '')
    })
  });
  const body = await r.json().catch(() => ({}));
  if (!r.ok) {
    const msg = r.status === 429 ? 'Limite atteinte : réessaie un peu plus tard.' : (body?.error?.message ?? `Erreur ${r.status}`);
    return json({ error: msg }, r.status);
  }
  return json({ ok: true, session_url: body.claude_code_session_url ?? null });
});

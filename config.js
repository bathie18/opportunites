// Configuration de la page Opportunités.
// Les offres sont toujours chiffrées (voir README). Sans Supabase, ton suivi reste dans le navigateur.
// Pour le mode sécurisé, colle ici l'URL et la clé « anon / publishable » de ton projet Supabase
// (Supabase > Project Settings > API). Cette clé peut être publique : la sécurité est assurée
// par la connexion et les règles RLS du fichier supabase/schema.sql.
window.OPP_CONFIG = {
  supabaseUrl: '',
  supabaseAnonKey: '',
  // Bouton « Lancer la veille » : nom de la fonction Supabase qui relaie l'appel (voir supabase/functions/lancer-veille)
  veilleFunction: 'lancer-veille',
  // Sans Supabase, le bouton ouvre la liste de tes tâches dans Claude (bouton « Run now »)
  tacheUrl: 'https://claude.ai/code/routines'
};

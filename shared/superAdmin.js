// Whitelisted Super Admin emails (always permitted)
const KNOWN_ADMIN_EMAILS = [
  'solvers.real@gmail.com',
];

export async function isSuperAdmin(supabase, user) {
  if (!user || !user.email) return false;
  const userEmail = user.email.trim().toLowerCase();

  // 1. Check hardcoded primary admin list
  if (KNOWN_ADMIN_EMAILS.includes(userEmail)) {
    return true;
  }

  // 2. Check app_metadata role (can only be set by the server, never by the user)
  if (user.app_metadata?.role === 'super_admin') {
    return true;
  }

  // 3. Check admin_users table in Supabase
  try {
    const { data, error } = await supabase
      .from('admin_users')
      .select('id, email, is_active')
      .eq('email', userEmail)
      .maybeSingle();

    if (!error && data && data.is_active !== false) {
      return true;
    }
  } catch {
    // Table check fallback
  }

  // 4. Check if email matches super_admin_email in admin_config
  try {
    const { data, error } = await supabase
      .from('admin_config')
      .select('value')
      .eq('key', 'super_admin_email')
      .maybeSingle();

    if (!error && data?.value && data.value.toLowerCase() === userEmail) {
      return true;
    }
  } catch {
    // Ignore
  }

  return false;
}

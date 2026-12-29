import { supabase } from "../supabaseClient";

// Which place to read a profile from:
//   your own row     readMyProfile()        plan, role and account fields included
//   other people     PUBLIC_PROFILES view   public fields only
//   admin tools      readAdminProfiles()    refused by the database for non-admins
// Don't select from "profiles" directly in the app: other people's private
// fields are being closed off there. Updates to your own row still go to it.
export const PUBLIC_PROFILES = "wavo_public_profiles_v1";

// The app keeps profiles in local storage for offline use and never shows these,
// so they are dropped before anything can store them.
const NOT_NEEDED_IN_APP = ["first_name", "last_name", "email", "birthday", "age"];

export async function readMyProfile(client = supabase) {
  const { data, error } = await client.rpc("wavo_get_my_profile_v1");
  if (error || !data) return { data: null, error };
  const profile = { ...data };
  for (const field of NOT_NEEDED_IN_APP) delete profile[field];
  return { data: profile, error: null };
}

export async function readAdminProfiles(client = supabase) {
  return client.rpc("wavo_get_admin_profiles_v1");
}

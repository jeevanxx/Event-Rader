// Event Radar account and sync (Supabase). Leave both empty to keep everything on this device only.
// Fill them in from your Supabase project: Project Settings -> API Keys (or Data API).
// Both values are public by design (the browser needs them), so it's fine that they're in this file.
// Never put the secret / service_role key here: that one goes only in GitHub's repository secrets.
self.RADAR_CLOUD = {
  url: "",            // e.g. "https://abcdefghijklmnop.supabase.co"
  publishableKey: ""  // starts with "sb_publishable_" (or the older "anon" public key, which starts with "eyJ")
};

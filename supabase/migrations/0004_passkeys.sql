-- ============================================================================
-- NotePulse — WebAuthn Passkeys & Biometrics (Face ID, Fingerprint, Cross-Device)
-- Run in Supabase SQL Editor after 0001_initial_schema.sql
-- ============================================================================

create table if not exists public.user_passkeys (
  id text primary key, -- Unpadded Base64URL credential ID
  user_id uuid not null references auth.users(id) on delete cascade,
  passkey_user_id text not null, -- Unpadded Base64URL WebAuthn user handle
  credential_public_key text not null, -- Base64URL COSE public key
  credential_type text not null default 'public-key',
  credential_device_type text not null check (credential_device_type in ('singleDevice', 'multiDevice')),
  credential_backed_up boolean not null default false,
  aaguid text not null default '00000000-0000-0000-0000-000000000000',
  name text not null,
  transports text[] not null default '{}',
  counter bigint not null default 0,
  registered_at timestamptz not null default now(),
  last_used_at timestamptz
);

create index if not exists idx_user_passkeys_user_id
  on public.user_passkeys(user_id, registered_at desc);

alter table public.user_passkeys enable row level security;

create policy "user_passkeys_select_own" on public.user_passkeys
  for select using (auth.uid() = user_id);

create policy "user_passkeys_update_own" on public.user_passkeys
  for update using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create policy "user_passkeys_delete_own" on public.user_passkeys
  for delete using (auth.uid() = user_id);

grant select, update, delete on table public.user_passkeys to authenticated;
grant all on table public.user_passkeys to service_role;

-- Ephemeral single-use cryptographic WebAuthn challenges (server-only via service_role)
create table if not exists public.webauthn_challenges (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete cascade,
  challenge text not null,
  challenge_type text not null check (challenge_type in ('registration', 'authentication')),
  expected_user_verification text not null default 'preferred' check (expected_user_verification in ('required', 'preferred', 'discouraged')),
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

create index if not exists idx_webauthn_challenges_expires
  on public.webauthn_challenges(expires_at);

alter table public.webauthn_challenges enable row level security;
-- No authenticated/anon policies: challenges are strictly managed server-side by service_role
grant all on table public.webauthn_challenges to service_role;

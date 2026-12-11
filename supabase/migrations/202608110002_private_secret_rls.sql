-- Defense in depth: the private schema is not exposed and grants are revoked,
-- while RLS without policies also denies all non-owner row access.
alter table private.app_secrets enable row level security;

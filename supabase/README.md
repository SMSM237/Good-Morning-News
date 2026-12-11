# Supabase setup

The production project is `naver-news-digest` in the Seoul region. Apply migrations in lexical order, then store the SHA-256 hash of `INGEST_TOKEN` in `private.app_secrets` under the name `ingest_token`. The plain token must remain only in the PC runner and Vercel server environment.

Anonymous clients receive `SELECT` only on published digest and article rows through RLS. They cannot insert, update, or delete table rows. The `ingest_digest` RPC is the sole anonymous write entry point and rejects requests whose server token hash does not match.

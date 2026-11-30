import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { isAbsolute, join } from 'node:path';
const modulesDirectory = process.env.CARE_SMOKE_NPM_PREFIX;
if (!modulesDirectory || !isAbsolute(modulesDirectory)) {
  throw Error('Set CARE_SMOKE_NPM_PREFIX to the absolute disposable npm install directory.');
}
const require = createRequire(join(modulesDirectory,'care-db-smoke.cjs'));
const { PGlite } = require('@electric-sql/pglite');
const { btree_gist } = require('@electric-sql/pglite/contrib/btree_gist');
const repo = new URL('../', import.meta.url);
const db = new PGlite({extensions:{btree_gist}});
try {
  const who = await db.query('select current_user as name, version() as version');
  assert.equal(who.rows[0].name, 'postgres');
  console.log(who.rows[0].version);
  await db.exec(`
    create role anon nologin; create role service_role nologin bypassrls;
    create role authenticated nologin;
    create schema auth;
    create table auth.users(id uuid primary key, aud text, role text, email text, raw_app_meta_data jsonb);
    create table auth.sessions(id uuid primary key, user_id uuid references auth.users(id));
    create function auth.uid() returns uuid language sql stable as $$
      select coalesce(nullif(current_setting('request.jwt.claim.sub', true), ''),
       nullif(current_setting('request.jwt.claims', true), '')::jsonb->>'sub')::uuid
    $$;
    create function auth.jwt() returns jsonb language sql stable as $$
      select coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb,'{}'::jsonb)
    $$;
    grant usage on schema auth to anon, authenticated;
  `);
  await db.exec(await readFile(new URL('schema.sql',repo),'utf8'));
  await db.exec(await readFile(new URL('care-directory.sql',repo),'utf8'));
  await db.exec(await readFile(new URL("care-staff-pin.sql",repo),"utf8"));
  await db.exec(await readFile(new URL("care-messages.sql",repo),"utf8"));
  await db.exec(await readFile(new URL("care-video-pilot.sql",repo),"utf8"));
  await db.exec(await readFile(new URL("test/video-smoke.sql",repo),"utf8"));
  console.log("PASS: caller/callee session binding, state, SDP privacy, declinations, and expiry");
} finally { await db.close(); }

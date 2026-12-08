-- Durable rate limit on student sign-in.
--
-- A student signs in with the class code + a personal code (word + 2 digits,
-- about 6,400 combinations). Without a limit, anyone who knows the class code
-- can try them all in minutes. Failed attempts are counted here, per class
-- code and per (HMAC-hashed) client IP, across serverless instances.
--
-- Limits (failed attempts; a successful sign-in is never counted):
--   per class code: 15 in 15 minutes, 60 in 24 hours
--   per client IP : 60 in 15 minutes (a school shares one IP, so it is generous)
-- The teacher can lift a class's block from the class page.
-- Rows older than 24 hours are deleted as new attempts come in.

create table private.student_login_failures (
  id bigint generated always as identity primary key,
  class_code text not null,
  ip_hash text,
  created_at timestamptz not null default now()
);
create index student_login_failures_class_idx on private.student_login_failures (class_code, created_at);
create index student_login_failures_ip_idx on private.student_login_failures (ip_hash, created_at);
create index student_login_failures_created_idx on private.student_login_failures (created_at);
alter table private.student_login_failures enable row level security;
-- No policy: only the functions below (service role) touch it.

-- Called before the codes are checked. Returns the attempt id (counted as a
-- failure until student_login_succeeded removes it), or null when blocked.
-- The advisory lock serialises attempts on one class code, so parallel
-- requests cannot all slip under the limit.
create or replace function public.student_login_attempt(p_class_code text, p_ip_hash text)
returns bigint language plpgsql security definer set search_path = '' as $$
declare
  attempt bigint;
begin
  perform pg_advisory_xact_lock(hashtext('student_login:' || p_class_code));
  delete from private.student_login_failures where created_at < now() - interval '24 hours';

  if (select count(*) from private.student_login_failures
       where class_code = p_class_code and created_at > now() - interval '15 minutes') >= 15
     or (select count(*) from private.student_login_failures
          where class_code = p_class_code and created_at > now() - interval '24 hours') >= 60
     or (p_ip_hash is not null and (select count(*) from private.student_login_failures
          where ip_hash = p_ip_hash and created_at > now() - interval '15 minutes') >= 60) then
    return null;
  end if;

  insert into private.student_login_failures (class_code, ip_hash)
  values (p_class_code, p_ip_hash)
  returning id into attempt;
  return attempt;
end;
$$;

create or replace function public.student_login_succeeded(p_attempt bigint)
returns void language sql security definer set search_path = '' as $$
  delete from private.student_login_failures where id = p_attempt;
$$;

-- Whether a class code is blocked now (class page notice). Same class limits as above.
create or replace function public.student_login_blocked(p_class_code text)
returns boolean language sql stable security definer set search_path = '' as $$
  select (select count(*) from private.student_login_failures
           where class_code = p_class_code and created_at > now() - interval '15 minutes') >= 15
      or (select count(*) from private.student_login_failures
           where class_code = p_class_code and created_at > now() - interval '24 hours') >= 60;
$$;

-- Teacher's « Débloquer »: the server checks ownership through RLS first.
create or replace function public.student_login_unblock(p_class_code text)
returns void language sql security definer set search_path = '' as $$
  delete from private.student_login_failures where class_code = p_class_code;
$$;

revoke execute on function public.student_login_attempt(text, text) from public, anon, authenticated;
revoke execute on function public.student_login_succeeded(bigint) from public, anon, authenticated;
revoke execute on function public.student_login_blocked(text) from public, anon, authenticated;
revoke execute on function public.student_login_unblock(text) from public, anon, authenticated;
grant execute on function public.student_login_attempt(text, text) to service_role;
grant execute on function public.student_login_succeeded(bigint) to service_role;
grant execute on function public.student_login_blocked(text) to service_role;
grant execute on function public.student_login_unblock(text) to service_role;

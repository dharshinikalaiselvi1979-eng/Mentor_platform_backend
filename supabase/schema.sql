create table profiles (
  id uuid primary key references auth.users on delete cascade,
  name text not null,
  role text not null check (role in ('mentor','student'))
);
create table sessions (
  id uuid primary key default gen_random_uuid(),
  mentor_id uuid not null references profiles on delete cascade,
  student_id uuid references profiles on delete set null,
  status text not null default 'waiting' check (status in ('waiting','active','ended')),
  code text not null default '',
  language text not null default 'javascript',
  created_at timestamptz not null default now(),
  ended_at timestamptz
);
create table messages (
  id bigint generated always as identity primary key,
  session_id uuid not null references sessions on delete cascade,
  sender_id uuid not null references profiles on delete cascade,
  body text not null,
  created_at timestamptz not null default now()
);
-- No policies: only the server (service role) can read or write.
alter table profiles enable row level security;
alter table sessions enable row level security;
alter table messages enable row level security;

create function public.new_user() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles values (new.id,
    coalesce(new.raw_user_meta_data->>'name', new.email),
    coalesce(new.raw_user_meta_data->>'role', 'student'));
  return new;
end $$;
create trigger on_signup after insert on auth.users for each row execute function public.new_user();
grant select, insert, update on public.profiles, public.sessions, public.messages to service_role;

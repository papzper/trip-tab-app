-- ============================================================================
--  TRIP TAB  ·  database schema + access rules
--  Run this once in Supabase -> SQL Editor (paste the whole file, click Run).
--  Safe to re-run: it uses "if not exists" / "or replace" / drops policies first.
-- ============================================================================

create extension if not exists pgcrypto;

-- ----------------------------------------------------------------------------
--  profiles  (one row per signed-in account)
-- ----------------------------------------------------------------------------
create table if not exists public.profiles (
  id           uuid primary key references auth.users(id) on delete cascade,
  email        text,
  display_name text,
  created_at   timestamptz not null default now()
);

alter table public.profiles enable row level security;

drop policy if exists "profiles_self_read"   on public.profiles;
drop policy if exists "profiles_self_insert" on public.profiles;
drop policy if exists "profiles_self_update" on public.profiles;
create policy "profiles_self_read"   on public.profiles for select using (id = auth.uid());
create policy "profiles_self_insert" on public.profiles for insert with check (id = auth.uid());
create policy "profiles_self_update" on public.profiles for update using (id = auth.uid());

-- auto-create a profile row when someone signs up
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, email, display_name)
  values (
    new.id,
    new.email,
    coalesce(
      new.raw_user_meta_data->>'full_name',
      new.raw_user_meta_data->>'name',
      split_part(coalesce(new.email, 'guest@'), '@', 1)
    )
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ----------------------------------------------------------------------------
--  trips
-- ----------------------------------------------------------------------------
create table if not exists public.trips (
  id         uuid primary key default gen_random_uuid(),
  owner_id   uuid not null references auth.users(id) on delete cascade,
  name       text not null,
  currency   text not null default 'THB',
  created_at timestamptz not null default now()
);
alter table public.trips enable row level security;
create index if not exists trips_owner_idx on public.trips(owner_id);
-- set when the owner ends the trip: everyone sees the trip report instead
alter table public.trips add column if not exists ended_at timestamptz;

-- ----------------------------------------------------------------------------
--  trip_members  (a person in a trip; user_id is set once an account links in)
-- ----------------------------------------------------------------------------
create table if not exists public.trip_members (
  id           uuid primary key default gen_random_uuid(),
  trip_id      uuid not null references public.trips(id) on delete cascade,
  user_id      uuid references auth.users(id) on delete set null,
  display_name text not null,
  is_owner     boolean not null default false,
  created_at   timestamptz not null default now(),
  unique (trip_id, user_id)
);
alter table public.trip_members enable row level security;
create index if not exists trip_members_trip_idx on public.trip_members(trip_id);
create index if not exists trip_members_user_idx on public.trip_members(user_id);

-- ----------------------------------------------------------------------------
--  expenses  +  expense_shares
-- ----------------------------------------------------------------------------
create table if not exists public.expenses (
  id                 uuid primary key default gen_random_uuid(),
  trip_id            uuid not null references public.trips(id) on delete cascade,
  description        text not null,
  amount_cents       integer not null check (amount_cents >= 0),
  spent_on           date not null default current_date,
  paid_by_member_id  uuid references public.trip_members(id) on delete set null,
  created_at         timestamptz not null default now()
);
alter table public.expenses enable row level security;
create index if not exists expenses_trip_idx on public.expenses(trip_id);

-- display-only columns (added later; safe to run on an existing database)
alter table public.expenses     add column if not exists icon  text;
alter table public.expenses     add column if not exists pay_method text;   -- 'cash' | 'card'
alter table public.expenses     add column if not exists card_name  text;   -- which credit card (free text)
alter table public.expenses     add column if not exists note       text;
-- how much of a card expense the payer has already settled with the card company
alter table public.expenses     add column if not exists card_paid_cents integer not null default 0;
alter table public.expenses     add column if not exists card_paid_at    timestamptz;
-- photo of a scanned bill: object path in the private 'slips' bucket, <trip id>/receipts/<expense id>.jpg
alter table public.expenses     add column if not exists receipt_path    text;
do $$ begin
  alter table public.expenses add constraint expenses_receipt_in_trip
    check (receipt_path is null or split_part(receipt_path, '/', 1) = trip_id::text);
exception when duplicate_object then null;
end $$;
do $$ begin
  alter table public.expenses add constraint expenses_pay_method_check
    check (pay_method is null or pay_method in ('cash','card'));
exception when duplicate_object then null; end $$;
alter table public.trip_members add column if not exists color text;

create table if not exists public.expense_shares (
  id           uuid primary key default gen_random_uuid(),
  expense_id   uuid not null references public.expenses(id) on delete cascade,
  member_id    uuid not null references public.trip_members(id) on delete cascade,
  amount_cents integer not null check (amount_cents >= 0),
  paid_at      timestamptz,
  marked_by    uuid references auth.users(id) on delete set null,
  unique (expense_id, member_id)
);
alter table public.expense_shares enable row level security;
create index if not exists expense_shares_expense_idx on public.expense_shares(expense_id);
create index if not exists expense_shares_member_idx  on public.expense_shares(member_id);

-- ----------------------------------------------------------------------------
--  trip_invites  (one shareable link, optionally aimed at a specific member row)
-- ----------------------------------------------------------------------------
create table if not exists public.trip_invites (
  token      uuid primary key default gen_random_uuid(),
  trip_id    uuid not null references public.trips(id) on delete cascade,
  member_id  uuid references public.trip_members(id) on delete cascade,
  created_by uuid not null default auth.uid() references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '30 days')
);
alter table public.trip_invites enable row level security;
create index if not exists trip_invites_trip_idx on public.trip_invites(trip_id);

-- ----------------------------------------------------------------------------
--  trip_join_requests  (someone opened the trip-wide invite link)
--  They wait here, seeing nothing of the trip, until the owner links them to a
--  name on the trip or adds them as a new person (approve_join_request), or
--  turns them away (delete). Only redeem_invite() creates rows.
-- ----------------------------------------------------------------------------
create table if not exists public.trip_join_requests (
  id           uuid primary key default gen_random_uuid(),
  trip_id      uuid not null references public.trips(id) on delete cascade,
  user_id      uuid not null references auth.users(id) on delete cascade,
  display_name text,
  email        text,
  trip_name    text,                      -- so the person waiting can see which trip
  created_at   timestamptz not null default now(),
  unique (trip_id, user_id)
);
alter table public.trip_join_requests enable row level security;
alter table public.trip_join_requests replica identity full;

-- ============================================================================
--  helper predicates  (security definer -> they bypass RLS, so no recursion)
-- ============================================================================
create or replace function public.is_trip_owner(t uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.trips where id = t and owner_id = auth.uid());
$$;

create or replace function public.is_trip_member(t uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.trips where id = t and owner_id = auth.uid())
      or exists (select 1 from public.trip_members where trip_id = t and user_id = auth.uid());
$$;

create or replace function public.trip_of_expense(e uuid)
returns uuid language sql stable security definer set search_path = public as $$
  select trip_id from public.expenses where id = e;
$$;

-- ============================================================================
--  row level security policies
-- ============================================================================

-- trips ----------------------------------------------------------------------
drop policy if exists "trips_read"   on public.trips;
drop policy if exists "trips_insert" on public.trips;
drop policy if exists "trips_update" on public.trips;
drop policy if exists "trips_delete" on public.trips;
create policy "trips_read"   on public.trips for select using (owner_id = auth.uid() or public.is_trip_member(id));
create policy "trips_insert" on public.trips for insert with check (owner_id = auth.uid());
create policy "trips_update" on public.trips for update using (owner_id = auth.uid()) with check (owner_id = auth.uid());
create policy "trips_delete" on public.trips for delete using (owner_id = auth.uid());

-- trip_members -------------------------------------------------------------
drop policy if exists "members_read"  on public.trip_members;
drop policy if exists "members_write" on public.trip_members;
create policy "members_read"  on public.trip_members for select using (public.is_trip_member(trip_id));
create policy "members_write" on public.trip_members for all
  using (public.is_trip_owner(trip_id)) with check (public.is_trip_owner(trip_id));

-- expenses ---------------------------------------------------------------
-- who may change an expense: the member who paid it, or the trip owner
create or replace function public.can_edit_expense(e uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1
    from public.expenses ex
    left join public.trip_members pm on pm.id = ex.paid_by_member_id
    where ex.id = e
      and (pm.user_id = auth.uid() or public.is_trip_owner(ex.trip_id))
  );
$$;

drop policy if exists "expenses_read"   on public.expenses;
drop policy if exists "expenses_write"  on public.expenses;
drop policy if exists "expenses_insert" on public.expenses;
drop policy if exists "expenses_update" on public.expenses;
drop policy if exists "expenses_delete" on public.expenses;
create policy "expenses_read"   on public.expenses for select using (public.is_trip_member(trip_id));
-- no direct INSERT policy on purpose: expenses are created through add_expense(),
-- which checks that a member can only record an expense they paid themselves
-- (the trip owner may record on anyone's behalf). A raw insert would let any
-- member file an expense under someone else's name.
create policy "expenses_update" on public.expenses for update
  using (public.can_edit_expense(id)) with check (public.can_edit_expense(id));
create policy "expenses_delete" on public.expenses for delete using (public.can_edit_expense(id));

-- Even people allowed to edit an expense can't re-home it or re-assign who paid
-- (only the trip owner can change the payer; nobody can move it to another trip).
create or replace function public.expenses_guard()
returns trigger language plpgsql as $$
begin
  if new.trip_id is distinct from old.trip_id then
    raise exception 'an expense cannot be moved to another trip';
  end if;
  if new.paid_by_member_id is distinct from old.paid_by_member_id
     and not public.is_trip_owner(old.trip_id) then
    raise exception 'only the trip owner can change who paid';
  end if;
  -- the total may only change together with its shares, i.e. through update_expense()
  if new.amount_cents is distinct from old.amount_cents
     and coalesce(current_setting('trip_tab.amount_via_rpc', true), '') <> 'on' then
    raise exception 'change the amount with update_expense so the shares still add up';
  end if;
  return new;
end;
$$;
drop trigger if exists expenses_guard on public.expenses;
create trigger expenses_guard before update on public.expenses
  for each row execute function public.expenses_guard();

-- expense_shares -------------------------------------------------------
drop policy if exists "shares_read"        on public.expense_shares;
drop policy if exists "shares_write_owner" on public.expense_shares;
create policy "shares_read" on public.expense_shares for select
  using (public.is_trip_member(public.trip_of_expense(expense_id)));
create policy "shares_write_owner" on public.expense_shares for all
  using (public.is_trip_owner(public.trip_of_expense(expense_id)))
  with check (public.is_trip_owner(public.trip_of_expense(expense_id)));
-- friends never write expense_shares directly; they call set_share_paid() below.

-- trip_join_requests ---------------------------------------------------
-- the owner sees and turns away requests for their trip; the person sees / cancels their own
drop policy if exists "join_requests_read"   on public.trip_join_requests;
drop policy if exists "join_requests_delete" on public.trip_join_requests;
create policy "join_requests_read" on public.trip_join_requests for select
  using (user_id = auth.uid() or public.is_trip_owner(trip_id));
create policy "join_requests_delete" on public.trip_join_requests for delete
  using (user_id = auth.uid() or public.is_trip_owner(trip_id));

-- trip_invites --------------------------------------------------------
drop policy if exists "invites_owner" on public.trip_invites;
create policy "invites_owner" on public.trip_invites for all
  using (public.is_trip_owner(trip_id)) with check (public.is_trip_owner(trip_id));

-- ============================================================================
--  RPCs
-- ============================================================================

-- create a trip and seat the owner as its first member (atomic)
create or replace function public.create_trip(p_name text, p_currency text)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_trip uuid;
  v_name text;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  insert into public.trips (owner_id, name, currency)
  values (auth.uid(), coalesce(nullif(trim(p_name), ''), 'ทริปใหม่'), coalesce(nullif(p_currency, ''), 'THB'))
  returning id into v_trip;

  select coalesce(display_name, split_part(coalesce(email, 'me@'), '@', 1))
    into v_name from public.profiles where id = auth.uid();

  insert into public.trip_members (trip_id, user_id, display_name, is_owner)
  values (v_trip, auth.uid(), coalesce(v_name, 'ฉัน'), true);

  return v_trip;
end;
$$;

-- add an expense with its shares (atomic).  p_shares = [{"member_id": "...", "amount_cents": 123}, ...]
-- p_paid_by: the member who paid; NULL = the caller. A member may only record an
-- expense they paid; the trip owner may record on anyone's behalf.
drop function if exists public.add_expense(uuid, text, integer, date, jsonb);
create or replace function public.add_expense(
  p_trip uuid, p_description text, p_amount integer, p_spent_on date, p_shares jsonb,
  p_paid_by uuid default null
) returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_expense uuid;
  v_caller_member uuid;
  v_payer uuid;
  v_sum integer;
  r jsonb;
begin
  if not public.is_trip_member(p_trip) then raise exception 'not a member of this trip'; end if;

  select id into v_caller_member from public.trip_members
  where trip_id = p_trip and user_id = auth.uid();

  v_payer := coalesce(p_paid_by, v_caller_member);
  if v_payer is null then raise exception 'could not determine who paid'; end if;

  if v_payer is distinct from v_caller_member and not public.is_trip_owner(p_trip) then
    raise exception 'you can only record an expense you paid';
  end if;
  if not exists (select 1 from public.trip_members where id = v_payer and trip_id = p_trip) then
    raise exception 'payer is not in this trip';
  end if;

  select coalesce(sum((x->>'amount_cents')::int), 0) into v_sum
  from jsonb_array_elements(p_shares) x;
  if v_sum <> p_amount then raise exception 'shares (%) must add up to the total (%)', v_sum, p_amount; end if;
  if exists (
    select 1 from jsonb_array_elements(p_shares) x
    where not exists (select 1 from public.trip_members m
                      where m.id = (x->>'member_id')::uuid and m.trip_id = p_trip)
  ) then
    raise exception 'every share must belong to someone in this trip';
  end if;

  insert into public.expenses (trip_id, description, amount_cents, spent_on, paid_by_member_id)
  values (p_trip, coalesce(nullif(trim(p_description), ''), 'รายการ'), p_amount,
          coalesce(p_spent_on, current_date), v_payer)
  returning id into v_expense;

  for r in select * from jsonb_array_elements(p_shares) loop
    insert into public.expense_shares (expense_id, member_id, amount_cents)
    values (v_expense, (r->>'member_id')::uuid, (r->>'amount_cents')::int);
  end loop;

  return v_expense;
end;
$$;

-- edit an expense; keeps paid_at for members who stay on the item
create or replace function public.update_expense(
  p_expense uuid, p_description text, p_amount integer, p_spent_on date, p_shares jsonb
) returns void language plpgsql security definer set search_path = public as $$
declare
  v_trip uuid;
  v_sum integer;
  r jsonb;
  keep uuid[];
begin
  v_trip := public.trip_of_expense(p_expense);
  if v_trip is null then raise exception 'item not found'; end if;
  if not public.can_edit_expense(p_expense) then
    raise exception 'only the person who paid, or the trip owner, can edit this item';
  end if;

  select coalesce(sum((x->>'amount_cents')::int), 0) into v_sum
  from jsonb_array_elements(p_shares) x;
  if v_sum <> p_amount then raise exception 'shares (%) must add up to the total (%)', v_sum, p_amount; end if;
  if exists (
    select 1 from jsonb_array_elements(p_shares) x
    where not exists (select 1 from public.trip_members m
                      where m.id = (x->>'member_id')::uuid and m.trip_id = v_trip)
  ) then
    raise exception 'every share must belong to someone in this trip';
  end if;

  -- tell expenses_guard this amount change comes with matching shares
  perform set_config('trip_tab.amount_via_rpc', 'on', true);
  update public.expenses
  set description = coalesce(nullif(trim(p_description), ''), 'รายการ'),
      amount_cents = p_amount,
      spent_on = coalesce(p_spent_on, current_date)
  where id = p_expense;

  select array_agg((x->>'member_id')::uuid) into keep from jsonb_array_elements(p_shares) x;

  delete from public.expense_shares
  where expense_id = p_expense and not (member_id = any(coalesce(keep, '{}'::uuid[])));

  for r in select * from jsonb_array_elements(p_shares) loop
    insert into public.expense_shares (expense_id, member_id, amount_cents)
    values (p_expense, (r->>'member_id')::uuid, (r->>'amount_cents')::int)
    on conflict (expense_id, member_id) do update set amount_cents = excluded.amount_cents;
  end loop;

  -- amounts may have changed: re-evaluate "fully paid" from the recorded payments
  if to_regclass('public.share_payments') is not null then
    for r in select jsonb_build_object('id', id) from public.expense_shares where expense_id = p_expense loop
      perform public.refresh_share_paid((r->>'id')::uuid);
    end loop;
  end if;
end;
$$;

-- "I have paid this card": mark a set of card expenses as settled with the card company
-- (or undo it). All or nothing; runs as the caller, so expenses_update decides who may.
create or replace function public.set_card_paid(p_expenses uuid[], p_paid boolean)
returns void language plpgsql security invoker set search_path = public as $$
declare
  n integer;
begin
  update public.expenses
  set card_paid_cents = case when p_paid then amount_cents else 0 end,
      card_paid_at    = case when p_paid then now() else null end
  where id = any(p_expenses) and pay_method = 'card';
  get diagnostics n = row_count;
  if n <> (select count(distinct x) from unnest(p_expenses) x) then
    raise exception 'some items could not be updated';
  end if;
end;
$$;

-- mark a single share paid / unpaid.  Allowed for: the participant themselves,
-- the member who paid the expense (they're being paid back), or the trip owner.
create or replace function public.set_share_paid(p_share_id uuid, p_paid boolean)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_member_user uuid;
  v_payer_user  uuid;
  v_trip uuid;
begin
  select m.user_id, pm.user_id, e.trip_id
    into v_member_user, v_payer_user, v_trip
  from public.expense_shares s
  join public.trip_members m  on m.id = s.member_id
  join public.expenses e      on e.id = s.expense_id
  left join public.trip_members pm on pm.id = e.paid_by_member_id
  where s.id = p_share_id;

  if v_trip is null then raise exception 'share not found'; end if;

  if v_member_user is distinct from auth.uid()
     and v_payer_user is distinct from auth.uid()
     and not public.is_trip_owner(v_trip) then
    raise exception 'not allowed to change this payment';
  end if;

  update public.expense_shares
  set paid_at   = case when p_paid then now() else null end,
      marked_by = auth.uid()
  where id = p_share_id;
end;
$$;

-- friend opens an invite link -> link their account to a member row
create or replace function public.redeem_invite(p_token uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_trip uuid;
  v_target_member uuid;
  v_member uuid;
  v_name text;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;

  select trip_id, member_id into v_trip, v_target_member
  from public.trip_invites
  where token = p_token and expires_at > now();
  if v_trip is null then raise exception 'invite link is invalid or has expired'; end if;

  select id into v_member from public.trip_members
  where trip_id = v_trip and user_id = auth.uid();
  if v_member is not null then return v_trip; end if;

  select coalesce(display_name, split_part(coalesce(email, 'guest@'), '@', 1))
    into v_name from public.profiles where id = auth.uid();

  -- a personal link the owner made for one name: that name becomes theirs straight away
  if v_target_member is not null then
    update public.trip_members
    set user_id = auth.uid(),
        display_name = coalesce(nullif(trim(display_name), ''), v_name)
    where id = v_target_member and user_id is null
    returning id into v_member;
    if v_member is not null then return v_trip; end if;
  end if;

  -- the trip-wide link (or a personal one already used): wait for the owner to
  -- link them to a name or add them (approve_join_request)
  insert into public.trip_join_requests (trip_id, user_id, display_name, email, trip_name)
  select v_trip, auth.uid(), coalesce(v_name, 'เพื่อน'),
         (select email from public.profiles where id = auth.uid()), t.name
  from public.trips t where t.id = v_trip
  on conflict (trip_id, user_id) do update
    set display_name = excluded.display_name, email = excluded.email, trip_name = excluded.trip_name;

  return v_trip;
end;
$$;

-- owner-only: fold a member who joined fresh (via the trip-wide link, so they
-- got their own new row instead of claiming a pre-named placeholder) into an
-- existing unlinked placeholder -- moves over anything the new member already
-- has, points the placeholder at the new member's account, then removes the
-- now-redundant row. Keeps the placeholder's id so its expense history stays
-- intact under it.
create or replace function public.claim_member(p_placeholder_member uuid, p_new_member uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_trip uuid;
  v_trip_check uuid;
  v_placeholder_user uuid;
  v_new_user uuid;
begin
  select trip_id, user_id into v_trip, v_placeholder_user
  from public.trip_members where id = p_placeholder_member;
  select trip_id, user_id into v_trip_check, v_new_user
  from public.trip_members where id = p_new_member;

  if v_trip is null or v_trip_check is null or v_trip <> v_trip_check then
    raise exception 'both members must be in the same trip';
  end if;
  if not public.is_trip_owner(v_trip) then
    raise exception 'only the trip owner can link members';
  end if;
  if v_placeholder_user is not null then
    raise exception 'this friend already has a linked account';
  end if;
  if v_new_user is null then
    raise exception 'the member being merged in has no linked account';
  end if;
  if p_placeholder_member = p_new_member then
    return;
  end if;

  update public.expenses set paid_by_member_id = p_placeholder_member
  where paid_by_member_id = p_new_member;

  -- move shares over, but skip any that would collide with a share the
  -- placeholder already has on the same expense (unique (expense_id, member_id))
  update public.expense_shares set member_id = p_placeholder_member
  where member_id = p_new_member
    and not exists (
      select 1 from public.expense_shares s2
      where s2.expense_id = expense_shares.expense_id and s2.member_id = p_placeholder_member
    );
  delete from public.expense_shares where member_id = p_new_member;

  update public.trip_members set user_id = v_new_user where id = p_placeholder_member;
  delete from public.trip_members where id = p_new_member;
end;
$$;

-- owner-only: the sign-in email of each linked member, so the owner can tell
-- which real account is which when folding a fresh joiner into a placeholder
-- (profiles are otherwise readable only by their own account).
create or replace function public.trip_member_emails(p_trip uuid)
returns table (member_id uuid, email text)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_trip_owner(p_trip) then
    raise exception 'only the trip owner can see member emails';
  end if;
  return query
    select m.id, pr.email
    from public.trip_members m
    join public.profiles pr on pr.id = m.user_id
    where m.trip_id = p_trip;
end;
$$;

-- Owner only. p_member: a name on the trip with no account yet, to link the person to;
-- null adds them as a new person under the name they signed in with.
create or replace function public.approve_join_request(p_request uuid, p_member uuid default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  r public.trip_join_requests%rowtype;
  v_member uuid;
begin
  select * into r from public.trip_join_requests where id = p_request;
  if r.id is null then raise exception 'request not found'; end if;
  if not public.is_trip_owner(r.trip_id) then
    raise exception 'only the trip owner can approve';
  end if;

  select id into v_member from public.trip_members where trip_id = r.trip_id and user_id = r.user_id;
  if v_member is null then
    if p_member is not null then
      update public.trip_members set user_id = r.user_id
      where id = p_member and trip_id = r.trip_id and user_id is null
      returning id into v_member;
      if v_member is null then raise exception 'that name is already linked to someone'; end if;
    else
      insert into public.trip_members (trip_id, user_id, display_name)
      values (r.trip_id, r.user_id, coalesce(nullif(trim(r.display_name), ''), 'เพื่อน'))
      returning id into v_member;
    end if;
  end if;

  delete from public.trip_join_requests where id = p_request;
  return v_member;
end;
$$;
revoke execute on function public.approve_join_request(uuid, uuid) from public, anon;

grant execute on function public.create_trip(text, text)                              to authenticated;
grant execute on function public.add_expense(uuid, text, integer, date, jsonb, uuid)  to authenticated;
grant execute on function public.update_expense(uuid, text, integer, date, jsonb)     to authenticated;
grant execute on function public.set_share_paid(uuid, boolean)                        to authenticated;
revoke execute on function public.set_card_paid(uuid[], boolean) from public, anon;
grant execute on function public.set_card_paid(uuid[], boolean)                       to authenticated;
grant execute on function public.claim_member(uuid, uuid)                             to authenticated;
grant execute on function public.trip_member_emails(uuid)                             to authenticated;
grant execute on function public.redeem_invite(uuid)                                  to authenticated;
grant execute on function public.approve_join_request(uuid, uuid)                     to authenticated;

-- ----------------------------------------------------------------------------
--  trip_days  +  trip_pins  (day-by-day itinerary planning on a map)
-- ----------------------------------------------------------------------------
create table if not exists public.trip_days (
  id         uuid primary key default gen_random_uuid(),
  trip_id    uuid not null references public.trips(id) on delete cascade,
  day_date   date not null,
  label      text,
  created_at timestamptz not null default now(),
  unique (trip_id, day_date)
);
alter table public.trip_days enable row level security;
create index if not exists trip_days_trip_idx on public.trip_days(trip_id);
-- realtime's postgres_changes filter (trip_id=eq.<id>) is matched against the
-- OLD row for update/delete events; by default Postgres only replicates the
-- primary key in the old row, so trip_id is missing and the filter silently
-- drops the event. FULL makes the whole old row available to match against.
alter table public.trip_days replica identity full;

create table if not exists public.trip_pins (
  id           uuid primary key default gen_random_uuid(),
  trip_id      uuid not null references public.trips(id) on delete cascade,
  day_id       uuid not null references public.trip_days(id) on delete cascade,
  name         text not null,
  note         text,
  lat          double precision not null,
  lng          double precision not null,
  sort_order   integer not null default 0,
  created_by   uuid references auth.users(id) on delete set null,
  created_at   timestamptz not null default now()
);
alter table public.trip_pins enable row level security;
alter table public.trip_pins replica identity full;
alter table public.trip_pins add column if not exists category text;
-- a stop that belongs to a tour the group has already bought (marked by hand on the itinerary)
alter table public.trip_pins add column if not exists is_tour boolean not null default false;
alter table public.trip_pins drop constraint if exists trip_pins_category_check;
alter table public.trip_pins add constraint trip_pins_category_check
  check (category is null or category in ('sight', 'stay', 'transport'));
create index if not exists trip_pins_trip_idx on public.trip_pins(trip_id);
create index if not exists trip_pins_day_idx  on public.trip_pins(day_id);

-- any trip member can plan together: read + write both tables
drop policy if exists "trip_days_read"  on public.trip_days;
drop policy if exists "trip_days_write" on public.trip_days;
create policy "trip_days_read"  on public.trip_days for select using (public.is_trip_member(trip_id));
create policy "trip_days_write" on public.trip_days for all
  using (public.is_trip_member(trip_id)) with check (public.is_trip_member(trip_id));

drop policy if exists "trip_pins_read"  on public.trip_pins;
drop policy if exists "trip_pins_write" on public.trip_pins;
create policy "trip_pins_read"  on public.trip_pins for select using (public.is_trip_member(trip_id));
create policy "trip_pins_write" on public.trip_pins for all
  using (public.is_trip_member(trip_id)) with check (public.is_trip_member(trip_id));

-- ----------------------------------------------------------------------------
--  share_payments  (partial / instalment payments, each optionally with a bank slip)
--  expense_shares.paid_at stays as a derived flag: set once payments cover the share.
-- ----------------------------------------------------------------------------
create table if not exists public.share_payments (
  id           uuid primary key default gen_random_uuid(),
  share_id     uuid not null references public.expense_shares(id) on delete cascade,
  amount_cents integer not null check (amount_cents > 0),
  slip_path    text,                       -- object path inside the private 'slips' bucket
  note         text,
  paid_on      timestamptz not null default now(),
  created_by   uuid default auth.uid() references auth.users(id) on delete set null
);
alter table public.share_payments enable row level security;
create index if not exists share_payments_share_idx on public.share_payments(share_id);
-- payments recorded together by record_settlement(): undone together, never one by one
alter table public.share_payments add column if not exists settle_group uuid;
create index if not exists share_payments_group_idx on public.share_payments(settle_group);
alter table public.share_payments replica identity full;

create or replace function public.trip_of_share(sh uuid)
returns uuid language sql stable security definer set search_path = public as $$
  select e.trip_id from public.expense_shares x join public.expenses e on e.id = x.expense_id where x.id = sh;
$$;

drop policy if exists "payments_read" on public.share_payments;
create policy "payments_read" on public.share_payments for select
  using (public.is_trip_member(public.trip_of_share(share_id)));
-- no insert/update/delete policies on purpose: writes go through the RPCs below.

-- shares that were already marked paid before this feature get one full payment
insert into public.share_payments (share_id, amount_cents, paid_on, note, created_by)
select s.id, s.amount_cents, s.paid_at, 'ย้ายมาจากระบบเดิม', s.marked_by
from public.expense_shares s
where s.paid_at is not null and s.amount_cents > 0
  and not exists (select 1 from public.share_payments p where p.share_id = s.id);

-- internal: recompute paid_at from the payments
create or replace function public.refresh_share_paid(p_share uuid)
returns void language plpgsql security definer set search_path = public as $$
declare v_paid integer;
begin
  select coalesce(sum(amount_cents), 0) into v_paid from public.share_payments where share_id = p_share;
  update public.expense_shares
  set paid_at = case when v_paid > 0 and v_paid >= amount_cents then coalesce(paid_at, now()) else null end
  where id = p_share;
end;
$$;
revoke execute on function public.refresh_share_paid(uuid) from public, anon, authenticated;

-- record one transfer, possibly spread over several shares.
-- p_allocations = [{"share_id": "...", "amount_cents": 123}, ...]
-- Allowed per share for: the participant, the member who paid the expense, or the trip owner.
create or replace function public.record_payments(
  p_allocations jsonb, p_slip_path text default null, p_note text default null
) returns void language plpgsql security definer set search_path = public as $$
declare
  r jsonb;
  v_share uuid;
  v_amt integer;
  v_member_user uuid;
  v_payer_user uuid;
  v_trip uuid;
  v_member uuid;
  v_payer uuid;
  v_owed integer;
  v_paid integer;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  if jsonb_typeof(p_allocations) is distinct from 'array' or jsonb_array_length(p_allocations) = 0 then
    raise exception 'nothing to record';
  end if;

  for r in select * from jsonb_array_elements(p_allocations) loop
    v_share := (r->>'share_id')::uuid;
    v_amt   := (r->>'amount_cents')::integer;
    if v_amt is null or v_amt <= 0 then raise exception 'amount must be greater than zero'; end if;

    select m.user_id, pm.user_id, e.trip_id, s.member_id, e.paid_by_member_id, s.amount_cents
      into v_member_user, v_payer_user, v_trip, v_member, v_payer, v_owed
    from public.expense_shares s
    join public.trip_members m  on m.id = s.member_id
    join public.expenses e      on e.id = s.expense_id
    left join public.trip_members pm on pm.id = e.paid_by_member_id
    where s.id = v_share;

    if v_trip is null then raise exception 'share not found'; end if;
    if v_member_user is distinct from auth.uid()
       and v_payer_user is distinct from auth.uid()
       and not public.is_trip_owner(v_trip) then
      raise exception 'not allowed to record this payment';
    end if;
    if v_member = v_payer then raise exception 'the payer''s own portion is not a debt'; end if;
    if p_slip_path is not null and split_part(p_slip_path, '/', 1) <> v_trip::text then
      raise exception 'slip does not belong to this trip';
    end if;

    select coalesce(sum(amount_cents), 0) into v_paid from public.share_payments where share_id = v_share;
    if v_paid + v_amt > v_owed then
      raise exception 'payment is more than what is still owed (remaining %)', v_owed - v_paid;
    end if;

    insert into public.share_payments (share_id, amount_cents, slip_path, note)
    values (v_share, v_amt, nullif(p_slip_path, ''), nullif(trim(coalesce(p_note, '')), ''));
    perform public.refresh_share_paid(v_share);
  end loop;
end;
$$;

-- remove a recorded payment (mistake / wrong amount)
create or replace function public.delete_payment(p_payment uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_share uuid;
  v_creator uuid;
  v_payer_user uuid;
  v_trip uuid;
  v_group uuid;
begin
  select p.share_id, p.created_by, pm.user_id, e.trip_id, p.settle_group
    into v_share, v_creator, v_payer_user, v_trip, v_group
  from public.share_payments p
  join public.expense_shares s on s.id = p.share_id
  join public.expenses e       on e.id = s.expense_id
  left join public.trip_members pm on pm.id = e.paid_by_member_id
  where p.id = p_payment;

  if v_share is null then raise exception 'payment not found'; end if;
  if v_creator is distinct from auth.uid()
     and v_payer_user is distinct from auth.uid()
     and not public.is_trip_owner(v_trip) then
    raise exception 'not allowed to delete this payment';
  end if;

  -- part of a trip-wide settlement: the rows only balance together, so all of them go
  if v_group is not null then
    for v_share in
      delete from public.share_payments where settle_group = v_group returning share_id
    loop
      perform public.refresh_share_paid(v_share);
    end loop;
    return;
  end if;

  delete from public.share_payments where id = p_payment;
  perform public.refresh_share_paid(v_share);
end;
$$;

-- who may change / remove a recorded payment (and its slip): the person who
-- recorded it, the member who paid the expense (the one being paid back), or the trip owner
create or replace function public.can_manage_payment(p_payment uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1
    from public.share_payments p
    join public.expense_shares s on s.id = p.share_id
    join public.expenses e       on e.id = s.expense_id
    left join public.trip_members pm on pm.id = e.paid_by_member_id
    where p.id = p_payment
      and (p.created_by = auth.uid() or pm.user_id = auth.uid() or public.is_trip_owner(e.trip_id))
  );
$$;
revoke execute on function public.can_manage_payment(uuid) from public, anon;
grant  execute on function public.can_manage_payment(uuid) to authenticated;

-- replace or remove (p_slip_path = null) the slip of a payment, any time.
-- One bank transfer can be spread over several items and then shares one slip file;
-- the change applies to every payment of that transfer the caller is allowed to manage.
create or replace function public.set_payment_slip(p_payment uuid, p_slip_path text)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_old  text;
  v_trip uuid;
begin
  select p.slip_path, e.trip_id into v_old, v_trip
  from public.share_payments p
  join public.expense_shares s on s.id = p.share_id
  join public.expenses e       on e.id = s.expense_id
  where p.id = p_payment;

  if v_trip is null then raise exception 'payment not found'; end if;
  if not public.can_manage_payment(p_payment) then
    raise exception 'not allowed to change this slip';
  end if;
  if nullif(p_slip_path, '') is not null and split_part(p_slip_path, '/', 1) <> v_trip::text then
    raise exception 'slip does not belong to this trip';
  end if;

  update public.share_payments
  set slip_path = nullif(p_slip_path, '')
  where id = p_payment
     or (v_old is not null and slip_path = v_old and public.can_manage_payment(id));
end;
$$;

grant execute on function public.record_payments(jsonb, text, text) to authenticated;

-- the allocations of a settlement, each with who owes whom (internal: not callable from the API)
create or replace function public.settle_rows(p_allocations jsonb)
returns table (share_id uuid, amt integer, debtor uuid, creditor uuid, trip uuid)
language sql stable set search_path = public as $$
  select (x->>'share_id')::uuid, (x->>'amount_cents')::integer, s.member_id, e.paid_by_member_id, e.trip_id
  from jsonb_array_elements(p_allocations) x
  left join public.expense_shares s on s.id = (x->>'share_id')::uuid
  left join public.expenses e on e.id = s.expense_id;
$$;
revoke execute on function public.settle_rows(jsonb) from public, anon, authenticated;

-- One trip-wide settling step from the app's plan (src/lib/settle.js):
--   a transfer: p_from sends p_amount to p_to, possibly someone they never shared an
--     expense with. The allocations settle shares along the way (A->B and B->C when
--     A pays C), so everyone in between ends exactly where they were.
--   an offset (p_from, p_to null, p_amount 0): debts that go round in a circle,
--     cancelled with no money moving.
-- The database checks the allocations really do that: per person, what they are
-- recorded as paying minus what they are recorded as receiving must be p_amount for
-- p_from, -p_amount for p_to and 0 for everyone else.
-- Who: the trip owner, the sender or the receiver; for an offset, the owner or
-- someone party to one of the shares.
create or replace function public.record_settlement(
  p_allocations jsonb, p_from uuid, p_to uuid, p_amount integer,
  p_slip_path text default null, p_note text default null
) returns void language plpgsql security definer set search_path = public as $$
declare
  v_trip uuid;
  v_trips integer;
  v_bad integer;
  v_group uuid := gen_random_uuid();
  r jsonb;
  v_share uuid;
  v_amt integer;
  v_owed integer;
  v_paid integer;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  if jsonb_typeof(p_allocations) is distinct from 'array' or jsonb_array_length(p_allocations) = 0 then
    raise exception 'nothing to record';
  end if;
  if (p_from is null) <> (p_to is null) then raise exception 'a transfer needs both people'; end if;
  if p_from is null and coalesce(p_amount, 0) <> 0 then raise exception 'an offset moves no money'; end if;
  if p_from is not null and (p_from = p_to or coalesce(p_amount, 0) <= 0) then
    raise exception 'a transfer needs two people and an amount';
  end if;

  if exists (select 1 from public.settle_rows(p_allocations) where trip is null) then raise exception 'share not found'; end if;
  if exists (select 1 from public.settle_rows(p_allocations) where amt is null or amt <= 0) then raise exception 'amount must be greater than zero'; end if;
  if exists (select 1 from public.settle_rows(p_allocations) where debtor = creditor) then raise exception 'the payer''s own portion is not a debt'; end if;
  select count(distinct trip), min(trip::text)::uuid into v_trips, v_trip from public.settle_rows(p_allocations);
  if v_trips <> 1 then raise exception 'all shares must be in one trip'; end if;
  if p_from is not null and (select count(*) from public.trip_members where id in (p_from, p_to) and trip_id = v_trip) <> 2 then
    raise exception 'both people must be in this trip';
  end if;
  if p_slip_path is not null and split_part(p_slip_path, '/', 1) <> v_trip::text then
    raise exception 'slip does not belong to this trip';
  end if;

  if not public.is_trip_owner(v_trip) then
    if p_from is not null then
      if not exists (select 1 from public.trip_members where id in (p_from, p_to) and user_id = auth.uid()) then
        raise exception 'only the sender, the receiver or the trip owner can record this';
      end if;
    elsif not exists (
      select 1 from public.settle_rows(p_allocations) x join public.trip_members m on m.id in (x.debtor, x.creditor)
      where m.user_id = auth.uid()
    ) then
      raise exception 'not allowed to record this';
    end if;
  end if;

  -- everyone in between must come out even
  select count(*) into v_bad from (
    select m, sum(v) as v from (
      select debtor as m, amt as v from public.settle_rows(p_allocations)
      union all select creditor, -amt from public.settle_rows(p_allocations)
      union all select p_from, 0 where p_from is not null
      union all select p_to, 0 where p_to is not null
    ) t group by m
  ) n
  where n.v <> case when n.m = p_from then p_amount when n.m = p_to then -p_amount else 0 end;
  if v_bad > 0 then raise exception 'these payments do not add up to this transfer'; end if;

  for r in select * from jsonb_array_elements(p_allocations) loop
    v_share := (r->>'share_id')::uuid;
    v_amt   := (r->>'amount_cents')::integer;
    select amount_cents into v_owed from public.expense_shares where id = v_share for update;
    select coalesce(sum(amount_cents), 0) into v_paid from public.share_payments where share_id = v_share;
    if v_paid + v_amt > v_owed then
      raise exception 'payment is more than what is still owed (remaining %)', v_owed - v_paid;
    end if;
    insert into public.share_payments (share_id, amount_cents, slip_path, note, settle_group)
    values (v_share, v_amt, nullif(p_slip_path, ''), nullif(trim(coalesce(p_note, '')), ''), v_group);
    perform public.refresh_share_paid(v_share);
  end loop;
end;
$$;
revoke execute on function public.record_settlement(jsonb, uuid, uuid, integer, text, text) from public, anon;
grant execute on function public.record_settlement(jsonb, uuid, uuid, integer, text, text) to authenticated;
grant execute on function public.delete_payment(uuid)               to authenticated;
grant execute on function public.set_payment_slip(uuid, text)       to authenticated;

-- bank-slip images: private bucket, first folder = trip id, trip members only.
-- Wrapped so a storage-schema difference can never abort the rest of this script.
do $$
begin
  -- images only (no SVG, which can carry scripts), at most 10 MB each
  insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('slips', 'slips', false, 10485760,
          array['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/heic', 'image/heif', 'image/avif'])
  on conflict (id) do update
    set file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

  create or replace function public.slip_trip_ok(object_name text)
  returns boolean language plpgsql stable security definer set search_path = public as $f$
  begin
    return public.is_trip_member(split_part(object_name, '/', 1)::uuid);
  exception when others then
    return false;
  end;
  $f$;

  drop policy if exists "slips_read"   on storage.objects;
  drop policy if exists "slips_insert" on storage.objects;
  create policy "slips_read" on storage.objects for select to authenticated
    using (bucket_id = 'slips' and public.slip_trip_ok(name));
  create policy "slips_insert" on storage.objects for insert to authenticated
    with check (bucket_id = 'slips' and public.slip_trip_ok(name));

  -- a slip file can be deleted by a trip member once no payment points at it any more
  -- (the app first detaches it with set_payment_slip / delete_payment, then removes the file)
  create or replace function public.slip_unreferenced(object_name text)
  returns boolean language sql stable security definer set search_path = public as $f$
    select not exists (select 1 from public.share_payments where slip_path = object_name);
  $f$;
  drop policy if exists "slips_delete" on storage.objects;
  create policy "slips_delete" on storage.objects for delete to authenticated
    using (bucket_id = 'slips' and public.slip_trip_ok(name) and public.slip_unreferenced(name));
exception when others then
  raise notice 'could not set up the slips bucket automatically (%). Create a private bucket named "slips" in Storage and add read/insert policies for authenticated users.', sqlerrm;
end $$;


-- ----------------------------------------------------------------------------
--  pin_files  (files attached to a place on the itinerary: tickets, bookings, maps ...)
--  Anyone on the trip can attach / remove, the same "plan together" rule as the pins.
-- ----------------------------------------------------------------------------
create table if not exists public.pin_files (
  id          uuid primary key default gen_random_uuid(),
  trip_id     uuid not null references public.trips(id) on delete cascade,
  pin_id      uuid not null references public.trip_pins(id) on delete cascade,
  path        text not null,              -- object path inside the private 'pin-files' bucket
  name        text not null,              -- the file's original name
  mime        text,
  size_bytes  integer,
  created_by  uuid default auth.uid() references auth.users(id) on delete set null,
  created_at  timestamptz not null default now()
);
alter table public.pin_files enable row level security;
-- the name people give the file; shown on the plan. Falls back to `name` (the original file name).
alter table public.pin_files add column if not exists title text;
create index if not exists pin_files_pin_idx  on public.pin_files(pin_id);
create index if not exists pin_files_trip_idx on public.pin_files(trip_id);
alter table public.pin_files replica identity full;

drop policy if exists "pin_files_read"   on public.pin_files;
drop policy if exists "pin_files_insert" on public.pin_files;
drop policy if exists "pin_files_delete" on public.pin_files;
drop policy if exists "pin_files_update" on public.pin_files;
create policy "pin_files_read" on public.pin_files for select using (public.is_trip_member(trip_id));
create policy "pin_files_insert" on public.pin_files for insert
  with check (
    public.is_trip_member(trip_id)
    and exists (select 1 from public.trip_pins p where p.id = pin_id and p.trip_id = pin_files.trip_id)
  );
create policy "pin_files_delete" on public.pin_files for delete using (public.is_trip_member(trip_id));
create policy "pin_files_update" on public.pin_files for update
  using (public.is_trip_member(trip_id)) with check (public.is_trip_member(trip_id));

-- private bucket, first folder = trip id, trip members only (10 MB per file).
-- Wrapped so a storage-schema difference can never abort the rest of this script.
do $$
begin
  insert into storage.buckets (id, name, public, file_size_limit)
  values ('pin-files', 'pin-files', false, 10485760)
  on conflict (id) do update set file_size_limit = 10485760;

  create or replace function public.trip_folder_ok(object_name text)
  returns boolean language plpgsql stable security definer set search_path = public as $f$
  begin
    return public.is_trip_member(split_part(object_name, '/', 1)::uuid);
  exception when others then
    return false;
  end;
  $f$;

  drop policy if exists "pinfiles_read"   on storage.objects;
  drop policy if exists "pinfiles_insert" on storage.objects;
  drop policy if exists "pinfiles_delete" on storage.objects;
  create policy "pinfiles_read" on storage.objects for select to authenticated
    using (bucket_id = 'pin-files' and public.trip_folder_ok(name));
  create policy "pinfiles_insert" on storage.objects for insert to authenticated
    with check (bucket_id = 'pin-files' and public.trip_folder_ok(name));
  create policy "pinfiles_delete" on storage.objects for delete to authenticated
    using (bucket_id = 'pin-files' and public.trip_folder_ok(name));
exception when others then
  raise notice 'could not set up the pin-files bucket automatically (%). Create a private bucket named "pin-files" in Storage and add read/insert/delete policies for authenticated users.', sqlerrm;
end $$;


-- ----------------------------------------------------------------------------
--  receipt_scan_usage  (daily cap on AI bill scans, so the Claude bill stays bounded)
--  Only claim_receipt_scan() touches this table: RLS is on and there are no policies.
-- ----------------------------------------------------------------------------
create table if not exists public.receipt_scan_usage (
  user_id uuid not null references auth.users(id) on delete cascade,
  day     date not null,
  scans   integer not null default 0,
  primary key (user_id, day)
);
alter table public.receipt_scan_usage enable row level security;

-- Called by api/scan-receipt.js (as the signed-in user) before each scan.
-- Raises 'not_member' unless the caller is in the trip, and 'scan_limit' once
-- they have used today's scans (days are counted in Bangkok time).
-- Returns how many scans are left today.
create or replace function public.claim_receipt_scan(p_trip uuid)
returns integer language plpgsql security definer set search_path = public as $$
declare
  v_limit constant integer := 30;
  v_used integer;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  if not public.is_trip_member(p_trip) then raise exception 'not_member'; end if;

  insert into public.receipt_scan_usage as u (user_id, day, scans)
  values (auth.uid(), (now() at time zone 'Asia/Bangkok')::date, 1)
  on conflict (user_id, day) do update set scans = u.scans + 1
  returning scans into v_used;

  -- raising rolls the increment back, so the count stops at the limit
  if v_used > v_limit then raise exception 'scan_limit'; end if;
  return v_limit - v_used;
end;
$$;
revoke execute on function public.claim_receipt_scan(uuid) from public, anon;
grant  execute on function public.claim_receipt_scan(uuid) to authenticated;


-- ============================================================================
--  open bills  (a scanned bill whose items friends pick for themselves)
--  Someone scans, saves the bill without saying who had what, and everyone on
--  the trip ticks their own items. Only whoever scanned it can tick for others,
--  split lines, change the photo, delete it, or close it:
--  the app turns the picks into a normal expense and deletes the bill.
-- ============================================================================
create table if not exists public.bills (
  id                uuid primary key default gen_random_uuid(),
  trip_id           uuid not null references public.trips(id) on delete cascade,
  paid_by_member_id uuid not null references public.trip_members(id) on delete cascade,
  created_by        uuid default auth.uid() references auth.users(id) on delete set null,
  store             text,
  bill_date         date,
  currency          text not null,            -- the bill's own currency
  rate              numeric,                  -- trip currency per 1 unit of it
  total             numeric not null check (total > 0),  -- what was paid, in the bill's currency
  icon              text,
  scan              jsonb,                    -- what the reader returned (bill + fx), for closing later
  receipt_path      text,                     -- photo in the private 'slips' bucket
  created_at        timestamptz not null default now(),
  constraint bills_receipt_in_trip check (receipt_path is null or split_part(receipt_path, '/', 1) = trip_id::text)
);
create index if not exists bills_trip_idx on public.bills(trip_id);
alter table public.bills enable row level security;
alter table public.bills replica identity full;

create table if not exists public.bill_items (
  id        uuid primary key default gen_random_uuid(),
  bill_id   uuid not null references public.bills(id) on delete cascade,
  trip_id   uuid not null references public.trips(id) on delete cascade,
  position  integer not null default 0,
  name      text,
  name_th   text,
  quantity  numeric,
  amount    numeric not null check (amount > 0),  -- bill currency; a discount is stored positive
  discount  boolean not null default false,
  pieces    integer not null default 1 check (pieces between 1 and 30)
);
create index if not exists bill_items_bill_idx on public.bill_items(bill_id);
alter table public.bill_items enable row level security;
alter table public.bill_items replica identity full;

-- who had a line (or one piece of a split line); several people on one piece share it
create table if not exists public.bill_claims (
  item_id   uuid not null references public.bill_items(id) on delete cascade,
  piece     integer not null check (piece >= 0),
  member_id uuid not null references public.trip_members(id) on delete cascade,
  trip_id   uuid not null references public.trips(id) on delete cascade,
  primary key (item_id, piece, member_id)
);
create index if not exists bill_claims_trip_idx on public.bill_claims(trip_id);
alter table public.bill_claims enable row level security;
alter table public.bill_claims replica identity full;

-- only whoever scanned / created the bill: everyone else just picks their items
create or replace function public.can_edit_bill(b uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.bills x where x.id = b and x.created_by = auth.uid());
$$;

drop policy if exists "bills_read"        on public.bills;
drop policy if exists "bills_delete"      on public.bills;
drop policy if exists "bill_items_read"   on public.bill_items;
drop policy if exists "bill_claims_read"  on public.bill_claims;
create policy "bills_read"       on public.bills       for select using (public.is_trip_member(trip_id));
create policy "bills_delete"     on public.bills       for delete using (public.can_edit_bill(id));
create policy "bill_items_read"  on public.bill_items  for select using (public.is_trip_member(trip_id));
create policy "bill_claims_read" on public.bill_claims for select using (public.is_trip_member(trip_id));
-- every write goes through the functions below

-- Save a scanned bill for friends to pick from; the caller is the one who paid.
-- p_items: [{ name, name_th, quantity, amount, discount, pieces }]
create or replace function public.create_bill(
  p_trip uuid, p_store text, p_bill_date date, p_currency text, p_rate numeric,
  p_total numeric, p_icon text, p_scan jsonb, p_items jsonb
) returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_me uuid;
  v_bill uuid;
  r jsonb;
  i integer := 0;
begin
  select id into v_me from public.trip_members where trip_id = p_trip and user_id = auth.uid();
  if v_me is null then raise exception 'not a member of this trip'; end if;
  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'a bill needs at least one item';
  end if;
  if jsonb_array_length(p_items) > 200 then raise exception 'too many items'; end if;
  if coalesce(p_total, 0) <= 0 then raise exception 'the bill total must be greater than zero'; end if;

  insert into public.bills (trip_id, paid_by_member_id, store, bill_date, currency, rate, total, icon, scan)
  values (p_trip, v_me, left(nullif(trim(p_store), ''), 120), p_bill_date, upper(left(coalesce(p_currency, 'THB'), 3)),
          nullif(p_rate, 0), p_total, left(p_icon, 16), p_scan)
  returning id into v_bill;

  for r in select * from jsonb_array_elements(p_items) loop
    insert into public.bill_items (bill_id, trip_id, position, name, name_th, quantity, amount, discount, pieces)
    values (v_bill, p_trip, i, left(r->>'name', 200), left(r->>'name_th', 200), (r->>'quantity')::numeric,
            abs((r->>'amount')::numeric), coalesce((r->>'discount')::boolean, false),
            greatest(1, least(30, coalesce((r->>'pieces')::integer, 1))));
    i := i + 1;
  end loop;
  return v_bill;
end;
$$;

create or replace function public.set_bill_receipt(p_bill uuid, p_path text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.can_edit_bill(p_bill) then raise exception 'only whoever scanned the bill can change it'; end if;
  update public.bills set receipt_path = nullif(p_path, '') where id = p_bill;
end;
$$;

-- Tick / untick who had one piece of a line. Anyone on the trip ticks themselves;
-- whoever scanned the bill can tick anyone (e.g. a friend without an account).
create or replace function public.set_bill_claim(p_item uuid, p_piece integer, p_member uuid, p_on boolean)
returns void language plpgsql security definer set search_path = public as $$
declare
  it public.bill_items%rowtype;
  v_member_user uuid;
begin
  select * into it from public.bill_items where id = p_item;
  if it.id is null then raise exception 'item not found'; end if;
  if it.discount then raise exception 'a discount is shared out automatically'; end if;
  if p_piece is null or p_piece < 0 or p_piece >= it.pieces then raise exception 'no such piece'; end if;
  select user_id into v_member_user from public.trip_members where id = p_member and trip_id = it.trip_id;
  if not found then raise exception 'that person is not in this trip'; end if;
  if not public.is_trip_member(it.trip_id) then raise exception 'not a member of this trip'; end if;
  if v_member_user is distinct from auth.uid() and not public.can_edit_bill(it.bill_id) then
    raise exception 'you can only pick for yourself';
  end if;

  if p_on then
    insert into public.bill_claims (item_id, piece, member_id, trip_id)
    values (p_item, p_piece, p_member, it.trip_id)
    on conflict do nothing;
  else
    delete from public.bill_claims where item_id = p_item and piece = p_piece and member_id = p_member;
  end if;
end;
$$;

-- Split a line into pieces (2 people, 3 of the same thing). Whoever scanned it;
-- picks on pieces that no longer exist are dropped.
create or replace function public.set_bill_item_pieces(p_item uuid, p_pieces integer)
returns void language plpgsql security definer set search_path = public as $$
declare
  it public.bill_items%rowtype;
begin
  select * into it from public.bill_items where id = p_item;
  if it.id is null then raise exception 'item not found'; end if;
  if not public.is_trip_member(it.trip_id) then raise exception 'not a member of this trip'; end if;
  if not public.can_edit_bill(it.bill_id) then raise exception 'only whoever scanned the bill can change it'; end if;
  if it.discount then raise exception 'a discount cannot be split'; end if;
  if p_pieces is null or p_pieces < 1 or p_pieces > 30 then raise exception 'between 1 and 30 pieces'; end if;
  update public.bill_items set pieces = p_pieces where id = p_item;
  delete from public.bill_claims where item_id = p_item and piece >= p_pieces;
end;
$$;

-- ----------------------------------------------------------------------------
--  join / leave an evenly split expense yourself
--  Only while the split is even (shares differ by at most 1 satang) and nothing
--  has been paid on it yet; the payer always stays in. The total is shared again
--  evenly, the odd satang going to the payer first.
-- ----------------------------------------------------------------------------
create or replace function public.set_my_share(p_expense uuid, p_in boolean)
returns void language plpgsql security definer set search_path = public as $$
declare
  e public.expenses%rowtype;
  v_me uuid;
  v_n integer;
  v_spread integer;
  v_has boolean;
  v_base integer;
  v_rem integer;
begin
  select * into e from public.expenses where id = p_expense for update;
  if e.id is null then raise exception 'expense not found'; end if;
  select id into v_me from public.trip_members where trip_id = e.trip_id and user_id = auth.uid();
  if v_me is null then raise exception 'not a member of this trip'; end if;
  if v_me = e.paid_by_member_id and not p_in then raise exception 'the payer stays in their own expense'; end if;
  if exists (
    select 1 from public.share_payments p join public.expense_shares s on s.id = p.share_id
    where s.expense_id = p_expense
  ) then
    raise exception 'someone has already paid on this item, so ask the payer to change it';
  end if;

  select count(*), coalesce(max(amount_cents) - min(amount_cents), 0) into v_n, v_spread
  from public.expense_shares where expense_id = p_expense;
  if v_n = 0 or v_spread > 1 then raise exception 'this item is not split evenly, so ask the payer to change it'; end if;

  v_has := exists (select 1 from public.expense_shares where expense_id = p_expense and member_id = v_me);
  if v_has = p_in then return; end if;
  if p_in then
    insert into public.expense_shares (expense_id, member_id, amount_cents) values (p_expense, v_me, 0);
  else
    if v_n = 1 then raise exception 'someone has to stay on this item'; end if;
    delete from public.expense_shares where expense_id = p_expense and member_id = v_me;
  end if;

  select count(*) into v_n from public.expense_shares where expense_id = p_expense;
  v_base := e.amount_cents / v_n;
  v_rem  := e.amount_cents - v_base * v_n;
  update public.expense_shares s
  set amount_cents = v_base + case when o.rn <= v_rem then 1 else 0 end
  from (
    select id, row_number() over (order by (member_id = e.paid_by_member_id) desc, member_id) as rn
    from public.expense_shares where expense_id = p_expense
  ) o
  where s.id = o.id;
end;
$$;

revoke execute on function public.create_bill(uuid, text, date, text, numeric, numeric, text, jsonb, jsonb) from public, anon;
revoke execute on function public.set_bill_receipt(uuid, text)                   from public, anon;
revoke execute on function public.set_bill_claim(uuid, integer, uuid, boolean)   from public, anon;
revoke execute on function public.set_bill_item_pieces(uuid, integer)            from public, anon;
revoke execute on function public.set_my_share(uuid, boolean)                    from public, anon;
grant execute on function public.create_bill(uuid, text, date, text, numeric, numeric, text, jsonb, jsonb) to authenticated;
grant execute on function public.set_bill_receipt(uuid, text)                    to authenticated;
grant execute on function public.set_bill_claim(uuid, integer, uuid, boolean)    to authenticated;
grant execute on function public.set_bill_item_pieces(uuid, integer)             to authenticated;
grant execute on function public.set_my_share(uuid, boolean)                     to authenticated;


-- ============================================================================
--  realtime  (so open tabs update live)
-- ============================================================================
do $$
begin
  begin execute 'alter publication supabase_realtime add table public.trips';          exception when duplicate_object then null; end;
  begin execute 'alter publication supabase_realtime add table public.trip_members';   exception when duplicate_object then null; end;
  begin execute 'alter publication supabase_realtime add table public.expenses';       exception when duplicate_object then null; end;
  begin execute 'alter publication supabase_realtime add table public.expense_shares'; exception when duplicate_object then null; end;
  begin execute 'alter publication supabase_realtime add table public.share_payments'; exception when duplicate_object then null; end;
  begin execute 'alter publication supabase_realtime add table public.trip_days';      exception when duplicate_object then null; end;
  begin execute 'alter publication supabase_realtime add table public.trip_pins';      exception when duplicate_object then null; end;
  begin execute 'alter publication supabase_realtime add table public.pin_files';      exception when duplicate_object then null; end;
  begin execute 'alter publication supabase_realtime add table public.trip_join_requests'; exception when duplicate_object then null; end;
  begin execute 'alter publication supabase_realtime add table public.bills';          exception when duplicate_object then null; end;
  begin execute 'alter publication supabase_realtime add table public.bill_items';     exception when duplicate_object then null; end;
  begin execute 'alter publication supabase_realtime add table public.bill_claims';    exception when duplicate_object then null; end;
end $$;

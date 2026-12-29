-- Karobar Manager: run this whole file once in Supabase > SQL Editor.

create table members (
  user_id uuid primary key references auth.users(id) on delete cascade,
  email text, name text not null default '',
  role text not null default 'pending' check (role in ('owner','staff','pending','blocked')),
  created_at timestamptz not null default now()
);
create table settings (
  id int primary key default 1 check (id = 1),
  business_name text not null default 'My Business',
  phone text not null default '', address text not null default '', currency text not null default 'Rs'
);
insert into settings (id) values (1);
create table products (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) > 0),
  unit text not null default 'pcs',
  sale_price numeric(14,2) not null default 0 check (sale_price >= 0),
  cost_price numeric(14,2) not null default 0 check (cost_price >= 0),
  opening_stock numeric(14,3) not null default 0,
  low_stock numeric(14,3) not null default 0,
  active boolean not null default true,
  created_at timestamptz not null default now()
);
create table parties (
  id uuid primary key default gen_random_uuid(),
  type text not null check (type in ('customer','supplier')),
  name text not null check (length(trim(name)) > 0),
  phone text not null default '', address text not null default '',
  opening_balance numeric(14,2) not null default 0,
  active boolean not null default true,
  created_at timestamptz not null default now()
);
create sequence doc_number;
create table docs (
  id uuid primary key,
  number bigint not null default nextval('doc_number'),
  kind text not null check (kind in ('sale','purchase')),
  party_id uuid references parties(id),
  date date not null,
  discount numeric(14,2) not null default 0 check (discount >= 0),
  total numeric(14,2) not null check (total >= 0),
  paid numeric(14,2) not null check (paid >= 0 and paid <= total),
  note text not null default '',
  void boolean not null default false,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
create table doc_items (
  id uuid primary key default gen_random_uuid(),
  doc_id uuid not null references docs(id) on delete cascade,
  product_id uuid not null references products(id),
  name text not null,
  qty numeric(14,3) not null check (qty > 0),
  price numeric(14,2) not null check (price >= 0),
  cost numeric(14,2) not null default 0
);
create index on doc_items (doc_id);
create table payments (
  id uuid primary key default gen_random_uuid(),
  party_id uuid not null references parties(id),
  date date not null,
  amount numeric(14,2) not null check (amount > 0),
  direction text not null check (direction in ('in','out')),
  method text not null default 'Cash', note text not null default '',
  void boolean not null default false,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
create table expenses (
  id uuid primary key default gen_random_uuid(),
  date date not null,
  category text not null,
  amount numeric(14,2) not null check (amount > 0),
  note text not null default '',
  void boolean not null default false,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);

create function my_role() returns text language sql stable security definer set search_path = public as
$$ select role from members where user_id = auth.uid() $$;

-- The first account becomes the owner. Everyone after that waits for approval.
create function join_business(p_name text) returns text language plpgsql security definer set search_path = public as $$
declare r text;
begin
  if auth.uid() is null then raise exception 'Please sign in'; end if;
  lock table members in exclusive mode;
  select role into r from members where user_id = auth.uid();
  if r is not null then return r; end if;
  r := case when exists (select 1 from members where role = 'owner') then 'pending' else 'owner' end;
  insert into members (user_id, email, name, role)
  values (auth.uid(), (select email from auth.users where id = auth.uid()), coalesce(p_name,''), r);
  return r;
end $$;

create function set_role(p_user uuid, p_role text) returns void language plpgsql security definer set search_path = public as $$
begin
  if my_role() is distinct from 'owner' then raise exception 'Only the owner can do this'; end if;
  if p_user = auth.uid() then raise exception 'You cannot change your own role'; end if;
  update members set role = p_role where user_id = p_user;
end $$;

-- Saves a sale or purchase with all its items in one step.
create function save_doc(p jsonb) returns uuid language plpgsql security definer set search_path = public as $$
declare
  r text := my_role();
  v_id uuid := (p->>'id')::uuid;
  v_kind text := p->>'kind';
  v_party uuid := nullif(p->>'party_id','')::uuid;
  v_disc numeric := coalesce((p->>'discount')::numeric, 0);
  v_paid numeric := coalesce((p->>'paid')::numeric, 0);
  v_total numeric := 0;
  it jsonb; pr products%rowtype; q numeric; pc numeric;
begin
  if r is null or r not in ('owner','staff') then raise exception 'Not allowed'; end if;
  if v_kind = 'purchase' and r <> 'owner' then raise exception 'Only the owner can add purchases'; end if;
  if exists (select 1 from docs where id = v_id) then return v_id; end if;  -- safe to retry
  if jsonb_array_length(coalesce(p->'items','[]'::jsonb)) = 0 then raise exception 'Add at least one item'; end if;
  if v_party is not null and not exists (select 1 from parties where id = v_party
      and type = case v_kind when 'sale' then 'customer' else 'supplier' end) then
    raise exception 'Wrong customer or supplier';
  end if;
  for it in select * from jsonb_array_elements(p->'items') loop
    v_total := v_total + round((it->>'qty')::numeric * (it->>'price')::numeric, 2);
  end loop;
  v_total := v_total - v_disc;
  if v_total < 0 then raise exception 'Discount is more than the bill'; end if;
  if v_paid > v_total then raise exception 'Paid amount is more than the bill'; end if;
  if v_party is null and v_paid <> v_total then raise exception 'Select a name to keep a balance on credit'; end if;
  insert into docs (id, kind, party_id, date, discount, total, paid, note)
  values (v_id, v_kind, v_party, (p->>'date')::date, v_disc, v_total, v_paid, coalesce(p->>'note',''));
  for it in select * from jsonb_array_elements(p->'items') loop
    select * into pr from products where id = (it->>'product_id')::uuid;
    if not found then raise exception 'Product not found'; end if;
    q := (it->>'qty')::numeric; pc := (it->>'price')::numeric;
    insert into doc_items (doc_id, product_id, name, qty, price, cost)
    values (v_id, pr.id, pr.name, q, pc, case v_kind when 'sale' then pr.cost_price else pc end);
    if v_kind = 'purchase' then update products set cost_price = pc where id = pr.id; end if;
  end loop;
  return v_id;
end $$;

-- Security: only approved users can see anything.
do $$ declare t text; begin
  foreach t in array array['members','settings','products','parties','docs','doc_items','payments','expenses'] loop
    execute format('alter table %I enable row level security', t);
  end loop;
  foreach t in array array['settings','products','parties','docs','doc_items','payments'] loop
    execute format('create policy read_all on %I for select to authenticated using (my_role() in (''owner'',''staff''))', t);
  end loop;
end $$;
create policy read_members on members for select to authenticated using (user_id = auth.uid() or my_role() = 'owner');
create policy owner_read on expenses for select to authenticated using (my_role() = 'owner');
create policy owner_add on expenses for insert to authenticated with check (my_role() = 'owner');
create policy owner_edit on expenses for update to authenticated using (my_role() = 'owner');
create policy owner_edit on settings for update to authenticated using (my_role() = 'owner');
create policy owner_add on products for insert to authenticated with check (my_role() = 'owner');
create policy owner_edit on products for update to authenticated using (my_role() = 'owner');
create policy add_party on parties for insert to authenticated
  with check (my_role() = 'owner' or (my_role() = 'staff' and type = 'customer' and opening_balance = 0));
create policy owner_edit on parties for update to authenticated using (my_role() = 'owner');
create policy add_payment on payments for insert to authenticated
  with check (my_role() = 'owner' or (my_role() = 'staff' and direction = 'in'));
create policy owner_edit on payments for update to authenticated using (my_role() = 'owner');
create policy owner_edit on docs for update to authenticated using (my_role() = 'owner');

revoke all on members, settings, products, parties, docs, doc_items, payments, expenses from anon, authenticated;
grant select on members, settings, products, parties, docs, doc_items, payments, expenses to authenticated;
grant insert on products, parties, payments, expenses to authenticated;
grant update on settings, products, parties to authenticated;
grant update (void) on docs, payments, expenses to authenticated;
revoke execute on function my_role(), join_business(text), set_role(uuid,text), save_doc(jsonb) from public, anon;
grant execute on function my_role(), join_business(text), set_role(uuid,text), save_doc(jsonb) to authenticated;

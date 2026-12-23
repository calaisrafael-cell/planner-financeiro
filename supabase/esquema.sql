-- MyFinance: tabelas e travas de acesso.
-- Cole tudo no SQL Editor do Supabase e clique em Run. Pode rodar mais de uma vez.

-- Somente quem estiver nesta lista acessa os dados.
create table if not exists public.autorizados (
  user_id uuid primary key references auth.users (id) on delete cascade
);
alter table public.autorizados enable row level security;
revoke all on public.autorizados from anon, authenticated;

create or replace function public.autorizado() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.autorizados where user_id = auth.uid());
$$;
revoke all on function public.autorizado() from public, anon;
grant execute on function public.autorizado() to authenticated;

create table if not exists public.pessoas (
  id text primary key, nome text, cor text, ativo text,
  ordem bigint generated always as identity
);
create table if not exists public.rendas (
  id text primary key, "pessoaId" text, mes text, valor text,
  ordem bigint generated always as identity
);
create table if not exists public.despesas (
  id text primary key, descricao text, categoria text, mes text, vencimento text, valor text,
  tipo text, "pessoaId" text, participantes text, divisao text, acerto text,
  "pagadorId" text, "serieId" text, parcela text, observacao text, partes text,
  ordem bigint generated always as identity
);
create table if not exists public.pagamentos (
  id text primary key, "despesaId" text, "pessoaId" text, valor text, data text, observacao text,
  ordem bigint generated always as identity
);
create table if not exists public.planos (
  id text primary key, nome text, "mesInicio" text, "mesAlvo" text, participantes text,
  divisao text, itens text, observacao text, percentuais text,
  ordem bigint generated always as identity
);
create table if not exists public.aportes (
  id text primary key, "planoId" text, "pessoaId" text, mes text, valor text, observacao text,
  ordem bigint generated always as identity
);

-- Cada login é ligado a uma pessoa, escolhida no primeiro acesso.
alter table public.autorizados add column if not exists pessoa_id text unique;

-- Rafael e Karol já vêm cadastrados.
insert into public.pessoas (id, nome, cor, ativo)
select 'p_mxz795zsvhnfkm', 'Rafael', '0', '1'
where not exists (select 1 from public.pessoas where lower(nome) = 'rafael')
on conflict (id) do nothing;
insert into public.pessoas (id, nome, cor, ativo)
select 'p_mxz7960912dvxh', 'Karol', '1', '1'
where not exists (select 1 from public.pessoas where lower(nome) = 'karol')
on conflict (id) do nothing;

-- Quem é convidado pelo painel já entra liberado. Só o administrador consegue convidar.
create or replace function public.liberar_convidado() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.autorizados (user_id) values (new.id) on conflict do nothing;
  return new;
end $$;
drop trigger if exists liberar_convidado on auth.users;
create trigger liberar_convidado after insert or update of invited_at on auth.users
  for each row when (new.invited_at is not null) execute function public.liberar_convidado();
insert into public.autorizados (user_id) select id from auth.users where invited_at is not null on conflict do nothing;

create or replace function public.eu() returns text
language sql stable security definer set search_path = public as $$
  select pessoa_id from public.autorizados where user_id = auth.uid();
$$;

create or replace function public.vinculadas() returns text[]
language sql stable security definer set search_path = public as $$
  select case when public.autorizado()
    then array(select pessoa_id from public.autorizados where pessoa_id is not null)
    else array[]::text[] end;
$$;

create or replace function public.escolher_pessoa(p text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.autorizado() then
    raise exception 'Este usuário não está autorizado.';
  end if;
  if not exists (select 1 from public.pessoas where id = p) then
    raise exception 'Pessoa não encontrada.';
  end if;
  if exists (select 1 from public.autorizados where pessoa_id = p and user_id <> auth.uid()) then
    raise exception 'Essa pessoa já foi escolhida no outro login.';
  end if;
  update public.autorizados set pessoa_id = p where user_id = auth.uid() and pessoa_id is null;
end $$;

revoke all on function public.eu(), public.vinculadas(), public.escolher_pessoa(text) from public, anon;
grant execute on function public.eu(), public.vinculadas(), public.escolher_pessoa(text) to authenticated;

do $$
declare
  tabela text;
begin
  foreach tabela in array array['pessoas', 'rendas', 'despesas', 'pagamentos', 'planos', 'aportes'] loop
    execute format('alter table public.%I enable row level security', tabela);
    execute format('drop policy if exists somente_autorizados on public.%I', tabela);
    execute format('revoke all on public.%I from anon', tabela);
    execute format('grant select, insert, update, delete on public.%I to authenticated', tabela);
  end loop;
end $$;

-- Pessoas e ganhos são vistos pelos dois: a divisão proporcional precisa deles.
create policy somente_autorizados on public.rendas for all to authenticated
  using (public.autorizado()) with check (public.autorizado());

drop policy if exists ver on public.pessoas;
drop policy if exists criar on public.pessoas;
drop policy if exists alterar on public.pessoas;
drop policy if exists apagar on public.pessoas;
create policy ver on public.pessoas for select to authenticated using (public.autorizado());
create policy criar on public.pessoas for insert to authenticated with check (public.autorizado());
create policy alterar on public.pessoas for update to authenticated using (public.autorizado()) with check (public.autorizado());
create policy apagar on public.pessoas for delete to authenticated
  using (public.autorizado() and not (id = any (public.vinculadas())));

-- Gasto individual: só o dono. Gasto em conjunto: os dois.
create policy somente_autorizados on public.despesas for all to authenticated
  using (public.autorizado() and (tipo = 'conjunta' or "pessoaId" = public.eu()))
  with check (public.autorizado() and (tipo = 'conjunta' or "pessoaId" = public.eu()));

create policy somente_autorizados on public.pagamentos for all to authenticated
  using (public.autorizado() and exists (select 1 from public.despesas d where d.id = "despesaId"))
  with check (public.autorizado() and exists (select 1 from public.despesas d where d.id = "despesaId"));

-- Plano de uma pessoa só é privado.
create policy somente_autorizados on public.planos for all to authenticated
  using (public.autorizado() and (jsonb_array_length(participantes::jsonb) > 1 or participantes::jsonb ? public.eu()))
  with check (public.autorizado() and (jsonb_array_length(participantes::jsonb) > 1 or participantes::jsonb ? public.eu()));

create policy somente_autorizados on public.aportes for all to authenticated
  using (public.autorizado() and exists (select 1 from public.planos p where p.id = "planoId"))
  with check (public.autorizado() and exists (select 1 from public.planos p where p.id = "planoId"));

-- Grava todas as alterações de uma ação de uma vez: ou entra tudo, ou nada.
create or replace function public.aplicar(operacoes jsonb) returns void
language plpgsql security invoker set search_path = public as $$
declare
  op jsonb;
  tabela text;
  colunas text;
begin
  if not public.autorizado() then
    raise exception 'Este usuário não está autorizado.';
  end if;
  for op in select value from jsonb_array_elements(operacoes) loop
    tabela := op ->> 'colecao';
    if tabela is null or tabela not in ('pessoas', 'rendas', 'despesas', 'pagamentos', 'planos', 'aportes') then
      raise exception 'Operação inválida.';
    end if;
    select string_agg(quote_ident(column_name), ', ' order by ordinal_position) into colunas
      from information_schema.columns
      where table_schema = 'public' and table_name = tabela and column_name <> 'ordem';
    if op ->> 'tipo' = 'inserir' then
      execute format('insert into public.%I (%s) select %s from jsonb_populate_record(null::public.%I, $1)', tabela, colunas, colunas, tabela)
        using op -> 'linha';
    elsif op ->> 'tipo' = 'atualizar' then
      execute format('update public.%I set (%s) = (select %s from jsonb_populate_record(null::public.%I, $1)) where id = $1 ->> ''id''', tabela, colunas, colunas, tabela)
        using op -> 'linha';
    elsif op ->> 'tipo' = 'remover' then
      execute format('delete from public.%I where id = $1', tabela) using op ->> 'id';
    else
      raise exception 'Operação inválida.';
    end if;
  end loop;
end $$;
revoke all on function public.aplicar(jsonb) from public, anon;
grant execute on function public.aplicar(jsonb) to authenticated;

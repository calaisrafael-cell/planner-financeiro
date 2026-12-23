-- Planner financeiro: tabelas e travas de acesso.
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

do $$
declare
  tabela text;
begin
  foreach tabela in array array['pessoas', 'rendas', 'despesas', 'pagamentos', 'planos', 'aportes'] loop
    execute format('alter table public.%I enable row level security', tabela);
    execute format('drop policy if exists somente_autorizados on public.%I', tabela);
    execute format('create policy somente_autorizados on public.%I for all to authenticated using (public.autorizado()) with check (public.autorizado())', tabela);
    execute format('revoke all on public.%I from anon', tabela);
    execute format('grant select, insert, update, delete on public.%I to authenticated', tabela);
  end loop;
end $$;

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

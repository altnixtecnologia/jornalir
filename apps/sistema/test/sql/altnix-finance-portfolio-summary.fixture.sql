-- Fixture sintético mínimo (nenhum dado real). Só as colunas usadas pela função.
drop schema if exists auth cascade; create schema auth;
create function auth.role() returns text language sql stable as $$ select current_setting('test.role') $$;
do $$ begin
  if not exists (select 1 from pg_roles where rolname='anon') then create role anon; end if;
  if not exists (select 1 from pg_roles where rolname='authenticated') then create role authenticated; end if;
  if not exists (select 1 from pg_roles where rolname='service_role') then create role service_role; end if;
end $$;
drop table if exists receivable_receipts, receivables, commercial_contract_services, commercial_contract_packages, client_digital_export_permissions, clients cascade;
create table clients (id uuid primary key, status text not null);
create table client_digital_export_permissions (client_id uuid primary key references clients(id), enabled boolean not null);
create table receivables (id uuid primary key, client_id uuid not null references clients(id), original_amount numeric(12,2) not null,
  due_date date not null, status text not null, report_excluded_at timestamptz);
create table receivable_receipts (id uuid primary key, receivable_id uuid not null references receivables(id), amount numeric(12,2) not null,
  received_at date not null, reversed_at timestamptz);
create table commercial_contract_packages (id uuid primary key, client_id uuid not null references clients(id));
create table commercial_contract_services (id uuid primary key, package_id uuid not null references commercial_contract_packages(id));
create index on receivables (client_id); create index on receivable_receipts (receivable_id);

-- 200 clientes elegíveis, ids determinísticos. Padrão por i % 5:
--  0 vencido: título 100,00 vencido com recebimento 30,00 (saldo 70,00) + título 50,00 futuro
--  1 a vencer: título 50,00 em 2026-12-10
--  2 quitado: título 80,00 pago (recebimento 80,00 em 2026-11-10)
--  3 sem títulos
--  4 vencido com recebimento estornado: título 40,00 vencido, recebimento 40,00 estornado (saldo 40,00)
insert into clients select ('00000000-0000-4000-8000-' || lpad(i::text, 12, '0'))::uuid, 'active' from generate_series(1,200) i;
insert into client_digital_export_permissions select id, true from clients;
-- fora do escopo: inativo, exportação desabilitada e fora da allowlist
insert into clients values ('00000000-0000-4000-8000-000000000901','inactive'),('00000000-0000-4000-8000-000000000902','active'),('00000000-0000-4000-8000-000000000903','active');
insert into client_digital_export_permissions values ('00000000-0000-4000-8000-000000000901',true),('00000000-0000-4000-8000-000000000902',false),('00000000-0000-4000-8000-000000000903',true);
insert into receivables select (md5(random()::text||clock_timestamp()::text)::uuid), c, 9999.00, date '2026-01-01', 'open' from (values ('00000000-0000-4000-8000-000000000901'::uuid),('00000000-0000-4000-8000-000000000902'::uuid),('00000000-0000-4000-8000-000000000903'::uuid)) v(c);

create temp table seq as select i, ('00000000-0000-4000-8000-' || lpad(i::text, 12, '0'))::uuid cid from generate_series(1,200) i;
insert into receivables(id, client_id, original_amount, due_date, status) select (md5(random()::text||clock_timestamp()::text)::uuid), cid, 100.00, date '2026-11-01', 'partially_paid' from seq where i % 5 = 0;
insert into receivable_receipts select (md5(random()::text||clock_timestamp()::text)::uuid), r.id, 30.00, date '2026-11-20', null from receivables r join seq on seq.cid=r.client_id where seq.i % 5 = 0 and r.original_amount=100.00;
insert into receivables(id, client_id, original_amount, due_date, status) select (md5(random()::text||clock_timestamp()::text)::uuid), cid, 50.00, date '2026-12-05', 'open' from seq where i % 5 = 0;
insert into receivables(id, client_id, original_amount, due_date, status) select (md5(random()::text||clock_timestamp()::text)::uuid), cid, 50.00, date '2026-12-10', 'open' from seq where i % 5 = 1;
insert into receivables(id, client_id, original_amount, due_date, status) select (md5(random()::text||clock_timestamp()::text)::uuid), cid, 80.00, date '2026-10-10', 'paid' from seq where i % 5 = 2;
insert into receivable_receipts select (md5(random()::text||clock_timestamp()::text)::uuid), r.id, 80.00, date '2026-11-10', null from receivables r join seq on seq.cid=r.client_id where seq.i % 5 = 2;
insert into receivables(id, client_id, original_amount, due_date, status) select (md5(random()::text||clock_timestamp()::text)::uuid), cid, 40.00, date '2026-11-02', 'open' from seq where i % 5 = 4;
insert into receivable_receipts select (md5(random()::text||clock_timestamp()::text)::uuid), r.id, 40.00, date '2026-11-15', now() from receivables r join seq on seq.cid=r.client_id where seq.i % 5 = 4 and r.original_amount=40.00;
-- título de TESTE (classificado) em cliente 1: não pode entrar em nenhum total
insert into receivables values ((md5(random()::text||clock_timestamp()::text)::uuid), '00000000-0000-4000-8000-000000000001', 7777.00, date '2026-01-01', 'open', now());
-- título cancelado não entra
insert into receivables values ((md5(random()::text||clock_timestamp()::text)::uuid), '00000000-0000-4000-8000-000000000003', 5555.00, date '2026-01-01', 'cancelled', null);
-- contratos/serviços para o cliente 1
insert into commercial_contract_packages values ('00000000-0000-4000-8000-0000000000a1','00000000-0000-4000-8000-000000000001');
insert into commercial_contract_services values ((md5(random()::text||clock_timestamp()::text)::uuid),'00000000-0000-4000-8000-0000000000a1'),((md5(random()::text||clock_timestamp()::text)::uuid),'00000000-0000-4000-8000-0000000000a1');

create role anon; create role authenticated; create role service_role;
create table public.clients(id uuid primary key);
create table public.commercial_sales(id uuid primary key, client_id uuid, status text, commercial_condition text, amount numeric, installments_count int, items_snapshot jsonb);
create table public.commercial_contract_packages(id uuid primary key, commercial_sale_id uuid, client_id uuid, status text default 'draft');
create table public.commercial_contract_services(id uuid primary key, package_id uuid, service_channel text, starts_on date, ends_on date);
create table public.client_digital_export_permissions(client_id uuid primary key, enabled boolean);
create table public.receivables(id uuid primary key default gen_random_uuid(), commercial_sale_id uuid, client_id uuid, status text, installment_number int, original_amount numeric, due_date date, balance numeric);
create view public.receivables_with_balance as select * from public.receivables;
create table public.audit_events(id bigserial, user_id uuid, entity_type text, entity_id uuid, action text, metadata jsonb);

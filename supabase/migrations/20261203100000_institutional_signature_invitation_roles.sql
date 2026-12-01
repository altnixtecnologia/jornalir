-- Função dos participantes nos convites de assinatura INSTITUCIONAIS (03/12/2026). PREPARADA LOCALMENTE; NÃO aplicada
-- em produção.
--
-- Corrige a identificação por ordem de assinatura: cada convite passa a ter a função definida ANTES do aceite
-- (contratante ou testemunha). Aditiva e compatível: convites existentes (e os criados por código anterior) recebem o
-- padrão 'contratante', que é exatamente o tratamento atual. Não altera convites assinados, evidências nem documentos.
-- Os convites COMERCIAIS já têm a função em commercial_signature_participants.signer_role.

alter table public.contract_signature_invitations
  add column if not exists signer_role text not null default 'contratante';

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'contract_signature_invitations_signer_role_check'
      and conrelid = 'public.contract_signature_invitations'::regclass
  ) then
    alter table public.contract_signature_invitations
      add constraint contract_signature_invitations_signer_role_check
      check (signer_role in ('contratante', 'testemunha'));
  end if;
end;
$$;

comment on column public.contract_signature_invitations.signer_role is
  'Função do participante definida antes da assinatura (contratante/testemunha). Determina a vaga no bloco de assinaturas; nunca a ordem de assinatura.';

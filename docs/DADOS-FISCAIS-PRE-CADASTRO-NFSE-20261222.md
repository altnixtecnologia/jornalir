# Dados fiscais no cadastro, pré-cadastro e NFS-e (22/12/2026)

Branch `feat/dados-fiscais-nfse-20261222`, criada de `0b74d80e` (código em produção do Jornal IR Controle em 16/12). **Nada foi aplicado, enviado ou publicado.** Nenhuma nota fiscal foi emitida.

## 1. Layout (cadastro do cliente, `ClientForm`)
- **Contato:** telefone principal, secundário e WhatsApp (3 × 4 colunas); abaixo, **e-mail de contato e e-mail fiscal lado a lado** (6 + 6). E-mail fiscal vazio = o sistema usa o de contato (sem a chave "usar o mesmo e-mail").
- **Aba Fiscal:** **Situação do ICMS, Inscrição estadual e Inscrição municipal na mesma linha** (4 + 4 + 4; empilham em tela estreita pela grade `cadastro-grid` existente). Valem para pessoa física e jurídica (produtor rural, profissional liberal). Responsável e CPF do responsável continuam só na empresa. A IE nunca é desabilitada nem apagada ao trocar a classificação: **não contribuinte pode ter IE**; só **isento** (contribuinte isento de IE) recusa IE preenchida, com mensagem pedindo para limpar o campo (o sistema não apaga sozinho).
- Sem cards novos, sem caixas extras; mesma grade e mesmas classes do restante da ficha. A ficha (`/sistema/clientes/[id]`) mostra a situação do ICMS, IE e IM também da pessoa física quando preenchidas.
- Não foi possível conferir visualmente no navegador (exige sessão/Supabase); revisar na homologação.

## 2. Banco
Reaproveita as colunas **existentes** `icms_status`, `state_registration`, `municipal_registration`, `fiscal_email` (e `address_ibge_code`). Nenhuma coluna criada. `save_client` já gravava todas.

Migration `supabase/migrations/20261222100000_pre_registration_fiscal_data.sql` (rollback em `supabase/rollback/20261222100000_pre_registration_fiscal_data.rollback.sql`):
1. `clients_icms_status_values` aceita também `pendente_conferencia`. Valores atuais e todas as linhas existentes seguem válidos.
2. `client_pre_registration_clean` (recebimento/validação, usada por `submit_` e `approve_`): aceita `state_registration`, `municipal_registration`, `fiscal_email`, `icms_status`, `address_ibge_code`. Valida IE (2–20 alfanuméricos), IM (1–15, limite do XSD), e-mail (≤ 80, limite do XSD), IBGE (7 dígitos). **Isento com IE é recusado; não contribuinte com IE é aceito** (a classificação nunca apaga IE).
3. `approve_client_pre_registration` (conferência/aprovação): grava no cadastro definitivo com `coalesce` (o que a conferência não informa **preserva** o dado atual; nada é apagado). Resultado final: **contribuinte exige IE** (ou marcar "pendente de conferência"). Auditoria registra `fiscal_data_informed` e a situação final.
4. `submit_client_pre_registration` não muda. O cliente pode enviar contribuinte sem IE (pode não saber); a equipe decide na conferência.

Classificação: `contribuinte` · `isento` (contribuinte isento de IE) · `nao_contribuinte` · `pendente_conferencia` (equipe ainda vai classificar).

Rollback: restaura as duas funções (definições de `20261215130000`); a restrição só volta ao conjunto de 3 valores se nenhuma linha usar `pendente_conferencia` (senão mantém ampliada e avisa). Não apaga dado.

## 3. NFS-e — auditoria do tomador (cadastro mestre → snapshot → rascunho → DPS)
Já funcionava e foi **confirmado por teste**:
- `buildTomadorSnapshotFromClient` copia IE, IM, IBGE, CPF/CNPJ, razão social (PJ nunca usa fantasia), endereço; **e-mail = `fiscalEmail || email`**; `icmsStatus` nunca entra.
- Snapshot é independente: alterar o cadastro depois não muda rascunho nem nota já gerada (histórico preservado; a política de edição do rascunho existente compara com o snapshot anterior).
- Leiaute nacional (`TCInfoPessoa`, XSD 1.01): CNPJ/CPF/NIF, CAEPF, **IM**, xNome, end, fone, email. **Não existe inscrição estadual**: ela fica no cadastro/snapshot, nunca na DPS. O endereço do tomador segue fora da DPS (decisão anterior).
Ajustado:
- **Bug evitado:** cadastro de pessoa física descartava IE, IM e ICMS ao salvar (`ClientService.normalizeFields`). Agora valem para PF e PJ.
- IM do tomador vai para a DPS **sem pontuação** (`1.000-546` → `1000546`).
- Validação do rascunho (`validateNfseDraft`, usada também antes da transmissão): bloqueia IM > 15 e e-mail > 80 (o XSD recusaria); código IBGE do município do tomador ausente/inválido vira **aviso de pendência** (o rascunho e o cadastro salvam normalmente) e **não bloqueia a transmissão**: no leiaute usado (XSD `TCInfoPessoa`) o endereço do tomador (`toma/end`) é opcional e a DPS atual não o emite; o `cMun` só é obrigatório dentro de `end/endNac`. A regra fica numa chave única, `NFSE_TOMADOR_IBGE_REQUIRED_BY_LAYOUT` (`dps-builder.ts`, hoje `false`): se um dia a DPS passar a emitir o endereço, basta virar `true` e a transmissão passa a bloquear IBGE ausente, malformado ou de outra UF (`requireTomadorIbge`, coberto por teste de `validateNfseDraft`).
- **Preenchimento automático do IBGE (ninguém digita):** (1) pela consulta de CEP já existente (ViaCEP), no cadastro, no pré-cadastro público e na conferência; (2) quando o CEP não traz o código (CEP genérico, sem CEP ou cidade digitada), pelo **nome do município + UF** na rota interna `/api/localidades/municipio-ibge`, que consulta o catálogo oficial do IBGE (cache de 7 dias no servidor, só leitura, sem banco nem dado pessoal) e só devolve o código quando há **um único** município exato (sem acento/caixa); nome ambíguo ou inexistente devolve nada. Usado no cadastro do cliente e na conferência do pré-cadastro; o formulário público do cliente usa só o CEP (a equipe completa na conferência). Falha do IBGE nunca bloqueia salvar.
- Camadas conferidas: tela (ClientForm, formulário público, conferência, rascunho com aviso), serviço (`ClientService`, `validateNfseDraft`, `TransmissionService`) e banco (`client_pre_registration_clean`, `approve_client_pre_registration`, CHECKs de `clients`).

## 4. Homologação (local, banco descartável PostgreSQL 16; nada em produção)
- `tests/precadastro/p-01..p-02` (base) + migration + **`p-04-dados-fiscais.sql`: 29 cenários OK, 0 falhas** — PF e PJ enviam, são conferidas e aprovadas; contribuinte com IE/IM; isento com IE recusado; não contribuinte com IE aceito, aprovado e mantido; contribuinte sem IE: aprovação recusada e cadastro não ativado, depois aprova como pendente de conferência; validações de formato; dados fiscais já existentes preservados; pré-cadastro antigo (sem chaves fiscais) segue válido; auditoria. Rollback (com e sem linha `pendente_conferencia`) e nova aplicação testados em 22/12 após os ajustes.
- `tests/precadastro/e2e-fiscal-nfse.mts`: cadastros aprovados no banco → repositório real (cliente Supabase simulado) → snapshot → validação do rascunho → DPS: 6 cadastros (PF, PJ contribuinte, isento, não contribuinte com IE, preservado, sem dados fiscais) geraram rascunho válido e DPS coerente (e-mail fiscal priorizado, IM normalizada, IE fora da DPS).
- Testes automatizados: `packages/core` 290/290 (inclui `fiscal-data-nfse.test.ts`, que cobre o bloqueio condicionado ao leiaute, e um teste de transmissão autorizada sem IBGE; fixtures de transmissão ganharam `ibgeCode`); `apps/sistema` 1356/1362 passam — as 4 falhas e 2 ignorados são os mesmos de antes (recebíveis, `window.confirm`, confirm-dialog, `usuarios-modal-cadastro-compacto`), sem relação com esta mudança; `pre-registration-fiscal.test.ts` (7, inclui a resolução município+UF) passa. `tsc --noEmit` limpo.

## 5. Como repetir
```
# banco vazio
psql -v ON_ERROR_STOP=1 -f tests/precadastro/p-01-schema-descartavel.sql -f tests/precadastro/p-02-cenarios.sql
psql -v ON_ERROR_STOP=1 -f supabase/migrations/20261222100000_pre_registration_fiscal_data.sql
psql -f tests/precadastro/p-04-dados-fiscais.sql        # termina com 27 cenários, 0 falhas
```

## 6. Publicação (NÃO executada)
Migration **antes** do deploy (a UI nova envia `pendente_conferencia`, recusado pela restrição antiga). Ordem: migration `20261222100000` (via `sb-sql`, projeto Jornal IR) → deploy prebuilt do `jornalir-sistema` → teste de fumaça → promote. Rollback: `vercel promote` do deploy anterior; a migration pode permanecer (aditiva) ou reverter com o arquivo de rollback. A mudança de UI **depende** da migration para "Pendente de conferência"; sem ela os demais campos seguem funcionando.
Pendências do dono: autorização para aplicar a migration, push e publicação; revisão visual da ficha e do pré-cadastro; **Cadastros antigos sem IBGE:** listados em 22/12 (somente leitura, nada alterado): 8 de 8 clientes, sendo 7 ativos com cidade/UF (5 com CEP) e 1 inativo sem endereço; nenhum tem NFS-e emitida. Como o IBGE não bloqueia a nota, não há urgência; ao abrir e salvar cada ficha, o código é preenchido sozinho. Nenhuma atualização em massa foi feita. Consulta de conferência (somente leitura): `select id, status, address_city, address_state from public.clients where nullif(btrim(address_ibge_code),'') is null order by status;`

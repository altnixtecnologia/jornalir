import { randomUUID } from "node:crypto";
import { buildDpsId, isTransmissionEnvironmentAllowed, isValidDpsSeriesFormat, type NfseCertificateInfo, type NfseDraft, type NfseIssuedNote, type NfseTransmissionAttempt } from "@ir/types";
import { NFSE_TOMADOR_IBGE_REQUIRED_BY_LAYOUT, buildDpsXml, extractEmbeddedDpsIdentity, extractNfseNumberAndIssuedAt, extractPrestadorCnpj, parseAuthorizationResponse, parseRejectionResponse, validateDpsXmlStructure } from "./dps-builder";
import { signDpsXml } from "./signature";
import { validateDpsAgainstOfficialXsd } from "./xsd-validator";
import { checkHomologationReadiness } from "./readiness";
import type { DraftRepository } from "./draft-repository";
import type { IssuerConfigRepository } from "./issuer-config-repository";
import type { DpsSequenceRepository } from "./dps-sequence-repository";
import type { IssuedNoteRepository } from "./issued-note-repository";
import type { TransmissionAttemptRepository } from "./transmission-attempt-repository";
import { FetchNationalNfseProvider, RealTransmissionNotReadyError, type NationalNfseProvider } from "./national-nfse-provider";
import { validateNfseDraft } from "./draft-service";

/** O que o fluxo de transmissão precisa do certificado — `CertificateService`
 * (certificate-service.ts) satisfaz esta forma estruturalmente; testes usam
 * um dublê mais simples, sem precisar de um `CertificateRepository` real. */
export interface CertificateMaterialProvider {
  getActiveInfo(issuerConfigId: string): Promise<NfseCertificateInfo | null>;
  getActiveSigningMaterial(issuerConfigId: string): Promise<{ privateKeyPem: string; certificatePem: string } | null>;
}

export class TransmissionPermissionError extends Error {}
export class TransmissionValidationError extends Error {
  constructor(public readonly missingFields: string[]) {
    super(`Rascunho não está pronto para transmissão: ${missingFields.join("; ")}`);
  }
}
export class CertificateNotConfiguredError extends Error {
  constructor() {
    super("Certificado não configurado — transmissão bloqueada.");
  }
}
export class TransmissionEnvironmentBlockedError extends Error {}
export class AlreadyIssuedError extends Error {
  constructor(draftId: string) {
    super(`Este rascunho já tem uma NFS-e emitida (draft ${draftId}) — nunca duas autorizadas a partir do mesmo rascunho.`);
  }
}
/** Item 5, Lote 2, Tarefa 4 — nunca permite retransmitir sem antes consultar o resultado real da tentativa anterior. */
export class UnresolvedUncertainAttemptError extends Error {
  constructor(draftId: string) {
    super(
      `O rascunho ${draftId} tem uma tentativa de transmissão anterior com resultado DESCONHECIDO (falha de rede/timeout após o envio). ` +
        `Consulte a DPS/NFS-e pela identificação antes de transmitir de novo — nunca gere uma nova DPS sem confirmar se a anterior já foi autorizada.`,
    );
  }
}

export interface TransmitDraftInput {
  draftId: string;
  isAdminOrOwner: boolean;
  actorProfileId?: string;
}

export interface TransmitDraftResult {
  outcome: "authorized" | "rejected" | "uncertain";
  issuedNote?: NfseIssuedNote;
  attempt: NfseTransmissionAttempt;
  rejection?: { code: string; message: string };
}

/**
 * Orquestra o fluxo completo de transmissão (Parte 2A, item 9 → Parte
 * 2B): rascunho -> validação -> reservar DPS -> montar XML -> validar
 * estruturalmente -> assinar -> transmitir -> interpretar resposta ->
 * registrar -> (se autorizada) criar nota emitida. Nunca transforma
 * rejeição em nota emitida; nunca retransmite automaticamente em caso
 * de falha de rede/timeout (devolve "uncertain").
 *
 * AJUSTE (Parte 2B): o algoritmo de assinatura NÃO é mais escolhido
 * pelo usuário (ver signature.ts — perfil oficial fixo, confirmado).
 * O certificado agora vem de `CertificateService` (PFX validado +
 * armazenado criptografado), nunca de variável de ambiente. A guarda
 * central de prontidão (validação XSD real + checklist completo pra
 * UI) é `checkReadiness()`, abaixo — separada de `transmit()` de
 * propósito (ver nota no corpo do método).
 */
export class TransmissionService {
  constructor(
    private readonly drafts: DraftRepository,
    private readonly issuerConfigs: IssuerConfigRepository,
    private readonly dpsSequences: DpsSequenceRepository,
    private readonly issuedNotes: IssuedNoteRepository,
    private readonly attempts: TransmissionAttemptRepository,
    private readonly provider: NationalNfseProvider,
    private readonly certificates: CertificateMaterialProvider,
  ) {}

  async transmit(input: TransmitDraftInput): Promise<TransmitDraftResult> {
    // 1) confirmar owner/admin
    if (!input.isAdminOrOwner) throw new TransmissionPermissionError("Sem permissão para transmitir NFS-e — só owner/admin.");

    // Bloqueio de release ANTES de reservar numero de DPS, gravar tentativa
    // "pending" ou tocar qualquer dado fiscal. A composicao oficial ainda
    // injeta FetchNationalNfseProvider (incondicionalmente bloqueado).
    // Antes, o bloqueio acontecia DEPOIS da reserva e do insert "pending":
    // nenhum envio ocorria, mas o rascunho ficava falsamente pendente,
    // exigindo conciliacao de uma transmissao que nunca aconteceu.
    //
    // Os providers de testes (fake/MockAgent) nao usam esta implementacao,
    // portanto continuam exercitando o fluxo completo e a idempotencia real.
    if (this.provider instanceof FetchNationalNfseProvider) {
      throw new RealTransmissionNotReadyError();
    }

    // 2) carregar rascunho
    const draft = await this.drafts.getById(input.draftId);
    if (!draft) throw new Error(`Rascunho não encontrado: ${input.draftId}`);

    // Idempotência — checagem rápida (a proteção real é a constraint
    // UNIQUE em nfse_issued_notes.draft_id, ver catch mais abaixo).
    const existingIssued = await this.issuedNotes.getByDraftId(draft.id);
    if (existingIssued) throw new AlreadyIssuedError(draft.id);

    // Nunca retransmite sem antes consultar o resultado real de uma
    // tentativa anterior "uncertain" OU "pending" (auditoria estrutural,
    // 26/10/2026, item 1 — "o servidor pode cair DEPOIS de a SEFIN
    // receber a DPS e ANTES de qualquer linha ser gravada"). "pending"
    // só existe sem nunca virar "authorized"/"rejected"/"uncertain"
    // quando o processo morreu entre reservar a DPS e interpretar a
    // resposta — exatamente o cenário descoberto nesta auditoria; tratar
    // igual a "uncertain" é a única opção segura (nunca sabemos se a
    // SEFIN já recebeu/autorizou essa DPS). A tentativa mais recente é
    // sempre a primeira de listByDraftId (ordenado por created_at desc).
    const previousAttempts = await this.attempts.listByDraftId(draft.id);
    if (previousAttempts[0]?.status === "uncertain" || previousAttempts[0]?.status === "pending") {
      throw new UnresolvedUncertainAttemptError(draft.id);
    }

    // Mutex curto contra duas transmissões concorrentes do MESMO
    // rascunho (ex.: duplo clique, duas abas) — sem isso, as duas
    // poderiam reservar números de DPS distintos e ser autorizadas
    // nacionalmente ANTES de a constraint local (draft_id único em
    // nfse_issued_notes) rejeitar a segunda inserção. Liberado no
    // finally mais abaixo, sempre, com sucesso ou erro.
    await this.drafts.claimForTransmission(draft.id);
    try {
      // O primeiro GET ocorreu ANTES do lock e pode estar obsoleto:
      // uma edicao do tomador ou do valor pode ter sido concluida
      // enquanto esta chamada aguardava o mutex no PostgreSQL.
      const lockedDraft = await this.drafts.getById(draft.id);
      if (!lockedDraft) throw new Error(`Rascunho nao encontrado apos lock: ${draft.id}`);
      if (lockedDraft.status !== "draft") {
        throw new TransmissionValidationError(["Rascunho nao esta mais em estado editavel"]);
      }
      if (await this.issuedNotes.getByDraftId(lockedDraft.id)) {
        throw new AlreadyIssuedError(lockedDraft.id);
      }
      const attemptsUnderLock = await this.attempts.listByDraftId(lockedDraft.id);
      if (attemptsUnderLock[0]?.status === "pending" || attemptsUnderLock[0]?.status === "uncertain") {
        throw new UnresolvedUncertainAttemptError(lockedDraft.id);
      }
      return await this.transmitClaimed(lockedDraft);
    } finally {
      await this.drafts.releaseTransmissionClaim(draft.id);
    }
  }

  private async transmitClaimed(draft: NfseDraft): Promise<TransmitDraftResult> {
    // 4) carregar configuração fiscal
    const issuerConfig = await this.issuerConfigs.getCurrent();

    // 3) validar rascunho (usa a configuração já carregada)
    const validation = validateNfseDraft({
      clientId: draft.clientId,
      tomadorKind: draft.tomador.kind,
      tomadorName: draft.tomador.name,
      tomadorCpf: draft.tomador.cpf,
      tomadorCnpj: draft.tomador.cnpj,
      tomadorCity: draft.tomador.city,
      tomadorState: draft.tomador.state,
      tomadorIbgeCode: draft.tomador.ibgeCode ?? "",
      // IBGE do tomador só bloqueia quando o leiaute em uso o exige (hoje não: o endereço do tomador não vai na DPS).
      requireTomadorIbge: NFSE_TOMADOR_IBGE_REQUIRED_BY_LAYOUT,
      tomadorMunicipalRegistration: draft.tomador.municipalRegistration,
      tomadorEmail: draft.tomador.email,
      serviceProfileId: draft.serviceProfileId,
      cTribNac: draft.fiscal.cTribNac,
      competencyDate: draft.competencyDate,
      serviceValue: draft.serviceValue,
      serviceDescription: draft.serviceDescription,
      issuerConfigured: Boolean(issuerConfig),
    });
    if (!issuerConfig) throw new TransmissionValidationError(["Configuração fiscal do prestador"]);
    if (!validation.readyForFutureTransmission) throw new TransmissionValidationError(validation.missingFields);

    // 5) confirmar homologação — Parte 2A SEMPRE homologação,
    // independente do que estiver salvo na configuração (item 18).
    const environment = "homologation" as const;
    if (!isTransmissionEnvironmentAllowed(environment)) {
      throw new TransmissionEnvironmentBlockedError("Transmissão em produção está bloqueada nesta fase.");
    }

    // Série precisa estar válida ANTES de reservar um número — nunca
    // desperdiça um número de sequência por uma configuração incompleta.
    if (!issuerConfig.dpsSeries) throw new TransmissionValidationError(["Série da DPS (configuração do prestador)"]);
    if (!isValidDpsSeriesFormat(issuerConfig.dpsSeries)) {
      throw new TransmissionValidationError(["Série da DPS em formato inválido (1 a 5 dígitos numéricos)"]);
    }

    // 6) confirmar certificado (só presença/metadata aqui — a chave
    // privada só é decifrada mais tarde, imediatamente antes de assinar).
    const certificateInfo = await this.certificates.getActiveInfo(issuerConfig.id);
    if (!certificateInfo) throw new CertificateNotConfiguredError();

    // 7) reservar DPS (atômico — ver reserve_next_dps_number)
    const dpsSeries = issuerConfig.dpsSeries;
    const dpsNumber = await this.dpsSequences.reserveNext({
      issuerConfigId: issuerConfig.id,
      environment,
      series: dpsSeries,
    });
    const dpsId = buildDpsId({
      ibgeCode: issuerConfig.ibgeCode,
      federalInscriptionType: "cnpj",
      federalInscription: issuerConfig.cnpj,
      series: dpsSeries,
      number: dpsNumber,
    });

    // 8) montar XML
    const xml = buildDpsXml({
      issuer: issuerConfig,
      tomador: draft.tomador,
      fiscal: draft.fiscal,
      competencyDate: draft.competencyDate,
      serviceValue: draft.serviceValue,
      serviceDescription: draft.serviceDescription,
      fiscalObservation: draft.fiscalObservation,
      purchaseOrderNumber: draft.purchaseOrderNumber,
      environment,
      dpsSeries,
      dpsNumber,
    });

    // 7) validar estruturalmente (mínima — ver validateDpsXmlStructure)
    const structuralCheck = validateDpsXmlStructure(xml);
    if (!structuralCheck.structurallyValid) {
      throw new TransmissionValidationError(structuralCheck.issues);
    }

    // Certificado JÁ confirmado presente (passo 6) — SÓ AGORA decifra a chave privada (nunca antes).
    const keyMaterial = await this.certificates.getActiveSigningMaterial(issuerConfig.id);
    if (!keyMaterial) throw new CertificateNotConfiguredError();

    // 13) assinar — perfil oficial fixo (NFSE_DPS_SIGNATURE_PROFILE em signature.ts).
    const signed = signDpsXml({
      xml,
      privateKeyPem: keyMaterial.privateKeyPem,
      certificatePem: keyMaterial.certificatePem,
    });

    // VALIDAÇÃO XSD REAL NO CAMINHO OBRIGATÓRIO (auditoria estrutural,
    // 26/10/2026, item 2): até aqui, a validação XSD oficial
    // (`validateDpsAgainstOfficialXsd`) só era exposta via
    // `checkReadiness()` — um diagnóstico VISUAL pra UI, nunca chamado
    // de dentro de `transmit()`. Isso significava que, tecnicamente,
    // nada IMPEDIA uma DPS estruturalmente inválida (mas que passasse
    // pela checagem mínima de `validateDpsXmlStructure`) de chegar a
    // `this.provider.transmitDps()`. Corrigido: valida o XML ASSINADO
    // (o que de fato seria transmitido) contra o XSD oficial AQUI,
    // sempre, antes de qualquer chamada externa — nunca contornável.
    // `RealTransmissionNotReadyError` continua bloqueando de forma
    // independente mesmo que esta validação passe; esta é uma camada
    // adicional, nunca uma substituição daquela.
    const xsdResult = await validateDpsAgainstOfficialXsd(signed.signedXml);
    if (!xsdResult.valid) {
      throw new TransmissionValidationError(xsdResult.errors.length > 0 ? xsdResult.errors : ["XML da DPS não passou na validação XSD oficial."]);
    }

    // 14) transmitir
    const requestReference = randomUUID();

    // RASTREAMENTO DURÁVEL ANTES DA TRANSMISSÃO (auditoria estrutural,
    // 26/10/2026, item 1 — CRÍTICO): grava "pending" com dpsSeries/
    // dpsNumber/requestReference já conhecidos ANTES de chamar a SEFIN.
    // Sem isto, um processo que morre depois de a SEFIN receber (e
    // possivelmente autorizar) a DPS, mas antes de qualquer linha ser
    // gravada, deixaria o sistema sem NENHUM registro dessa tentativa —
    // uma próxima transmissão do mesmo rascunho reservaria OUTRO número
    // de DPS e poderia gerar um duplicado fiscal real, sem o sistema
    // nunca saber do primeiro envio. Com o "pending" gravado primeiro,
    // mesmo a pior falha (processo morto entre a chamada de rede e a
    // gravação do resultado) deixa um rastro: `previousAttempts[0]?.status
    // === "pending"` (acima) bloqueia qualquer nova transmissão
    // automática do mesmo rascunho até consulta manual — nunca
    // retransmissão indevida.
    await this.attempts.create({
      draftId: draft.id,
      dpsId,
      // Auditoria funcional (26/10/2026): o XML ASSINADO exato também precisa ser
      // durável aqui — uma regularização manual posterior (resolvePendingAttemptWithAccessKey)
      // nunca pode remontar/re-assinar a DPS do zero (dhEmi/assinatura diferentes do que
      // foi de fato transmitido quebrariam o vínculo fiel com a DPS original).
      signedDpsXml: signed.signedXml,
      dpsSeries,
      dpsNumber,
      environment,
      status: "pending",
      requestReference,
      responseSummary: "Transmissão em andamento — DPS assinada e enviada à SEFIN Nacional, aguardando resposta.",
    });

    let envelope;
    try {
      envelope = await this.provider.transmitDps(signed.signedXml, environment);
    } catch (error) {
      // Transmissão real bloqueada de propósito (ajuste de segurança,
      // item 7) — nunca trata isso como "resultado incerto"; propaga
      // como bloqueio explícito, nunca registra tentativa alguma.
      if (error instanceof RealTransmissionNotReadyError) throw error;
      // Falha de rede/timeout DEPOIS do envio — nunca retransmite
      // automaticamente (item 11/12). Registra "uncertain" e devolve
      // pro chamador decidir (consultar a DPS antes de qualquer nova
      // tentativa).
      const attempt = await this.attempts.create({
        draftId: draft.id,
        dpsId,
        dpsSeries,
        dpsNumber,
        environment,
        status: "uncertain",
        requestReference,
        responseSummary: "Falha de rede/timeout após o envio — resultado desconhecido. Consulte a DPS pela identificação antes de qualquer nova tentativa; nunca gere outra DPS automaticamente.",
      });
      return { outcome: "uncertain", attempt };
    }

    // 15) Uma resposta sem resultado inequivoco e INCERTA, nao uma
    // rejeicao. Nunca gerar outra DPS por falta de campos num retorno
    // que pode corresponder a uma NFS-e ja autorizada.
    const authorization = parseAuthorizationResponse(envelope);
    if (
      (envelope.status !== "authorized" && envelope.status !== "rejected") ||
      (envelope.status === "authorized" && !authorization) ||
      (envelope.status === "rejected" && (!envelope.rejection?.code || !envelope.rejection?.message))
    ) {
      const attempt = await this.attempts.create({
        draftId: draft.id,
        dpsId,
        dpsSeries,
        dpsNumber,
        environment,
        status: "uncertain",
        requestReference,
        responseSummary: "Resposta da SEFIN incompleta ou ambigua. Consulte a DPS pela identificacao antes de qualquer nova tentativa.",
      });
      return { outcome: "uncertain", attempt };
    }
    if (authorization) {
      // 17) AUTORIZADA — cria registro fiscal emitido.
      let issuedNote: NfseIssuedNote;
      try {
        issuedNote = await this.issuedNotes.create({
          draftId: draft.id,
          issuerConfigId: issuerConfig.id,
          clientId: draft.clientId,
          environment,
          dpsSeries,
          dpsNumber,
          dpsId,
          accessKey: authorization.accessKey,
          nfseNumber: authorization.nfseNumber,
          issuedAt: authorization.issuedAt,
          competencyDate: draft.competencyDate,
          serviceValue: draft.serviceValue,
          signedDpsXml: signed.signedXml,
          nfseXml: authorization.nfseXml,
        });
      } catch (error) {
        // Proteção real de idempotência: a constraint UNIQUE em
        // nfse_issued_notes.draft_id rejeita uma segunda linha mesmo
        // se duas transmissões concorrentes chegarem até aqui.
        if (error instanceof Error && error.message.toLowerCase().includes("draft_id")) {
          throw new AlreadyIssuedError(draft.id);
        }
        // A SEFIN autorizou, mas a persistencia local falhou. NUNCA
        // devolver como rejeitada nem permitir novo envio: o pending
        // duravel ja existe e a DPS precisa ser conciliada.
        const attempt = await this.attempts.create({
          draftId: draft.id,
          dpsId,
          dpsSeries,
          dpsNumber,
          environment,
          status: "uncertain",
          requestReference,
          responseSummary: "SEFIN indicou autorizacao, mas falhou a persistencia local. Consultar a chave/DPS e conciliar sem retransmitir.",
        });
        return { outcome: "uncertain", attempt };
      }

      const attempt = await this.attempts.create({
        draftId: draft.id,
        dpsId,
        dpsSeries,
        dpsNumber,
        environment,
        status: "authorized",
        requestReference,
        responseSummary: `Autorizada — NFS-e ${authorization.nfseNumber}.`,
        issuedNoteId: issuedNote.id,
      });

      return { outcome: "authorized", issuedNote, attempt };
    }

    // 18) REJEITADA — mantém rascunho como rascunho, nunca cria nota.
    const rejection = parseRejectionResponse(envelope) ?? { code: "UNKNOWN", message: "Rejeitada sem detalhe." };
    const attempt = await this.attempts.create({
      draftId: draft.id,
      dpsId,
      dpsSeries,
      dpsNumber,
      environment,
      status: "rejected",
      requestReference,
      rejectionCode: rejection.code,
      rejectionMessage: rejection.message,
    });

    return { outcome: "rejected", attempt, rejection };
  }

  /** Consulta a DPS pelo identificador (item 11/15) — obrigatório antes
   * de qualquer nova tentativa depois de um resultado "uncertain". */
  consultDps(dpsId: string, environment: "homologation" | "production" = "homologation"): Promise<string | null> {
    return this.provider.getDpsById(dpsId, environment);
  }

  /** Consulta a NFS-e pela chave de acesso (item 15). */
  consultNfseByAccessKey(accessKey: string, environment: "homologation" | "production" = "homologation"): Promise<string> {
    return this.provider.getNfseByAccessKey(accessKey, environment);
  }

  /**
   * Consulta de RECONCILIAÇÃO (auditoria estrutural, 26/10/2026, Bloco
   * 1, item 3 — "implementar ou verificar consulta de reconciliação,
   * sem retransmissão automática") pra uma tentativa "pending"/
   * "uncertain" presa (processo morto no meio, timeout, etc.).
   *
   * NUNCA transmite nada: só consulta `GET /dps/{id}` (via
   * `consultDps`, usando o `dpsId` gravado como snapshot na própria
   * tentativa — nunca reconstruído da configuração atual) e devolve o
   * resultado bruto pro chamador decidir.
   *
   * LIMITAÇÃO HONESTA, documentada também em sefin-nacional-client.ts:
   * o formato exato do corpo de `GET /dps/{id}` não está confirmado
   * contra uma fonte oficial com certificado real — por isso este
   * método NUNCA tenta interpretar/parsear esse corpo pra decidir
   * sozinho que a tentativa foi autorizada ou rejeitada (isso seria
   * inventar um contrato não confirmado). Ele só informa SE a DPS foi
   * encontrada (`found`) e devolve o corpo bruto (`rawBody`) — a
   * resolução definitiva da tentativa (gravar "authorized"/"rejected")
   * continua exigindo, no mínimo, decisão humana informada por esse
   * resultado, nunca uma automação que adivinha o formato.
   */
  async reconcilePendingAttempt(draftId: string): Promise<{
    hasUnresolvedAttempt: boolean;
    attempt?: NfseTransmissionAttempt;
    found?: boolean;
    rawBody?: string | null;
  }> {
    const previousAttempts = await this.attempts.listByDraftId(draftId);
    const latest = previousAttempts[0];
    if (!latest || (latest.status !== "pending" && latest.status !== "uncertain")) {
      return { hasUnresolvedAttempt: false };
    }
    if (!latest.dpsId) {
      // Tentativas gravadas antes desta auditoria (26/10/2026) podem não ter dpsId —
      // nunca reconstrói a partir da configuração atual (pode ter mudado); falha honesta.
      return { hasUnresolvedAttempt: true, attempt: latest, found: undefined, rawBody: null };
    }
    const environment = latest.environment === "production" ? "production" : "homologation";
    const rawBody = await this.consultDps(latest.dpsId, environment);
    return { hasUnresolvedAttempt: true, attempt: latest, found: rawBody !== null, rawBody };
  }

  /**
   * COMPLEMENTO à reconciliação (auditoria funcional, 26/10/2026):
   * `reconcilePendingAttempt()` só CONSULTA — nunca regulariza nada,
   * de propósito, porque o formato exato do corpo de `GET /dps/{id}`
   * não está confirmado oficialmente (ver sefin-nacional-client.ts).
   * Este método completa o registro fiscal de uma tentativa
   * "pending"/"uncertain" de forma PERSISTENTE, mas só quando a chave
   * de acesso real já foi confirmada por um canal humano/fora de banda
   * (ex.: lendo o corpo bruto devolvido por `reconcilePendingAttempt`,
   * ou o portal da SEFIN) — NUNCA tenta adivinhar/parsear
   * automaticamente essa chave. A partir da chave já confirmada, usa
   * o caminho JÁ TESTADO e confiável (`getNfseByAccessKey`, que
   * decodifica `nfseXmlGZipB64` com nomes de campo confirmados) pra
   * buscar o XML real e completar o registro com a MESMA lógica de
   * `transmitClaimed()` — idempotência via `AlreadyIssuedError`
   * (checada ANTES de qualquer chamada externa) + backstop da
   * constraint UNIQUE, vínculo fiel com a DPS original (usa o
   * `signedDpsXml`/`dpsId` gravados na própria tentativa, nunca
   * remontados), e trilha de auditoria (nova linha "authorized",
   * nunca edita a "pending").
   */
  async resolvePendingAttemptWithAccessKey(input: { draftId: string; accessKey: string; isAdminOrOwner: boolean }): Promise<TransmitDraftResult> {
    // AUTORIZAÇÃO SERVER-SIDE (verificação funcional, 26/10/2026) — mesmo gate de
    // transmit(), SEMPRE a primeira checagem: regularizar um registro fiscal é tão
    // sensível quanto transmitir uma DPS nova, nunca pode ficar sem essa guarda.
    if (!input.isAdminOrOwner) throw new TransmissionPermissionError("Sem permissão para regularizar NFS-e — só owner/admin.");

    // Idempotência — ANTES de qualquer chamada externa, mesmo princípio de transmitClaimed().
    const existingIssued = await this.issuedNotes.getByDraftId(input.draftId);
    if (existingIssued) throw new AlreadyIssuedError(input.draftId);

    const previousAttempts = await this.attempts.listByDraftId(input.draftId);
    const latest = previousAttempts[0];
    if (!latest || (latest.status !== "pending" && latest.status !== "uncertain")) {
      throw new Error(`Rascunho ${input.draftId} não tem tentativa "pending"/"uncertain" para regularizar.`);
    }
    if (!latest.dpsId || !latest.signedDpsXml || !latest.dpsSeries || latest.dpsNumber === undefined) {
      // CONFIRMAÇÃO OFICIAL AINDA NÃO REALIZÁVEL COM SEGURANÇA (verificação funcional,
      // 26/10/2026): sem dpsId/signedDpsXml gravados, não há como confirmar o vínculo
      // com a DPS original sem remontá-la (o que mudaria dhEmi/assinatura). A tentativa
      // CONTINUA "pending"/"uncertain" — esta função nunca grava nada nesse caso,
      // nunca regulariza automaticamente, bloqueio deliberado e permanente até que
      // uma via de recuperação mais forte exista (fora do escopo desta verificação).
      throw new Error(
        `A tentativa mais recente do rascunho ${input.draftId} não tem dpsId/signedDpsXml/série/número gravados (tentativa anterior à auditoria de 26/10/2026) — ` +
          "não é possível regularizar com segurança sem remontar a DPS, o que quebraria o vínculo fiel com o que foi de fato transmitido. A tentativa permanece pendente.",
      );
    }

    const draft = await this.drafts.getById(input.draftId);
    if (!draft) throw new Error(`Rascunho não encontrado: ${input.draftId}`);
    const issuerConfig = await this.issuerConfigs.getCurrent();
    if (!issuerConfig) throw new TransmissionValidationError(["Configuração fiscal do prestador"]);

    const nfseXml = await this.provider.getNfseByAccessKey(input.accessKey, latest.environment);

    // VALIDAÇÃO DA RESPOSTA OFICIAL (verificação funcional, 26/10/2026 — "confirme que
    // uma chave informada manualmente não permite autorizar qualquer nota"): confirmar
    // o MESMO CNPJ não é suficiente — duas DPS reais do MESMO prestador têm `Id`s
    // diferentes (série+número nunca se repetem, ver reserve_next_dps_number). Sem
    // conferir o `Id` da DPS embutida na NFS-e encontrada contra o `dpsId` gravado na
    // PRÓPRIA tentativa que está sendo regularizada, a chave de acesso de QUALQUER
    // outra nota autorizada do mesmo prestador seria aceita por engano. Qualquer
    // divergência (prestador, Id da DPS ou ambiente) recusa a regularização sem
    // gravar nada — a tentativa original continua "pending"/"uncertain".
    const sentCnpj = extractPrestadorCnpj(latest.signedDpsXml);
    const returnedCnpj = extractPrestadorCnpj(nfseXml);
    if (!sentCnpj || !returnedCnpj || sentCnpj !== returnedCnpj) {
      throw new Error(
        `A NFS-e encontrada pela chave de acesso informada não corresponde ao prestador da DPS original (enviado ${sentCnpj ?? "desconhecido"}, encontrado ${returnedCnpj ?? "desconhecido"}) — regularização recusada.`,
      );
    }
    const returnedDpsIdentity = extractEmbeddedDpsIdentity(nfseXml);
    if (!returnedDpsIdentity.dpsId || returnedDpsIdentity.dpsId !== latest.dpsId) {
      throw new Error(
        `A NFS-e encontrada pela chave de acesso informada pertence a OUTRA DPS (esperado Id ${latest.dpsId}, encontrado ${returnedDpsIdentity.dpsId ?? "desconhecido"}) — ` +
          "regularização recusada; a chave de acesso de outra nota, mesmo do mesmo prestador, nunca é aceita pra regularizar esta tentativa.",
      );
    }
    const expectedTpAmb = latest.environment === "production" ? "1" : "2";
    if (returnedDpsIdentity.tpAmb !== expectedTpAmb) {
      throw new Error(
        `A NFS-e encontrada foi emitida em um ambiente diferente do esperado (esperado tpAmb=${expectedTpAmb}, encontrado ${returnedDpsIdentity.tpAmb ?? "desconhecido"}) — regularização recusada.`,
      );
    }

    const { nfseNumber, issuedAt } = extractNfseNumberAndIssuedAt(nfseXml);

    let issuedNote: NfseIssuedNote;
    try {
      issuedNote = await this.issuedNotes.create({
        draftId: draft.id,
        issuerConfigId: issuerConfig.id,
        clientId: draft.clientId,
        environment: latest.environment,
        dpsSeries: latest.dpsSeries,
        dpsNumber: latest.dpsNumber,
        dpsId: latest.dpsId,
        accessKey: input.accessKey,
        nfseNumber,
        issuedAt,
        competencyDate: draft.competencyDate,
        serviceValue: draft.serviceValue,
        signedDpsXml: latest.signedDpsXml,
        nfseXml,
      });
    } catch (error) {
      if (error instanceof Error && error.message.toLowerCase().includes("draft_id")) {
        throw new AlreadyIssuedError(draft.id);
      }
      throw error;
    }

    const attempt = await this.attempts.create({
      draftId: draft.id,
      dpsId: latest.dpsId,
      signedDpsXml: latest.signedDpsXml,
      dpsSeries: latest.dpsSeries,
      dpsNumber: latest.dpsNumber,
      environment: latest.environment,
      status: "authorized",
      requestReference: latest.requestReference,
      responseSummary: `Regularizada manualmente após consulta de reconciliação — NFS-e ${nfseNumber} (chave de acesso confirmada por canal humano/fora de banda).`,
      issuedNoteId: issuedNote.id,
    });

    return { outcome: "authorized", issuedNote, attempt };
  }

  /**
   * Guarda CENTRAL de prontidão pra UI (Parte 2B, item "Transmissão
   * continua bloqueada") — monta a DPS de um rascunho específico e
   * roda a validação XSD real contra ela, junto com o resto do
   * checklist (readiness.ts). NUNCA reserva um número de DPS (só
   * monta o XML com um número fictício "0" pra validação — a reserva
   * real só acontece em `transmit()`). Resultado pensado pra exibir
   * "Emissão em homologação ainda não está pronta" + a lista exata do
   * que falta, nunca uma mensagem genérica.
   */
  async checkReadiness(draftId: string): Promise<{ ready: boolean; missing: string[] }> {
    const draft = await this.drafts.getById(draftId);
    if (!draft) return { ready: false, missing: ["Rascunho não encontrado"] };

    const issuerConfig = await this.issuerConfigs.getCurrent();
    const activeCertificate = issuerConfig ? await this.certificates.getActiveInfo(issuerConfig.id) : null;

    let lastXsdValidationValid: boolean | null = null;
    if (issuerConfig?.dpsSeries) {
      const xml = buildDpsXml({
        issuer: issuerConfig,
        tomador: draft.tomador,
        fiscal: draft.fiscal,
        competencyDate: draft.competencyDate,
        serviceValue: draft.serviceValue,
        serviceDescription: draft.serviceDescription,
        environment: "homologation",
        dpsSeries: issuerConfig.dpsSeries,
        dpsNumber: 1,
      });
      const xsdResult = await validateDpsAgainstOfficialXsd(xml);
      lastXsdValidationValid = xsdResult.valid;
    }

    return checkHomologationReadiness({
      issuerConfig,
      activeCertificate,
      lastXsdValidationValid,
      cTribNacConfigured: Boolean(draft.fiscal.cTribNac),
    });
  }
}

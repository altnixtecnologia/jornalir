/**
 * Catálogo de templates de WhatsApp ao cliente (Meta) e configuração do despacho automático.
 *
 * Regras:
 *  - só se usa template JÁ APROVADO pela Meta: o nome aprovado vem de variável de ambiente; sem a
 *    variável o evento permanece DESLIGADO (nada é enfileirado nem enviado). Nunca texto livre;
 *  - templates existentes só são reaproveitados quando finalidade e parâmetros coincidem
 *    (`fatura_disponivel`, `confirmacao_pagamento_ir`); os demais abaixo são PROPOSTAS a aprovar
 *    (não foram submetidos à Meta);
 *  - o despacho automático só liga com produção + chave mestra + classificação dos títulos de teste
 *    concluída + data de início (eventos anteriores à data nunca disparam).
 */
export type AutomaticEvent = "new_obligation" | "due_soon" | "overdue" | "suspension_notice" | "receipt_available" | "service_suspended" | "service_restored";
export type ManualEvent = "manual_billing" | "manual_confirmation" | "manual_receipt";
export type NotificationEvent = AutomaticEvent | ManualEvent;

/** Frase obrigatória em TODA mensagem de atraso (decisão do proprietário, 30/11/2026). */
export const LATE_PAYMENT_DISCLAIMER = "Caso já tenha efetuado o pagamento, por favor, desconsidere esta mensagem.";

export type TemplateDefinition = {
  event: NotificationEvent;
  /** Variável de ambiente com o NOME APROVADO do template. */
  envVar: string;
  /** Nome sugerido para submissão à Meta (categoria UTILITY, idioma pt_BR). */
  proposedName: string;
  /** Já aprovado e em uso no projeto? */
  existingApproved: boolean;
  /** Texto efetivamente aprovado na Meta (conferido pela API em 13/12/2026): cabeçalho (só texto, sem variável), corpo e rodapé. */
  header?: string;
  footer?: string;
  approved?: boolean;
  language?: string;
  category?: string;
  body: string;
  parameters: string[];
  purpose: string;
};

export const TEMPLATE_DEFINITIONS: Record<NotificationEvent, TemplateDefinition> = {
  new_obligation: {
    event: "new_obligation", envVar: "WHATSAPP_TEMPLATE_NEW_OBLIGATION", proposedName: "nova_cobranca_ir", existingApproved: false,
    approved: true, language: "pt_BR", category: "UTILITY",
    header: "INFORMATIVO FINANCEIRO",
    footer: "Mensagem automática. Este canal não recebe respostas.",
    body: "Olá, {{1}}!\n\nJá está disponível o documento financeiro referente a {{2}}.\n\nValor: {{3}}\nVencimento: {{4}}\n\nPara sua comodidade, a consulta e o pagamento podem ser realizados pelo portal do cliente.\n\nAgradecemos pela confiança e parceria!\n\nJornal Informativo Regional.",
    parameters: ["nome do cliente", "referência da cobrança", "valor", "vencimento (dd/mm/aaaa)"],
    purpose: "Nova obrigação financeira registrada no Jornal IR.",
  },
  due_soon: {
    event: "due_soon", envVar: "WHATSAPP_TEMPLATE_DUE_SOON", proposedName: "lembrete_vencimento_ir", existingApproved: false,
    approved: true, language: "pt_BR", category: "UTILITY",
    header: "LEMBRETE FINANCEIRO",
    footer: "Mensagem automática. Este canal não recebe respostas.",
    body: "Olá, {{1}}!\n\nPassamos para lembrar que o pagamento referente a {{2}} está próximo do vencimento.\n\nValor: {{3}}\nVencimento: {{4}}\n\nPara sua comodidade, o pagamento pode ser realizado pelo portal do cliente.\n\nAgradecemos pela confiança e parceria!\n\nJornal Informativo Regional.",
    parameters: ["nome do cliente", "referência da cobrança", "valor", "vencimento (dd/mm/aaaa)"],
    purpose: "Vencimento próximo (antecedência configurável).",
  },
  overdue: {
    event: "overdue", envVar: "WHATSAPP_TEMPLATE_OVERDUE", proposedName: "cobranca_em_atraso_ir", existingApproved: false,
    approved: true, language: "pt_BR", category: "UTILITY",
    header: "INFORMATIVO FINANCEIRO",
    footer: "Mensagem automática. Este canal não recebe respostas.",
    body: "Olá, {{1}}!\n\nIdentificamos que o pagamento referente a {{2}} ainda consta como pendente em nosso sistema.\n\nValor: {{3}}\nVencimento: {{4}}\n\nPara sua comodidade, a regularização pode ser realizada pelo portal do cliente.\n\nCaso já tenha efetuado o pagamento, por favor, desconsidere esta mensagem.\n\nAgradecemos pela parceria!\n\nJornal Informativo Regional.",
    parameters: ["nome do cliente", "referência da cobrança", "valor", "vencimento (dd/mm/aaaa)"],
    purpose: "Pagamento em atraso. Publicidade sem suspensão automática: dias configuráveis, uma vez por marco. Assinatura: só o 1º aviso de cada ocorrência de inadimplência (cobranças adicionais são manuais).",
  },
  suspension_notice: {
    event: "suspension_notice", envVar: "WHATSAPP_TEMPLATE_SUSPENSION_NOTICE", proposedName: "aviso_suspensao_ir", existingApproved: false,
    approved: true, language: "pt_BR", category: "UTILITY",
    header: "COMUNICADO IMPORTANTE",
    footer: "Mensagem automática. Este canal não recebe respostas.",
    body: "Olá, {{1}}!\n\nIdentificamos uma pendência financeira referente a {{2}}.\n\nValor: {{3}}\nVencimento: {{4}}\n\nPara mantermos a continuidade da sua divulgação em nossas telas, solicitamos a regularização antes da suspensão prevista para {{5}}, conforme as condições contratadas.\n\nCaso já tenha efetuado o pagamento, por favor, desconsidere esta mensagem.\n\nAgradecemos pela compreensão e parceria!\n\nJornal Informativo Regional.",
    parameters: ["nome do cliente", "referência da cobrança", "valor em aberto", "vencimento (dd/mm/aaaa)", "data prevista da suspensão (dd/mm/aaaa)"],
    purpose: "Véspera da suspensão automática (serviços sujeitos a ela, como painel LED): vencimento + tolerância acordada; uma única vez e só se o débito continuar vencido.",
  },
  receipt_available: {
    event: "receipt_available", envVar: "WHATSAPP_TEMPLATE_RECEIPT_AVAILABLE", proposedName: "recibo_disponivel_ir", existingApproved: false,
    // Variáveis na ORDEM de aparição ({{1}},{{2}},{{3}},{{4}}), igual à ordem do payload (buildTemplateParams): a Meta
    // pode recusar corpo com placeholders fora de sequência.
    approved: true, language: "pt_BR", category: "UTILITY",
    header: "RECIBO DISPONÍVEL",
    footer: "Mensagem automática. Este canal não recebe respostas.",
    body: "Olá, {{1}}!\n\nO recibo referente a {{2}}, no valor pago de {{3}}, já está disponível.\n\nAcesse o portal do cliente para consultar seu recibo: {{4}}\n\nJornal Informativo Regional.",
    parameters: ["nome do cliente", "referência da cobrança", "valor pago", "endereço do portal do cliente"],
    purpose: "Recibo existente e autorizado disponível no portal (também usada no envio manual de recibo).",
  },
  service_suspended: {
    event: "service_suspended", envVar: "WHATSAPP_TEMPLATE_SERVICE_SUSPENDED", proposedName: "servico_suspenso_ir", existingApproved: false,
    approved: true, language: "pt_BR", category: "UTILITY",
    header: "COMUNICADO SOBRE SEU SERVIÇO",
    footer: "Mensagem automática. Este canal não recebe respostas.",
    body: "Olá, {{1}}!\n\nInformamos que a divulgação da sua campanha publicitária em nossas telas foi temporariamente suspensa devido a uma pendência financeira, conforme as condições contratadas.\n\nA regularização pode ser realizada pelo portal do cliente.\n\nEsperamos retomar em breve a divulgação da sua empresa.\n\nAgradecemos pela compreensão!\n\nJornal Informativo Regional.",
    parameters: ["nome do cliente"],
    purpose: "Suspensão financeira EFETIVA (confirmada pelo Informativo).",
  },
  service_restored: {
    event: "service_restored", envVar: "WHATSAPP_TEMPLATE_SERVICE_RESTORED", proposedName: "servico_restabelecido_ir", existingApproved: false,
    approved: true, language: "pt_BR", category: "UTILITY",
    header: "DIVULGAÇÃO RESTABELECIDA",
    footer: "Mensagem automática. Este canal não recebe respostas.",
    body: "Olá, {{1}}!\n\nInformamos que a situação financeira foi regularizada e a divulgação da sua campanha em nossas telas foi restabelecida.\n\nÉ uma satisfação dar continuidade à divulgação da sua empresa.\n\nAgradecemos pela confiança e parceria!\n\nJornal Informativo Regional.",
    parameters: ["nome do cliente"],
    purpose: "Restabelecimento EFETIVO (confirmado pelo Informativo).",
  },
  manual_billing: {
    event: "manual_billing", envVar: "WHATSAPP_BILLING_TEMPLATE", proposedName: "fatura_disponivel", existingApproved: true,
    approved: true, language: "pt_BR", category: "UTILITY",
    footer: "Mensagem automática, não recebe resposta.",
    body: "Olá, {{1}}! Sua fatura do Informativo Regional referente a {{2}} já está disponível, no valor de {{3}}, com vencimento em {{4}}. Acesse seu portal para consultar e pagar: {{5}} Qualquer dúvida, estamos à disposição.",
    parameters: ["nome do cliente", "referência da cobrança", "valor", "vencimento (dd/mm/aaaa)", "link seguro do Pix"],
    purpose: "Cobrança manual com Pix vigente (nunca cria cobrança).",
  },
  manual_confirmation: {
    event: "manual_confirmation", envVar: "WHATSAPP_PAYMENT_CONFIRMED_TEMPLATE", proposedName: "confirmacao_pagamento_ir", existingApproved: true,
    approved: true, language: "pt_BR", category: "UTILITY",
    footer: "Este é um aviso automático do Informativo Regional.",
    body: "Olá, {{1}}.\nConfirmamos o recebimento do pagamento referente a {{2}}.\nValor recebido: {{3}}\nForma de pagamento: {{4}}\nIdentificação da transação: {{5}}\nO pagamento foi registrado com sucesso em nosso sistema.",
    parameters: ["nome do cliente", "referência da cobrança", "valor", "forma de pagamento", "identificador da transação"],
    purpose: "Confirmação de pagamento (manual ou automática pelo webhook).",
  },
  manual_receipt: {
    event: "manual_receipt", envVar: "WHATSAPP_TEMPLATE_RECEIPT_AVAILABLE", proposedName: "recibo_disponivel_ir", existingApproved: false,
    approved: true, language: "pt_BR", category: "UTILITY",
    header: "RECIBO DISPONÍVEL",
    footer: "Mensagem automática. Este canal não recebe respostas.",
    body: "Olá, {{1}}!\n\nO recibo referente a {{2}}, no valor pago de {{3}}, já está disponível.\n\nAcesse o portal do cliente para consultar seu recibo: {{4}}\n\nJornal Informativo Regional.",
    parameters: ["nome do cliente", "referência da cobrança", "valor pago", "endereço do portal do cliente"],
    purpose: "Aviso manual de recibo existente.",
  },
};

/**
 * Templates aprovados de contratos e assinaturas (13/12/2026). Habilitados por variável própria (envio manual com confirmação; o
 * aviso automático de vencimento de assinatura continua exigindo WHATSAPP_DUE_REMINDER_SEND_ENABLED=true).
 */
export const SIGNATURE_AND_SUBSCRIPTION_TEMPLATES = {
  signature_invite: {
    templateName: "convite_assinatura_ir", envVar: "WHATSAPP_SIGNATURE_INVITE_TEMPLATE", language: "pt_BR", category: "UTILITY",
    header: "ASSINATURA DE CONTRATO",
    footer: "Mensagem automática. Este canal não recebe respostas.",
    body: "Olá, {{1}}!\n\nO contrato {{2}} está disponível para sua conferência e assinatura eletrônica.\n\nPara acessar o documento com segurança, utilize o link individual abaixo:\n\n{{3}}\n\nConfira as informações antes de realizar a assinatura.\n\nAgradecemos pela confiança e parceria!\n\nJornal Informativo Regional.",
    parameters: ["nome do signatário","contrato","link individual"],
  },
  subscription_due_reminder: {
    templateName: "vencimento_assinatura_ir", envVar: "WHATSAPP_DUE_REMINDER_TEMPLATE", language: "pt_BR", category: "UTILITY",
    header: "VENCIMENTO DE ASSINATURA",
    footer: "Mensagem automática. Este canal não recebe respostas.",
    body: "Olá, {{1}}!\n\nPassamos para lembrar que sua assinatura {{2}} do Jornal Informativo Regional tem vencimento previsto para {{3}}.\n\nAgradecemos pela confiança e por acompanhar nosso trabalho.\n\nJornal Informativo Regional.",
    parameters: ["nome","tipo de assinatura","mês/ano do vencimento"],
  },
} as const;

/** Nome APROVADO configurado ou null (evento desligado). Padrões só existem para os templates já aprovados. */
export function approvedTemplateName(event: NotificationEvent, env: Record<string, string | undefined>): string | null {
  const definition = TEMPLATE_DEFINITIONS[event];
  const configured = (env[definition.envVar] ?? "").trim();
  if (configured) return configured;
  return definition.existingApproved && (event === "manual_billing" || event === "manual_confirmation") ? definition.proposedName : null;
}

// --- Configuração do despacho automático ------------------------------------------------------------------
export type NotificationConfig = {
  enabled: boolean;
  /** Eventos anteriores a esta data (aaaa-mm-dd) nunca disparam. */
  since: string | null;
  dueSoonDays: number;
  overdueOffsets: number[];
  /** Assinaturas do jornal: lembrete de vencimento e 1º aviso de atraso por ocorrência (chave própria, desligada por padrão). */
  subscriptionsEnabled: boolean;
  /** Dias após o vencimento para o 1º aviso de atraso da assinatura. */
  subscriptionOverdueAfterDays: number;
  templates: Record<AutomaticEvent, string | null>;
  portalUrl: string;
  batchLimit: number;
  /** Orçamento de tempo do ciclo (ms), abaixo do limite da função. */
  budgetMs: number;
};

const AUTOMATIC_EVENTS: AutomaticEvent[] = ["new_obligation", "due_soon", "overdue", "suspension_notice", "receipt_available", "service_suspended", "service_restored"];

function boundedInt(raw: string | undefined, fallback: number, min: number, max: number): number {
  const value = Number(raw);
  return Number.isInteger(value) && value >= min && value <= max ? value : fallback;
}

export function readNotificationConfig(env: Record<string, string | undefined>): NotificationConfig {
  const since = /^\d{4}-\d{2}-\d{2}$/.test(env.WHATSAPP_FINANCE_NOTIFICATIONS_SINCE ?? "") && !Number.isNaN(Date.parse(env.WHATSAPP_FINANCE_NOTIFICATIONS_SINCE + "T00:00:00Z"))
    ? env.WHATSAPP_FINANCE_NOTIFICATIONS_SINCE! : null;
  const offsets = [...new Set((env.WHATSAPP_OVERDUE_REMINDER_DAYS ?? "1").split(/[\s,;]+/).map(Number).filter((n) => Number.isInteger(n) && n >= 1 && n <= 60))].slice(0, 3);
  const templates = Object.fromEntries(AUTOMATIC_EVENTS.map((event) => {
    const name = approvedTemplateName(event, env);
    // Aviso de recibo só liga com o portal efetivamente oferecendo recibo ao cliente.
    const blocked = event === "receipt_available" && env.WHATSAPP_RECEIPT_PORTAL_READY !== "true";
    return [event, blocked ? null : name];
  })) as Record<AutomaticEvent, string | null>;
  return {
    enabled: env.VERCEL_ENV === "production"
      && env.WHATSAPP_AUTOMATIC_FINANCE_ENABLED === "true"
      && env.JORNALIR_NOTIFICATION_TEST_CLASSIFICATION_DONE === "true"
      && since !== null && Object.values(templates).some(Boolean),
    since,
    // 30/11/2026: lembrete dois dias antes do vencimento (ajustável por ambiente).
    dueSoonDays: boundedInt(env.WHATSAPP_DUE_SOON_DAYS, 2, 1, 15),
    overdueOffsets: offsets.length ? offsets : [1],
    subscriptionsEnabled: env.WHATSAPP_SUBSCRIPTION_NOTIFICATIONS_ENABLED === "true",
    subscriptionOverdueAfterDays: boundedInt(env.WHATSAPP_SUBSCRIPTION_OVERDUE_DAYS, 1, 1, 30),
    templates,
    portalUrl: (env.WHATSAPP_PORTAL_URL ?? "https://cliente.altnix.com.br").trim().replace(/\/$/, ""),
    batchLimit: boundedInt(env.WHATSAPP_NOTIFICATION_BATCH_LIMIT, 25, 1, 100),
    budgetMs: boundedInt(env.WHATSAPP_NOTIFICATION_BUDGET_MS, 40000, 5000, 50000),
  };
}

// --- Parâmetros ------------------------------------------------------------------------------------------------
/** A Meta recusa parâmetros com quebra de linha, tabulação ou 5+ espaços seguidos. */
export function sanitizeTemplateParam(value: string, max = 200): string {
  const clean = value.replace(/[\r\n\t]+/g, " ").replace(/ {2,}/g, " ").trim();
  return (clean.length > max ? clean.slice(0, max - 1) + "…" : clean) || "-";
}

export const brl = (amount: number) => amount.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
export const brDate = (iso: string) => iso.slice(0, 10).split("-").reverse().join("/");
export const firstName = (name: string) => (name.trim().split(/\s+/)[0] || "Cliente");

export type ParamContext = {
  name: string; reference?: string; amount?: number; dueDate?: string; suspensionDate?: string;
  portalUrl?: string; paymentUrl?: string; methodLabel?: string; transactionId?: string;
};

/** Parâmetros na ORDEM aprovada de cada template; nunca inclui dado interno nem identificador do Jornal. */
export function buildTemplateParams(event: NotificationEvent, ctx: ParamContext): string[] {
  const s = (v: string | undefined, max?: number) => sanitizeTemplateParam(v ?? "", max);
  const name = s(firstName(ctx.name), 60);
  switch (event) {
    case "new_obligation":
    case "due_soon":
    case "overdue":
      return [name, s(ctx.reference), brl(ctx.amount ?? 0), ctx.dueDate ? brDate(ctx.dueDate) : "-"];
    case "suspension_notice":
      return [name, s(ctx.reference), brl(ctx.amount ?? 0), ctx.dueDate ? brDate(ctx.dueDate) : "-", ctx.suspensionDate ? brDate(ctx.suspensionDate) : "-"];
    case "receipt_available":
    case "manual_receipt":
      return [name, s(ctx.reference), brl(ctx.amount ?? 0), s(ctx.portalUrl, 120)];
    case "service_suspended":
    case "service_restored":
      return [name];
    case "manual_billing":
      return [name, s(ctx.reference), brl(ctx.amount ?? 0), ctx.dueDate ? brDate(ctx.dueDate) : "-", s(ctx.paymentUrl, 160)];
    case "manual_confirmation":
      return [name, s(ctx.reference), brl(ctx.amount ?? 0), s(ctx.methodLabel, 40), s(ctx.transactionId, 80)];
  }
}

/** Quantidade de parâmetros esperada por template (proteção contra divergência com a definição aprovada). */
export const EXPECTED_PARAM_COUNT: Record<NotificationEvent, number> = Object.fromEntries(
  (Object.keys(TEMPLATE_DEFINITIONS) as NotificationEvent[]).map((event) => [event, TEMPLATE_DEFINITIONS[event].parameters.length]),
) as Record<NotificationEvent, number>;

/**
 * Reuso de modelos JÁ APROVADOS na Meta no lugar dos modelos novos propostos. Só entra aqui a combinação cujo texto aprovado
 * descreve exatamente o evento e cujas variáveis a aplicação consegue preencher sem inventar dado:
 *  - nova obrigação -> `fatura_disponivel` ("Sua fatura ... referente a {{2}} já está disponível, no valor de {{3}}, com
 *    vencimento em {{4}}. Acesse seu portal ...: {{5}}"): 5 variáveis = nome, referência, valor, vencimento, endereço do portal.
 * Não reutilizados de propósito (texto aprovado não corresponde ao evento): `lembrete_vencimento` diz "vence hoje" (o lembrete
 * antecipado é de N dias); `aviso_atraso` afirma que a divulgação foi SUSPENSA (atraso em tolerância não está suspenso);
 * `pagamento_confirmado*` confirmam pagamento, não disponibilizam recibo. Esses eventos seguem exigindo os modelos novos.
 */
export type ReuseProfile = { count: number; build: (ctx: ParamContext) => string[] };
const REUSE_PROFILES: Record<string, ReuseProfile> = {
  "new_obligation:fatura_disponivel": {
    count: 5,
    build: (ctx) => {
      const s = (v: string | undefined, max?: number) => sanitizeTemplateParam(v ?? "", max);
      return [s(firstName(ctx.name), 60), s(ctx.reference), brl(ctx.amount ?? 0), ctx.dueDate ? brDate(ctx.dueDate) : "-", s(ctx.portalUrl, 160)];
    },
  },
};
export function reuseProfileFor(event: NotificationEvent, templateName: string): ReuseProfile | null {
  return REUSE_PROFILES[`${event}:${templateName}`] ?? null;
}

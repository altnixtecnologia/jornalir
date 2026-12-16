/**
 * Conteúdo da Central de Ajuda (estático, sem consulta ao banco).
 * Cada tópico pertence a um ramo da árvore e pode ser achado pela busca.
 * Mantenha os textos curtos e os caminhos (`href`) iguais às rotas reais.
 */
export interface HelpStep {
  title: string;
  detail?: string;
  href?: string;
  hrefLabel?: string;
}

export interface HelpTopic {
  id: string;
  branch: string;
  title: string;
  /** Pergunta do jeito que o usuário falaria. */
  question: string;
  summary: string;
  keywords: string[];
  steps: HelpStep[];
  notes?: Array<{ tone: "info" | "warn"; text: string }>;
  /** Tópicos sugeridos para o passo seguinte. */
  next?: string[];
}

export interface HelpBranch {
  id: string;
  icon: string;
  label: string;
  hint: string;
}

export const HELP_BRANCHES: HelpBranch[] = [
  { id: "comecar", icon: "🚀", label: "Primeiros passos", hint: "O que preparar antes de usar" },
  { id: "clientes", icon: "👤", label: "Clientes", hint: "Pré-cadastro e cadastro" },
  { id: "comercial", icon: "📝", label: "Proposta e venda", hint: "Do orçamento à venda" },
  { id: "contrato", icon: "📄", label: "Contrato e assinatura", hint: "Gerar, enviar e conferir" },
  { id: "problemas", icon: "🆘", label: "Algo não funcionou", hint: "Erros comuns e o que fazer" },
];

export const HELP_TOPICS: HelpTopic[] = [
  {
    id: "preparar",
    branch: "comecar",
    title: "Preparar o sistema antes do primeiro contrato",
    question: "O que preciso cadastrar antes de gerar um contrato?",
    summary: "Quatro cadastros precisam existir para o contrato poder ser gerado e assinado.",
    keywords: ["primeira vez", "preparar", "configurar", "antes", "requisitos", "checklist", "começar"],
    steps: [
      { title: "Dados da empresa", detail: "Razão social, CNPJ e endereço da contratada.", href: "/sistema/configuracoes/empresa", hrefLabel: "Dados da empresa" },
      { title: "Representante legal", detail: "CPF, cargo, poderes (mínimo 10 caracteres), validade e imagem PNG da assinatura. Fica na mesma tela de dados da empresa.", href: "/sistema/configuracoes/empresa", hrefLabel: "Representante legal" },
      { title: "Modelo de contrato aprovado", detail: "Precisa estar ativo, aprovado juridicamente e liberado para uso.", href: "/sistema/configuracoes/modelos-contratos", hrefLabel: "Modelos de contrato" },
      { title: "Condições contratuais padrão", detail: "Confira se estão preenchidas.", href: "/sistema/configuracoes/condicoes-contratuais", hrefLabel: "Condições contratuais" },
    ],
    notes: [{ tone: "info", text: "Só proprietário e administrador acessam essas configurações." }],
    next: ["pre-cadastro", "proposta"],
  },
  {
    id: "pre-cadastro",
    branch: "clientes",
    title: "Cadastrar um cliente novo pelo pré-cadastro",
    question: "Como mando o link para o cliente se cadastrar?",
    summary: "O cliente preenche os próprios dados por um link; você só revisa e aprova.",
    keywords: ["pré-cadastro", "pre cadastro", "link", "cliente novo", "cadastrar", "whatsapp", "cpf", "cnpj", "cep"],
    steps: [
      { title: "Abrir os pré-cadastros", href: "/sistema/clientes/pre-cadastro", hrefLabel: "Pré-cadastro de clientes" },
      { title: "Enviar o link", detail: "Pelo WhatsApp (modelo aprovado) ou copiando o link." },
      { title: "O cliente preenche", detail: "O CEP preenche o endereço sozinho. CPF/CNPJ identificam o cliente e evitam duplicidade." },
      { title: "Revisar e aprovar", detail: "Quando o status for “completo”, confira os dados e aprove para criar o cliente." },
    ],
    notes: [{ tone: "warn", text: "Informar familiares ou pessoas ligadas à empresa no pré-cadastro só aparece depois da próxima publicação." }],
    next: ["proposta"],
  },
  {
    id: "proposta",
    branch: "comercial",
    title: "Criar e aprovar uma proposta",
    question: "Como registro o serviço que o cliente escolheu?",
    summary: "A proposta guarda o serviço, o valor e o período. Só uma proposta aprovada vira venda.",
    keywords: ["proposta", "orçamento", "serviço", "valor", "item", "publicidade", "aprovar", "rascunho"],
    steps: [
      { title: "Abrir Propostas", href: "/sistema/publicidade/propostas", hrefLabel: "Propostas" },
      { title: "Criar para o cliente e adicionar os itens", detail: "Serviço, valor e período." },
      { title: "Aprovar", detail: "Enquanto estiver em rascunho ela não pode virar venda." },
    ],
    next: ["converter-venda"],
  },
  {
    id: "converter-venda",
    branch: "comercial",
    title: "Converter a proposta em venda",
    question: "Aprovei a proposta, e agora?",
    summary: "A conversão cria a venda, que é onde o contrato é gerado.",
    keywords: ["venda", "converter", "proposta aprovada", "vendas"],
    steps: [
      { title: "Abrir a proposta aprovada", href: "/sistema/publicidade/propostas", hrefLabel: "Propostas" },
      { title: "Clicar em “Converter em venda”" },
      { title: "Abrir a venda criada", href: "/sistema/publicidade/vendas", hrefLabel: "Vendas" },
    ],
    next: ["gerar-contrato"],
  },
  {
    id: "gerar-contrato",
    branch: "contrato",
    title: "Gerar o contrato de uma venda",
    question: "Onde escolho o modelo e gero o PDF do contrato?",
    summary: "Dentro da venda: escolha o modelo, faça a revisão jurídica e gere o PDF.",
    keywords: ["contrato", "modelo", "pdf", "revisão jurídica", "gerar", "documento"],
    steps: [
      { title: "Abrir a venda", href: "/sistema/publicidade/vendas", hrefLabel: "Vendas" },
      { title: "Escolher o modelo de contrato", detail: "Só aparecem modelos ativos, aprovados e liberados." },
      { title: "Fazer a revisão jurídica", detail: "Confira o texto gerado e as condições contratuais." },
      { title: "Gerar o PDF", detail: "O documento recebe um código de verificação." },
    ],
    notes: [{ tone: "warn", text: "Sem modelo aprovado ou sem representante legal cadastrado o sistema não deixa avançar. Veja “Preparar o sistema”." }],
    next: ["assinar"],
  },
  {
    id: "assinar",
    branch: "contrato",
    title: "Colher as assinaturas",
    question: "Como o cliente assina o contrato?",
    summary: "A empresa assina primeiro; depois o cliente recebe um convite por WhatsApp e confirma com um código por e-mail.",
    keywords: ["assinar", "assinatura", "convite", "signatário", "whatsapp", "código", "otp", "e-mail", "link"],
    steps: [
      { title: "A empresa assina", detail: "Usa o representante legal e a imagem de assinatura cadastrados." },
      { title: "Preparar signatários", detail: "Nome, e-mail e WhatsApp de quem vai assinar. No primeiro teste use os seus próprios dados." },
      { title: "Enviar o convite pelo WhatsApp", detail: "O link vale por 7 dias." },
      { title: "O signatário abre o link e informa o código", detail: "O código chega por e-mail e vale 20 minutos. Erros repetidos bloqueiam por 5 minutos." },
    ],
    notes: [{ tone: "info", text: "Faça o primeiro envio para você mesmo antes de usar com um cliente." }],
    next: ["verificar"],
  },
  {
    id: "verificar",
    branch: "contrato",
    title: "Conferir se um contrato é autêntico",
    question: "Como confiro um contrato assinado?",
    summary: "Qualquer pessoa pode conferir a autenticidade pelo código do documento.",
    keywords: ["verificar", "autenticidade", "código", "conferir", "validar", "contrato assinado"],
    steps: [
      { title: "Abrir a página pública de verificação", detail: "Endereço: /verificar-contrato/ seguido do código do documento." },
      { title: "Comparar os dados", detail: "A página mostra as informações do documento e das assinaturas." },
    ],
  },
  {
    id: "erro-bloqueado",
    branch: "problemas",
    title: "Não consigo avançar (botão ausente ou bloqueado)",
    question: "Por que o sistema não deixa gerar ou enviar o contrato?",
    summary: "Quase sempre falta um cadastro prévio.",
    keywords: ["não aparece", "botão", "bloqueado", "não avança", "não deixa", "erro", "falta", "modelo", "representante"],
    steps: [
      { title: "Dados da empresa preenchidos?", href: "/sistema/configuracoes/empresa", hrefLabel: "Dados da empresa" },
      { title: "Representante legal e assinatura PNG cadastrados?", href: "/sistema/configuracoes/empresa", hrefLabel: "Representante legal" },
      { title: "Modelo ativo, aprovado juridicamente e liberado?", href: "/sistema/configuracoes/modelos-contratos", hrefLabel: "Modelos" },
      { title: "A proposta está aprovada e convertida em venda?", href: "/sistema/publicidade/propostas", hrefLabel: "Propostas" },
    ],
  },
  {
    id: "erro-codigo",
    branch: "problemas",
    title: "O código por e-mail não chegou",
    question: "O cliente não recebeu o código de assinatura.",
    summary: "Confira spam, validade e bloqueio antes de reenviar.",
    keywords: ["código", "e-mail", "email", "não chegou", "spam", "otp", "expirou", "bloqueio"],
    steps: [
      { title: "Olhar o spam e conferir o endereço digitado" },
      { title: "Passaram 20 minutos?", detail: "O código expira; peça um novo." },
      { title: "Tela travada?", detail: "Após várias tentativas erradas há bloqueio de 5 minutos." },
      { title: "Continua sem chegar?", detail: "Pode ser falha no envio de e-mail. Avise a equipe técnica com o horário da tentativa." },
    ],
  },
  {
    id: "erro-link",
    branch: "problemas",
    title: "O link do convite não abre ou expirou",
    question: "O cliente diz que o link de assinatura não funciona.",
    summary: "O convite vale por 7 dias e pode ser reenviado.",
    keywords: ["link", "convite", "expirado", "expirou", "não abre", "reenviar"],
    steps: [
      { title: "Confira se passaram 7 dias" },
      { title: "Reenvie o convite pela venda", detail: "Na área de signatários do contrato." },
      { title: "Link cortado?", detail: "Mensagens longas podem truncar o link. Envie de novo." },
    ],
  },
  {
    id: "erro-campo",
    branch: "problemas",
    title: "Campo em vermelho ao salvar",
    question: "O sistema não salva e mostra um campo vermelho.",
    summary: "Um aviso no topo lista o que corrigir e o cursor vai ao primeiro campo com problema.",
    keywords: ["campo", "vermelho", "inválido", "salvar", "obrigatório", "cpf", "cnpj", "telefone"],
    steps: [
      { title: "Leia o aviso e corrija os campos listados" },
      { title: "Salve novamente" },
    ],
  },
  {
    id: "erro-whatsapp",
    branch: "problemas",
    title: "A mensagem de WhatsApp não saiu",
    question: "O convite ou o link não foi enviado por WhatsApp.",
    summary: "Só mensagens de modelos aprovados saem fora da janela de 24 horas.",
    keywords: ["whatsapp", "mensagem", "não enviou", "número", "ddd", "modelo"],
    steps: [
      { title: "Número com DDD", detail: "Formato (48) 9xxxx-xxxx." },
      { title: "Usar apenas os modelos de mensagem aprovados" },
      { title: "Persistiu?", detail: "Avise a equipe técnica para consultar o status do envio." },
    ],
  },
];

export function normalizeHelpText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

/** Busca simples por pontuação: título > pergunta/palavras-chave > resumo/passos. */
export function searchHelp(query: string, topics: HelpTopic[] = HELP_TOPICS): HelpTopic[] {
  const terms = normalizeHelpText(query).split(/\s+/).filter((term) => term.length > 1);
  if (terms.length === 0) return [];
  const scored: Array<{ topic: HelpTopic; score: number }> = [];
  for (const topic of topics) {
    const title = normalizeHelpText(topic.title);
    const meta = normalizeHelpText(`${topic.question} ${topic.keywords.join(" ")}`);
    const body = normalizeHelpText(`${topic.summary} ${topic.steps.map((s) => `${s.title} ${s.detail ?? ""}`).join(" ")}`);
    let score = 0;
    let matchedAll = true;
    for (const term of terms) {
      let t = 0;
      if (title.includes(term)) t += 6;
      if (meta.includes(term)) t += 3;
      if (body.includes(term)) t += 1;
      if (t === 0) matchedAll = false;
      score += t;
    }
    if (score > 0) scored.push({ topic, score: matchedAll ? score + 5 : score });
  }
  return scored.sort((a, b) => b.score - a.score).map((entry) => entry.topic);
}

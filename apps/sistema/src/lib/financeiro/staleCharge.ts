/**
 * Cobrança (Pix/cartão) PENDENTE cujo valor não corresponde mais ao saldo do título — típico depois de recebimentos
 * parciais em dinheiro ou Pix direto na chave da empresa. Regra única, usada no envio ao cliente, na prévia manual,
 * na página pública de pagamento e no painel do operador.
 *
 *  - "settled": o título já não tem saldo (quitado/cancelado) — a cobrança pendente não deve mais ser oferecida;
 *  - "exceeds_balance": o valor da cobrança é MAIOR que o saldo atual — oferecer levaria a pagamento excedente;
 *  - "ok": valor menor ou igual ao saldo (Pix parcial legítimo, informado pelo operador) ou igual ao saldo.
 *
 * Não cancela nada: cancelar e gerar uma nova cobrança com o saldo é ação explícita do operador (fluxo existente).
 * Pagamento concorrente ou excedente que ainda assim ocorrer segue a conciliação e o crédito do cliente já existentes.
 */
export type StaleChargeState = "ok" | "settled" | "exceeds_balance";

const cents = (value: number) => Math.round(Number(value) * 100);

export function staleChargeState(input: { chargeAmount: number; receivableStatus: string; balance: number }): StaleChargeState {
  if (input.receivableStatus === "cancelled" || input.receivableStatus === "paid" || cents(input.balance) <= 0) return "settled";
  if (cents(input.chargeAmount) > cents(input.balance)) return "exceeds_balance";
  return "ok";
}

export const STALE_CHARGE_MESSAGES: Record<Exclude<StaleChargeState, "ok">, { operator: string; customer: string }> = {
  settled: {
    operator: "O título não tem mais saldo em aberto: esta cobrança pendente não deve ser enviada. Cancele-a no painel do Pix.",
    customer: "Esta cobrança já foi quitada ou encerrada. Se tiver dúvidas, fale com o Informativo Regional antes de pagar.",
  },
  exceeds_balance: {
    operator: "O Pix pendente é maior que o saldo atual (houve recebimento parcial). Cancele-o e gere um novo Pix com o saldo antes de enviar.",
    customer: "O valor desta cobrança foi atualizado após um pagamento parcial. Fale com o Informativo Regional para receber o link com o valor atualizado.",
  },
};

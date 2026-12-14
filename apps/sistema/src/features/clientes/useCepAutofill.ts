"use client";

// Pré-cadastro: preenchimento do endereço pelo CEP, reutilizando a consulta já existente (`lib/cep`, ViaCEP).
// Consulta sozinha quando o CEP chega a 8 dígitos (sem botão), uma única vez por CEP: o resultado fica em cache no
// componente (também protege contra a dupla execução do React em desenvolvimento) e uma falha é descartada para
// permitir nova tentativa. Só o CEP (sem dado pessoal) sai do navegador.
import { useEffect, useRef, useState } from "react";
import { lookupCep, type CepLookupResult } from "../../lib/cep";

export type CepAutofillStatus = "idle" | "loading" | "notfound" | "error";

export function useCepAutofill(zip: string | undefined, onResult: (result: CepLookupResult) => void): CepAutofillStatus {
  const [status, setStatus] = useState<CepAutofillStatus>("idle");
  const callback = useRef(onResult);
  callback.current = onResult;
  const cache = useRef(new Map<string, Promise<CepLookupResult | null>>());
  useEffect(() => {
    const digits = (zip ?? "").replace(/\D/g, "");
    if (digits.length !== 8) { setStatus("idle"); return; }
    let cancelled = false;
    let request = cache.current.get(digits);
    if (!request) {
      request = lookupCep(digits);
      cache.current.set(digits, request);
      request.catch(() => { if (cache.current.get(digits) === request) cache.current.delete(digits); });
    }
    setStatus("loading");
    request
      .then((result) => {
        if (cancelled) return;
        if (!result) { setStatus("notfound"); return; }
        setStatus("idle");
        callback.current(result);
      })
      .catch(() => { if (!cancelled) setStatus("error"); });
    return () => { cancelled = true; };
  }, [zip]);
  return status;
}

export const CEP_STATUS_TEXT: Record<CepAutofillStatus, string | null> = {
  idle: null,
  loading: "Buscando o endereço pelo CEP...",
  notfound: "CEP não encontrado. Preencha o endereço manualmente.",
  error: "Não foi possível buscar o CEP agora. Preencha o endereço manualmente.",
};
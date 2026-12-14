"use client";

// Pré-cadastro (13/12/2026): preenchimento do endereço pelo CEP, reutilizando a consulta já existente (`lib/cep`, ViaCEP).
// Só o CEP (8 dígitos, sem dado pessoal) sai do navegador. Campos que a pessoa já editou à mão nunca são sobrescritos e o
// preenchimento manual continua sempre disponível (falha ou CEP inexistente só mostram um aviso).
import { useEffect, useRef, useState } from "react";
import { lookupCep, type CepLookupResult } from "../../lib/cep";

export type CepAutofillStatus = "idle" | "loading" | "notfound" | "error";

export function useCepAutofill(zip: string | undefined, onResult: (result: CepLookupResult) => void): CepAutofillStatus {
  const [status, setStatus] = useState<CepAutofillStatus>("idle");
  const callback = useRef(onResult);
  callback.current = onResult;
  useEffect(() => {
    const digits = (zip ?? "").replace(/\D/g, "");
    if (digits.length !== 8) { setStatus("idle"); return; }
    const controller = new AbortController();
    setStatus("loading");
    lookupCep(digits, controller.signal)
      .then((result) => {
        if (!result) { setStatus("notfound"); return; }
        setStatus("idle");
        callback.current(result);
      })
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === "AbortError") return;
        setStatus("error");
      });
    return () => controller.abort();
  }, [zip]);
  return status;
}

export const CEP_STATUS_TEXT: Record<CepAutofillStatus, string | null> = {
  idle: null,
  loading: "Buscando o endereço pelo CEP...",
  notfound: "CEP não encontrado. Preencha o endereço manualmente.",
  error: "Não foi possível buscar o CEP agora. Preencha o endereço manualmente.",
};
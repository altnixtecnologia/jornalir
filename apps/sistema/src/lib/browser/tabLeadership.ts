/**
 * Liderança entre abas do MESMO navegador (04/12/2026) — só recursos nativos (Web Locks API).
 *
 * Uma única aba ("líder") executa o trabalho compartilhado (ex.: assinatura Realtime e contagens do sininho); as demais
 * recebem o resultado por BroadcastChannel. A trava é liberada sozinha quando a aba fecha ou trava, e a próxima aba da
 * fila assume — sem servidor, sem conexão extra.
 *
 * - `claim()` toma a liderança (steal) — usado quando a aba fica visível, para o líder ser sempre a aba em uso.
 * - A aba que perdeu a liderança volta para a fila e assume de novo quando as outras fecharem.
 * - Sem Web Locks (navegador antigo): toda aba é líder, exatamente o comportamento anterior.
 */
export interface TabLeadership {
  claim(): void;
  isLeader(): boolean;
  dispose(): void;
}

interface LockManagerLike {
  request(name: string, options: { steal?: boolean; signal?: AbortSignal }, callback: () => Promise<void> | void): Promise<unknown>;
}

export function createTabLeadership(
  name: string,
  lead: () => () => void,
  locks: LockManagerLike | undefined = typeof navigator !== "undefined" ? (navigator as Navigator & { locks?: LockManagerLike }).locks : undefined,
): TabLeadership {
  let disposed = false;
  let leader = false;
  let cleanup: (() => void) | null = null;
  let release: (() => void) | null = null;
  let queued: AbortController | null = null;

  const start = () => {
    leader = true;
    cleanup = lead();
  };
  const end = () => {
    if (!leader) return;
    leader = false;
    const done = cleanup;
    cleanup = null;
    done?.();
  };

  if (!locks) {
    start();
    return { claim() {}, isLeader: () => leader, dispose() { disposed = true; end(); } };
  }

  const request = (steal: boolean) => {
    if (disposed) return;
    let wasLeader = false;
    const controller = steal ? null : new AbortController();
    if (controller) queued = controller;
    locks
      .request(name, steal ? { steal: true } : { signal: controller!.signal }, () => {
        if (controller && queued === controller) queued = null;
        if (disposed) return;
        wasLeader = true;
        start();
        return new Promise<void>((resolve) => { release = resolve; });
      })
      // AbortError: outra aba tomou a liderança (steal) ou esta aba cancelou o pedido da fila para tomar a frente.
      .catch(() => undefined)
      .then(() => {
        if (!wasLeader) return;
        release = null;
        end();
        if (!disposed) request(false);
      });
  };

  request(false);
  return {
    claim() {
      if (disposed || leader) return;
      queued?.abort();
      queued = null;
      request(true);
    },
    isLeader: () => leader,
    dispose() {
      disposed = true;
      queued?.abort();
      queued = null;
      release?.();
      end();
    },
  };
}

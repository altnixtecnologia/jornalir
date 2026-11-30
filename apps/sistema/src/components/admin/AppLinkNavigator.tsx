"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { resolveInAppPath } from "../../lib/deepLinks/irControleLinks";

type AppPlugin = { addListener?: (event: string, handler: (data: { url?: string }) => void) => Promise<{ remove: () => void }> | { remove: () => void } };

/**
 * Dentro do app IR Controle (Android/Capacitor), abre o registro indicado por um App Link recebido.
 * Fora do aplicativo não faz nada. O caminho passa por resolveInAppPath (host e prefixos permitidos) e a
 * navegação segue as rotas normais, portanto o middleware/AuthGate continuam exigindo login.
 */
export function AppLinkNavigator(): null {
  const router = useRouter();
  useEffect(() => {
    const plugin = (window as Window & { Capacitor?: { isNativePlatform?: () => boolean; Plugins?: { App?: AppPlugin } } }).Capacitor;
    if (plugin?.isNativePlatform?.() !== true || typeof plugin.Plugins?.App?.addListener !== "function") return;
    let handle: { remove: () => void } | null = null;
    let cancelled = false;
    void Promise.resolve(plugin.Plugins.App.addListener("appUrlOpen", (event) => {
      const path = resolveInAppPath(event.url);
      if (path) router.push(path);
    })).then((listener) => { if (cancelled) listener.remove(); else handle = listener; }).catch(() => undefined);
    return () => { cancelled = true; handle?.remove(); };
  }, [router]);
  return null;
}

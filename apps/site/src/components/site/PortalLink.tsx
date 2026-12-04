import Link from "next/link";
import type { ComponentProps } from "react";

/**
 * Link do portal público (Módulo 1, ajuste após revisão: economia de recursos). Igual ao `next/link`, mas SEM prefetch
 * automático por padrão: cartões, listagens, paginação, edições e menus não geram requisições especulativas ao servidor
 * (nem consultas ao Supabase para páginas ainda fora do cache) só por aparecerem na tela ou pelo mouse passar por cima.
 * A navegação continua sendo do lado do cliente (sem recarregar a página; CSS/JS/fontes já baixados são reaproveitados).
 * Para reativar num link específico, passe `prefetch` explicitamente.
 */
export default function PortalLink({ prefetch = false, ...props }: ComponentProps<typeof Link>) {
  return <Link prefetch={prefetch} {...props} />;
}

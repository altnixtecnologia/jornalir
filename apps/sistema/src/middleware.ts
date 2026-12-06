import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { isLocalPreviewEnabled } from "./lib/auth/localPreview";
import { canEnterStaffPanel } from "./lib/auth/staffAccessPolicy";
import { afterLoginDestination, loginUrl } from "./lib/session/safeNext";
import { NFSE_AVAILABLE_IN_THIS_RELEASE, NFSE_PREPARATION_ACCESS_IN_THIS_RELEASE } from "./lib/release/releasePolicy";
import { isRestrictedSefinEnvironment, restrictedSefinEnvironmentFromServer } from "./lib/nfse/restrictedSefinGate";
import {
  MATERIAS_LIST_PATHNAME,
  MATERIAS_SORT_HEADER,
  materiasSortFromMetadata,
  serializeMateriasSortPreference,
} from "./lib/editorial/materiasSortPreference";

/**
 * Proteção real de `/sistema/*` — server-side, antes de qualquer conteúdo
 * ser renderizado (Fase 20). `AuthGate` (client) continua existindo só
 * para UX (evita um flash de conteúdo enquanto o React hidrata), mas quem
 * de fato barra o acesso é este middleware: roda no servidor, numa
 * requisição que o navegador não consegue pular ou adulterar.
 *
 * `getUser()` (não `getSession()`) — valida o token contra o servidor de
 * Auth do Supabase a cada requisição, em vez de confiar cegamente no que
 * está no cookie. É a diferença entre "alguém tem um cookie" e "esse
 * cookie corresponde a uma sessão real e válida agora".
 */
export async function middleware(request: NextRequest): Promise<NextResponse> {
  let response = NextResponse.next({ request });

  // Visualização local do painel (ver lib/auth/localPreview.ts): só vale
  // com NODE_ENV=development E SYSTEM_LOCAL_PREVIEW=1 ao mesmo tempo — em
  // qualquer outro caso esta função retorna false e a Auth real abaixo
  // continua idêntica a antes.
  if (isLocalPreviewEnabled()) {
    return response;
  }

  // A TV possui autorização própria, revogável e restrita à Pauta.
  // O Server Component valida cookie de dispositivo ou sessão de funcionário.
  // NENHUMA outra rota do sistema deixa de exigir login.
  if(request.nextUrl.pathname==="/tv/pauta")return response;

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !publishableKey) {
    // Sem autenticação configurada NUNCA renderizar dados protegidos.
    // O login público continua disponível para diagnóstico.
    return request.nextUrl.pathname.startsWith("/sistema") ||
      request.nextUrl.pathname.startsWith("/agenda") ||
      request.nextUrl.pathname.startsWith("/tv")
      ? NextResponse.json({ error: "Autenticação do painel indisponível." },
        { status: 503, headers: { "Cache-Control": "no-store" } })
      : response;
  }

  const supabase = createServerClient(url, publishableKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
      },
    },
  });

  const {
    data: { user },
  } = await supabase.auth.getUser();

  const { pathname } = request.nextUrl;
  const isProtected = pathname.startsWith("/sistema") || pathname.startsWith("/agenda") || pathname.startsWith("/tv");
  const isLogin = pathname === "/login";

  if (isProtected || (isLogin && user)) {
    const { data: profile, error: profileError } = user
      ? await supabase.from("profiles")
        .select("active,role").eq("id",user.id).maybeSingle()
      : { data:null,error:null };
    // A confirmação do email vem do Auth real, não de user_metadata.
    const {data:authorized,error:authzError}=user && profile?.active &&
      user.email_confirmed_at
      ? await supabase.rpc("is_active_staff")
      : {data:false,error:null};
    const eligible=canEnterStaffPanel({
      authenticated:Boolean(user),
      emailConfirmed:Boolean(user?.email_confirmed_at),
      profileActive:Boolean(profile?.active&&!profileError),
      role:profile?.role??null,
      databaseStaffApproved:authorized===true && !authzError,
    });

    if (isLogin) {
      // Conta inativa/não confirmada pode abrir o login, sem loop.
      // Continuar de onde parou: só caminho interno do painel (safeNext); a permissão é validada de novo na chegada.
      if (eligible) return NextResponse.redirect(new URL(afterLoginDestination(request.nextUrl.searchParams.get("next")),request.url));
      return response;
    }
    if (!eligible) {
      const reason=!user?"sessao":!user.email_confirmed_at?"pendente":"inativo";
      return NextResponse.redirect(new URL(loginUrl(reason,pathname+request.nextUrl.search),request.url));
    }

    // Módulo desligado: negar acesso por URL, não apenas esconder no menu.
    const privileged=profile?.role==="owner"||profile?.role==="admin";
    const matches=(prefix:string):boolean =>
      pathname===prefix||pathname.startsWith(prefix+"/");
    // Preparacao: owner/admin pode usar configuracao, perfis e rascunhos.
    // Operadores continuam SEM acesso ao modulo inteiro, e a emissao
    // real segue bloqueada por Server Actions + provider fail-closed.
    const isNfseConfigPath = matches("/sistema/nfse/configuracoes");
    const nfseRestricted = isRestrictedSefinEnvironment(restrictedSefinEnvironmentFromServer());
    if (matches("/sistema/nfse") && !NFSE_AVAILABLE_IN_THIS_RELEASE && !nfseRestricted) {
      if (!privileged || (!NFSE_PREPARATION_ACCESS_IN_THIS_RELEASE && !isNfseConfigPath)) {
        return NextResponse.redirect(new URL("/sistema?modulo=nfse-adiado", request.url), 303);
      }
    }
    // Configurações: acesso por módulo apenas à página inicial e às
    // funcionalidades com verificação individual. Rotas sensíveis e
    // qualquer nova rota futura continuam exclusivas da administração.
    const auditPath = matches("/sistema/configuracoes/auditoria");
    if (auditPath && !privileged) {
      const { data: canAudit, error: auditError } = await supabase.rpc("can_read_audit_log");
      if (auditError || canAudit !== true) {
        return NextResponse.redirect(new URL("/sistema?erro=sem-permissao", request.url), 303);
      }
    }
    const operatorSettingsPath = pathname === "/sistema/configuracoes"
      || matches("/sistema/configuracoes/patrocinadores")
      || matches("/sistema/configuracoes/valores-assine")
      || matches("/sistema/configuracoes/modelos-contratos")
      || auditPath;
    const adminOnly = matches("/sistema/usuarios") || matches("/sistema/nfse")
      || (matches("/sistema/configuracoes") && !operatorSettingsPath);
    if (adminOnly && !privileged) {
      return NextResponse.redirect(new URL("/sistema?erro=sem-permissao", request.url), 303);
    }
    let moduleKey:string|null=null;
    if (matches("/sistema/configuracoes") && !auditPath) moduleKey="configuracoes";
    else if(matches("/sistema/financeiro")) moduleKey="financeiro";
    else if(matches("/sistema/editorial")) moduleKey="editorial";
    else if(matches("/sistema/clientes")) moduleKey="clientes";
    else if(matches("/sistema/assinaturas")) moduleKey="assinaturas";
    else if(matches("/sistema/patrocinadores")) moduleKey="configuracoes";
    else if(matches("/sistema/publicidade")||matches("/sistema/anuncios")) moduleKey="publicidade";
    else if(matches("/sistema/aniversariantes")) moduleKey="aniversariantes";
    else if(matches("/tv/pauta")) moduleKey="pauta";
    else if(matches("/sistema/agenda")||matches("/agenda")){
      moduleKey=request.nextUrl.searchParams.get("view")==="pauta"?"pauta":"agenda";
    }
    if(moduleKey&&!privileged){
      const {data:allowed,error:permissionError}=await supabase.rpc(
        "staff_can_see_module",{p_module:moduleKey},
      );
      if(permissionError||allowed!==true){
        return NextResponse.redirect(new URL("/sistema?erro=sem-permissao",request.url),303);
      }
    }
  }

  // Listagem de Matérias: repassa a ordenação padrão salva pelo usuário (user_metadata) ao Server Component, reaproveitando
  // o `getUser()` acima — nenhuma consulta adicional. O valor do cliente é sempre substituído (nunca confiado).
  if (pathname === MATERIAS_LIST_PATHNAME && user) {
    const headers = new Headers(request.headers);
    headers.set(MATERIAS_SORT_HEADER, serializeMateriasSortPreference(materiasSortFromMetadata(user.user_metadata)));
    const forwarded = NextResponse.next({ request: { headers } });
    // Preserva os cookies de sessão eventualmente renovados pelo getUser().
    response.cookies.getAll().forEach((cookie) => forwarded.cookies.set(cookie));
    return forwarded;
  }

  return response;
}

export const config = {
  matcher: ["/sistema/:path*", "/agenda/:path*", "/tv/:path*", "/login"],
};

import { NextResponse } from "next/server";
import { findMunicipalityIbgeCode, type IbgeMunicipality } from "../../../../features/aniversariantes/municipalityAutocomplete";

/**
 * Código IBGE do município a partir de nome + UF (catálogo oficial do IBGE, em cache de 7 dias no servidor, a mesma
 * consulta de /api/localidades/municipios). Só leitura: não usa banco nem dado pessoal, e devolve só o código de 7 dígitos.
 * Usado para completar o cadastro quando o CEP não trouxe o código; ninguém precisa conhecê-lo ou digitá-lo.
 */
export async function GET(request: Request): Promise<NextResponse> {
  const { searchParams } = new URL(request.url);
  const city = (searchParams.get("city") ?? "").slice(0, 80);
  const uf = (searchParams.get("uf") ?? "").slice(0, 2);
  if (city.trim().length < 2 || !/^[A-Za-z]{2}$/.test(uf)) return NextResponse.json({ ibgeCode: null });
  try {
    const result = await fetch(
      "https://servicodados.ibge.gov.br/api/v1/localidades/municipios?view=nivelado",
      { next: { revalidate: 604800 }, signal: AbortSignal.timeout(12000) },
    );
    if (!result.ok) throw new Error("IBGE indisponível");
    const data: unknown = await result.json();
    if (!Array.isArray(data) || data.length < 5000) throw new Error("Resposta do IBGE inválida");
    return NextResponse.json({ ibgeCode: findMunicipalityIbgeCode(data as IbgeMunicipality[], city, uf) }, {
      headers: { "Cache-Control": "private, max-age=3600" },
    });
  } catch {
    return NextResponse.json({ error: "Não foi possível consultar o IBGE agora." }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}

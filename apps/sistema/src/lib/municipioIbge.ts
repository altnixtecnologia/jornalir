/** Resolve o código IBGE pelo nome do município + UF (rota interna /api/localidades/municipio-ibge). Nunca lança: null = sem resultado. */
export async function lookupMunicipalityIbge(city: string, uf: string, signal?: AbortSignal): Promise<string | null> {
  const name = city.trim();
  const state = uf.trim().toUpperCase();
  if (name.length < 2 || !/^[A-Z]{2}$/.test(state)) return null;
  try {
    const response = await fetch(`/api/localidades/municipio-ibge?city=${encodeURIComponent(name)}&uf=${state}`, { signal });
    if (!response.ok) return null;
    const data = (await response.json()) as { ibgeCode?: unknown };
    return typeof data.ibgeCode === "string" && /^[0-9]{7}$/.test(data.ibgeCode) ? data.ibgeCode : null;
  } catch {
    return null;
  }
}

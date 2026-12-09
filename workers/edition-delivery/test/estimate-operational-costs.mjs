// Modelo local conservador de uma sessão: primeira página (24 capas) +
// leitura de quatro blocos PDF de 512 KiB. Não chama rede nem produção.
const DAYS = 30;
const COVER_REQUESTS = 24;
const PDF_REQUESTS = 4;
const REQUESTS_PER_ACCESS = COVER_REQUESTS + PDF_REQUESTS;
const R2_BYTES_PER_ACCESS = 2_359_296 + 2_097_152;
const VERCEL_METADATA_BYTES_PER_ACCESS = 9_939 + 429;
const SUPABASE_RESPONSE_BYTES_LOW = 256;
const SUPABASE_RESPONSE_BYTES_HIGH = 1_024;
const scenarios = [100, 1_000, 10_000];

function gib(bytes) {
  return Number((bytes / 1024 ** 3).toFixed(3));
}

const estimates = scenarios.map((accessesPerDay) => {
  const dailyRequests = accessesPerDay * REQUESTS_PER_ACCESS;
  const monthlyRequests = dailyRequests * DAYS;
  return {
    accessesPerDay,
    workerRequestsPerDay: dailyRequests,
    supabaseAuthorizationQueriesPerDay: dailyRequests,
    r2ClassBPerMonth: monthlyRequests,
    r2DeliveryGiBPerMonth: gib(R2_BYTES_PER_ACCESS * accessesPerDay * DAYS),
    vercelMetadataGiBPerMonth: gib(VERCEL_METADATA_BYTES_PER_ACCESS * accessesPerDay * DAYS),
    supabaseDatabaseEgressGiBPerMonth: {
      low: gib(monthlyRequests * SUPABASE_RESPONSE_BYTES_LOW),
      high: gib(monthlyRequests * SUPABASE_RESPONSE_BYTES_HIGH),
    },
    cloudflareFreeWorkerThreshold: dailyRequests <= 100_000 ? "within" : "exceeded",
    r2FreeClassBThreshold: monthlyRequests <= 10_000_000 ? "within" : "exceeded",
  };
});

console.log(JSON.stringify({
  assumptions: {
    days: DAYS,
    coversPerAccess: COVER_REQUESTS,
    pdfChunksPerAccess: PDF_REQUESTS,
    workerAndAuthorizationRequestsPerAccess: REQUESTS_PER_ACCESS,
    note: "Supabase egress is a payload range, not a measured production response.",
  },
  estimates,
}, null, 2));

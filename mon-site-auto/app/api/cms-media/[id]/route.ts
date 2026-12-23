import { getCmsSource, getSynergyDeliveryConfig } from "@/lib/cms/config";
import { CMS_MEDIA_DEFAULT_WIDTH, isCmsMediaWidth, type CmsMediaWidth } from "@/lib/cms-media-variants";
import { cmsMediaTag, vehicleMediaTag } from "@/lib/cms/tags";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
// Durée totale inchangée (10 s), répartie sur deux tentatives : un appel resté
// bloqué, ou une erreur 5xx passagère, laisse le temps d'en refaire un. Jamais
// de nouvelle tentative sur un 4xx (404 = image retirée, 429 = limite de débit).
const UPSTREAM_TIMEOUT_MS = 10_000;
const FIRST_ATTEMPT_TIMEOUT_MS = 5_000;
const RETRY_DELAY_MS = 250;
// Une heure, navigateur comme CDN Vercel. La purge par tag à chaque écriture
// retire l'image bien avant ; cette heure borne l'exposition d'une image
// dépubliée si la notification de Synergy et sa nouvelle tentative échouaient
// toutes deux. Volontairement SANS stale-while-revalidate ni stale-if-error :
// une entrée expirée n'est jamais resservie, même si l'origine est en erreur.
const BROWSER_CACHE = "public, max-age=3600";
const CDN_CACHE = "max-age=3600";
const NO_SHARED_CACHE = "private, no-store";

export const dynamic = "force-dynamic";

/** `?w=` canonique (une des largeurs du jeu fermé) ou absent ; toute autre forme -> null. */
function canonicalWidth(url: URL): CmsMediaWidth | null {
  const keys = [...url.searchParams.keys()];
  if (keys.length === 0) return CMS_MEDIA_DEFAULT_WIDTH;
  if (keys.length !== 1 || keys[0] !== "w") return null;
  const raw = url.searchParams.get("w") ?? "";
  const width = Number(raw);
  return isCmsMediaWidth(width) && String(width) === raw ? width : null;
}

/** Demande l'image à Synergy, avec une seule nouvelle tentative si la première est bloquée ou en 5xx. */
async function fetchUpstream(url: string, token: string): Promise<Response> {
  const total = AbortSignal.timeout(UPSTREAM_TIMEOUT_MS);
  const attempt = (signal: AbortSignal) =>
    fetch(url, { headers: { Authorization: `Bearer ${token}`, Accept: "image/*" }, cache: "no-store", signal });

  // Ne borne que l'attente des en-têtes : une image en cours de réception n'est
  // pas coupée à 5 s.
  const first = new AbortController();
  const timer = setTimeout(() => first.abort(), FIRST_ATTEMPT_TIMEOUT_MS);
  try {
    const response = await attempt(AbortSignal.any([total, first.signal]));
    if (response.status < 500) return response;
    await response.body?.cancel().catch(() => undefined);
  } catch {
    // Délai dépassé ou réseau : la seconde tentative décide du résultat.
  } finally {
    clearTimeout(timer);
  }
  await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS));
  return attempt(total);
}

/**
 * Relaie une image publiée de Synergy (jeton côté serveur uniquement) en
 * variante WebP (`?w=`, voir lib/cms-media-variants.ts), et la fait garder par
 * le CDN Vercel : la requête du navigateur ne porte pas d'`Authorization`, donc
 * cette réponse, contrairement à celle de Synergy, est cachable.
 *
 * Invalidation -- aucune image devenue privée ne reste servie :
 *  - tags posés d'après Synergy (`X-Cms-Vehicle-Ids` : tous les véhicules qui
 *    utilisent l'image), jamais d'après l'URL ; par identifiant, donc
 *    insensibles à un changement de slug ;
 *  - chaque écriture sur un véhicule (images, dépublication, archivage,
 *    suppression, contenu, slug) notifie /api/cms/revalidate avec son
 *    identifiant, qui purge ce tag : la requête suivante redemande à Synergy,
 *    qui répond 404 si l'image n'est plus publiée (jamais mis en cache) ;
 *  - sans tag exploitable, la réponse n'est PAS mise en cache partagé ;
 *  - une seule URL par image et par largeur (paramètres non canoniques refusés),
 *    et l'optimiseur /_next/image refuse ces URL (images.localPatterns) ;
 *  - filet : une heure de cache au plus si une notification se perdait, sans
 *    jamais resservir une entrée expirée (ni stale-while-revalidate, ni
 *    stale-if-error) ; une erreur de l'origine n'est jamais mise en cache.
 * Un remplacement d'image crée un NOUVEL id côté Synergy (donc une nouvelle URL).
 */
export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const width = canonicalWidth(new URL(request.url));
  if (getCmsSource() !== "supabase" || !UUID_PATTERN.test(id) || width === null) {
    return new Response("Not found", { status: 404 });
  }

  try {
    const { baseUrl, token } = getSynergyDeliveryConfig();
    const upstream = await fetchUpstream(`${baseUrl}/api/public/cms/media/${id}?w=${width}`, token);
    const contentType = upstream.headers.get("content-type") ?? "";
    if (!upstream.ok || !upstream.body || !contentType.startsWith("image/")) {
      return new Response("Not found", { status: upstream.status === 404 ? 404 : 502 });
    }

    const vehicleIds = (upstream.headers.get("x-cms-vehicle-ids") ?? "")
      .split(",")
      .map((value) => value.trim())
      .filter((value) => UUID_PATTERN.test(value));
    const headers = new Headers({ "Content-Type": contentType, "X-Content-Type-Options": "nosniff" });
    if (vehicleIds.length > 0) {
      headers.set("Cache-Control", BROWSER_CACHE);
      headers.set("Vercel-CDN-Cache-Control", CDN_CACHE);
      headers.set("Vercel-Cache-Tag", [cmsMediaTag(), ...vehicleIds.map((vehicleId) => vehicleMediaTag(vehicleId))].join(","));
    } else {
      // Impossible de rattacher l'image à un véhicule, donc de la purger plus
      // tard : jamais dans un cache partagé.
      headers.set("Cache-Control", NO_SHARED_CACHE);
    }
    const contentLength = upstream.headers.get("content-length");
    const etag = upstream.headers.get("etag");
    if (contentLength) headers.set("Content-Length", contentLength);
    if (etag) headers.set("ETag", etag);
    return new Response(upstream.body, { headers });
  } catch (error) {
    console.error("[cms-media] delivery failed", error instanceof Error ? error.message : "unknown");
    return new Response("Media unavailable", { status: 502 });
  }
}

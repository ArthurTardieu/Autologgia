import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { GET as getMedia } from "@/app/api/cms-media/[id]/route";

// Nouvelle tentative du relais d'images : bornée, et jamais sur une réponse 4xx.

const MEDIA_ID = "11111111-1111-4111-8111-111111111111";
const VEHICLE = "22222222-2222-4222-8222-222222222222";
const fetchMock = vi.fn<(url: string, init: { signal: AbortSignal }) => Promise<Response>>();
const savedEnv = { ...process.env };

const image = () =>
  new Response("WEBP", { status: 200, headers: { "content-type": "image/webp", "x-cms-vehicle-ids": VEHICLE } });
const media = () =>
  getMedia(new Request(`https://site.test/api/cms-media/${MEDIA_ID}?w=640`), { params: Promise.resolve({ id: MEDIA_ID }) });
/** Appel qui ne répond jamais, mais respecte l'annulation comme le vrai `fetch`. */
const stalled = (_url: string, init: { signal: AbortSignal }) =>
  new Promise<Response>((_resolve, reject) => {
    init.signal.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
  });

beforeEach(() => {
  vi.useFakeTimers();
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  process.env.CMS_SOURCE = "supabase";
  process.env.SYNERGY_CMS_API_URL = "https://synergy.example";
  process.env.SYNERGY_CMS_DELIVERY_TOKEN = "t".repeat(43);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  process.env = { ...savedEnv };
});

describe("GET /api/cms-media/[id] : nouvelle tentative", () => {
  it.each([500, 502, 503, 504])("5xx passager (%i) puis succès -> 200, mis en cache normalement", async (status) => {
    fetchMock.mockResolvedValueOnce(new Response("err", { status })).mockResolvedValueOnce(image());
    const pending = media();
    await vi.advanceTimersByTimeAsync(300);
    const response = await pending;
    expect(response.status).toBe(200);
    expect(await response.text()).toBe("WEBP");
    expect(response.headers.get("cache-control")).toBe("public, max-age=3600");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("premier appel bloqué : abandonné à 5 s, le second aboutit", async () => {
    fetchMock.mockImplementationOnce(stalled).mockResolvedValueOnce(image());
    const pending = media();
    await vi.advanceTimersByTimeAsync(4_900);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(400);
    expect((await pending).status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("une réponse arrivée à temps n'est plus coupée par la limite de 5 s", async () => {
    fetchMock.mockResolvedValueOnce(image());
    const response = await media();
    await vi.advanceTimersByTimeAsync(6_000);
    expect(fetchMock.mock.calls[0][1].signal.aborted).toBe(false);
    expect(await response.text()).toBe("WEBP");
  });

  it("panne durable : deux appels au plus, 502 jamais mis en cache", async () => {
    fetchMock.mockImplementation(async () => new Response("err", { status: 503 }));
    const pending = media();
    await vi.advanceTimersByTimeAsync(300);
    const response = await pending;
    expect(response.status).toBe(502);
    expect(response.headers.get("cache-control") ?? "").not.toMatch(/max-age|public/);
    expect(response.headers.get("vercel-cdn-cache-control")).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it.each([401, 404, 429])("réponse %i : aucune nouvelle tentative", async (status) => {
    fetchMock.mockImplementation(async () => new Response("no", { status }));
    await media();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

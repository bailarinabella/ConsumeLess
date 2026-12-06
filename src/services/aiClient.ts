import {
  isGarmentActive,
  type Garment,
  type GarmentAIAnalysisResult,
  type OutfitAIResult,
  type OutfitGenerationCriteria,
  type OutfitVisualizationAIResult,
  type PurchaseIdentifiedAttributes,
  type PurchaseReflectionAIResult,
  type PurchaseReflectionAnswers,
  type SecondLifeListingAIResult,
  type UserProfile,
  type VisualReferencesAIResult,
  type VisualStyleSummary,
  type WaitlistItem,
  type WaitlistReflectionAIResult,
} from '../types/domain';
import { computeTextHash } from '../utils/image';
import { getUsesLast30Days } from '../utils/stats';

export interface AIHealthStatus {
  ok: boolean;
  aiAvailable: boolean;
  model: string;
  visionModel?: string;
  imageModel?: string;
  imageGenerationAvailable?: boolean;
  imageGenerationReason?: string;
}

let sessionImageGenBlockedReason: string | null = null;

export interface AIRequestOptions {
  signal?: AbortSignal;
  timeoutMs?: number;
  imageHash?: string | null;
  forceRefresh?: boolean;
}

export class UserCancelledAIError extends Error {
  constructor(message = 'Análisis cancelado por el usuario.') {
    super(message);
    this.name = 'AbortError';
  }
}

export const DEFAULT_AI_TIMEOUT_MS = 25_000;
const MAX_CACHE_ENTRIES = 30;

const garmentAnalysisCache = new Map<string, GarmentAIAnalysisResult>();
const purchaseIdentifyCache = new Map<string, PurchaseIdentifiedAttributes>();

function setBoundedCache<T>(cache: Map<string, T>, key: string, value: T) {
  if (cache.has(key)) {
    cache.delete(key);
  } else if (cache.size >= MAX_CACHE_ENTRIES) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  cache.set(key, value);
}

export function isAbortError(err: unknown): boolean {
  return (
    err instanceof UserCancelledAIError ||
    (err instanceof DOMException && err.name === 'AbortError') ||
    (err instanceof Error && err.name === 'AbortError')
  );
}

async function postJson<T>(
  url: string,
  body: unknown,
  options: Pick<AIRequestOptions, 'signal' | 'timeoutMs'> = {},
): Promise<T> {
  const timeoutMs = options.timeoutMs ?? DEFAULT_AI_TIMEOUT_MS;
  const controller = new AbortController();
  let timedOut = false;

  const onExternalAbort = () => controller.abort();
  if (options.signal) {
    if (options.signal.aborted) {
      throw new UserCancelledAIError();
    }
    options.signal.addEventListener('abort', onExternalAbort, { once: true });
  }

  const timer = window.setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(
        typeof data?.error === 'string' && data.error
          ? data.error
          : `Error de servidor (${res.status}) al consultar el servicio de IA.`,
      );
    }
    return data.result as T;
  } catch (err) {
    if (timedOut) {
      throw new Error(
        `La solicitud tardó demasiado (más de ${Math.round(timeoutMs / 1000)} s). Puedes reintentar o continuar manualmente conservando tu fotografía.`,
      );
    }
    if (options.signal?.aborted || isAbortError(err)) {
      throw new UserCancelledAIError();
    }
    if (err instanceof TypeError) {
      throw new Error(
        'No se pudo conectar con el servidor de ConsumeLess. Verifica tu conexión o continúa manualmente.',
      );
    }
    throw err instanceof Error
      ? err
      : new Error('No fue posible completar la solicitud a Gemini.');
  } finally {
    window.clearTimeout(timer);
    options.signal?.removeEventListener('abort', onExternalAbort);
  }
}

export async function checkAIHealth(): Promise<AIHealthStatus> {
  try {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 5_000);
    try {
      const res = await fetch('/api/health', { signal: controller.signal });
      if (!res.ok) {
        return {
          ok: false,
          aiAvailable: false,
          model: 'gemini-3.1-flash-lite',
          imageGenerationAvailable: false,
        };
      }
      const status = (await res.json()) as AIHealthStatus;
      if (status.imageGenerationAvailable === false) {
        sessionImageGenBlockedReason =
          status.imageGenerationReason ||
          'No hay un modelo gratuito de generación de imágenes habilitado en el entorno actual.';
      } else if (status.imageGenerationAvailable === true) {
        sessionImageGenBlockedReason = null;
      }
      return status;
    } finally {
      window.clearTimeout(timer);
    }
  } catch {
    return {
      ok: false,
      aiAvailable: false,
      model: 'gemini-3.1-flash-lite',
      imageGenerationAvailable: false,
    };
  }
}

export function compactGarmentForAI(g: Garment) {
  return {
    id: g.id,
    nombre: g.nombre,
    categoria: g.categoria,
    tipoPrenda: g.tipoPrenda,
    color: g.color,
    colores: g.colores,
    estampado: g.estampado,
    estilo: g.estilo,
    ajuste: g.ajuste,
    material: g.material || '',
    temporadas: g.temporadas,
    ocasiones: g.ocasiones,
    comodidad: g.comodidad,
    usosTotal: g.log.length,
    usos30d: getUsesLast30Days(g),
  };
}

export function compactProfileForAI(profile: UserProfile, includeProfile: boolean) {
  const allStyles = Array.from(
    new Set([...(profile.estilos || []), ...(profile.estilosPersonalizados || [])]),
  );
  if (!includeProfile) {
    return {
      estilos: allStyles,
      prioridadVestir: profile.prioridadVestir,
    };
  }
  const compact: Record<string, unknown> = {
    estilos: allStyles,
    estilosPersonalizados: profile.estilosPersonalizados || [],
    coloresFavoritos: profile.coloresFavoritos,
    coloresEvitar: profile.coloresEvitar,
    coloresPersonalizados: (profile.coloresPersonalizados || []).map((c) => c.nombre),
    preferenciasPersonalizadas: profile.preferenciasPersonalizadas || [],
    ajustesPreferidos: profile.ajustesPreferidos || [],
    prioridadVestir: profile.prioridadVestir,
    ocasionesFrecuentes: profile.ocasionesFrecuentes,
  };
  if (profile.estatura?.trim()) compact.estatura = profile.estatura.trim();
  if (profile.estiloDeVida?.trim()) compact.estiloDeVida = profile.estiloDeVida.trim();
  if (profile.climaPredominante) compact.climaPredominante = profile.climaPredominante;
  if (profile.actividadesHabituales?.length) {
    compact.actividadesHabituales = profile.actividadesHabituales;
  }
  if (profile.materialesPreferidos?.length) {
    compact.materialesPreferidos = profile.materialesPreferidos;
  }
  if (profile.materialesEvitados?.length) {
    compact.materialesEvitados = profile.materialesEvitados;
  }
  if (profile.estampadosFavoritos?.length) {
    compact.estampadosFavoritos = profile.estampadosFavoritos;
  }
  if (profile.escotesPreferidos?.length) {
    compact.escotesPreferidos = profile.escotesPreferidos;
  }
  if (profile.mangasPreferidas?.length) {
    compact.mangasPreferidas = profile.mangasPreferidas;
  }
  if (profile.cortesSiluetasPreferidos?.length) {
    compact.cortesSiluetasPreferidos = profile.cortesSiluetasPreferidos;
  }
  if (profile.calzadoPreferido?.length) {
    compact.calzadoPreferido = profile.calzadoPreferido;
  }
  if (profile.accesoriosPreferidos?.length) {
    compact.accesoriosPreferidos = profile.accesoriosPreferidos;
  }
  if (profile.detallesEsteticosFavoritos?.length) {
    compact.detallesEsteticosFavoritos = profile.detallesEsteticosFavoritos;
  }
  if (profile.detallesEsteticosEvitar?.length) {
    compact.detallesEsteticosEvitar = profile.detallesEsteticosEvitar;
  }
  if (profile.descripcionGustos?.trim()) {
    compact.descripcionGustos = profile.descripcionGustos.trim();
  }
  if (profile.proporcionesNotas?.trim()) {
    compact.proporcionesNotas = profile.proporcionesNotas.trim();
  }
  return compact;
}

export async function analyzeGarmentPhotoWithAI(
  imageDataUrl: string,
  consented: boolean,
  options: AIRequestOptions = {},
): Promise<{ result: GarmentAIAnalysisResult; fromCache: boolean; hash: string }> {
  const hash = options.imageHash || (await computeTextHash(imageDataUrl));
  if (!options.forceRefresh) {
    const cached = garmentAnalysisCache.get(hash);
    if (cached) {
      return { result: cached, fromCache: true, hash };
    }
  }

  const result = await postJson<GarmentAIAnalysisResult>(
    '/api/ai/analyze-garment',
    {
      imageDataUrl,
      consented,
    },
    options,
  );
  setBoundedCache(garmentAnalysisCache, hash, result);
  return { result, fromCache: false, hash };
}

export async function generateOutfitWithAI(params: {
  garments: Garment[];
  profile: UserProfile;
  includeProfile: boolean;
  visualSummary?: VisualStyleSummary;
  criteria: OutfitGenerationCriteria;
  previousSignatures: string[];
  consented: boolean;
  signal?: AbortSignal;
}): Promise<OutfitAIResult> {
  const active = params.garments.filter((g) => isGarmentActive(g)).map(compactGarmentForAI);
  return await postJson<OutfitAIResult>(
    '/api/ai/generate-outfit',
    {
      inventory: active,
      preferences: compactProfileForAI(params.profile, params.includeProfile),
      visualSummary:
        params.includeProfile && params.visualSummary?.confirmado
          ? params.visualSummary
          : undefined,
      criteria: params.criteria,
      previousSignatures: params.previousSignatures,
      consented: params.consented,
    },
    { signal: params.signal, timeoutMs: 28_000 },
  );
}

export async function identifyPurchaseWithAI(params: {
  description: string;
  imageDataUrl: string | null;
  imageHash?: string | null;
  consented: boolean;
  signal?: AbortSignal;
  forceRefresh?: boolean;
}): Promise<{ result: PurchaseIdentifiedAttributes; fromCache: boolean }> {
  const imgKey = params.imageDataUrl
    ? params.imageHash || (await computeTextHash(params.imageDataUrl))
    : 'noimg';
  const cacheKey = `${params.description.trim().toLowerCase()}::${imgKey}`;

  if (!params.forceRefresh) {
    const cached = purchaseIdentifyCache.get(cacheKey);
    if (cached) {
      return { result: cached, fromCache: true };
    }
  }

  const result = await postJson<PurchaseIdentifiedAttributes>(
    '/api/ai/evaluate-purchase-identify',
    {
      description: params.description,
      imageDataUrl: params.imageDataUrl,
      consented: params.consented,
    },
    { signal: params.signal },
  );
  setBoundedCache(purchaseIdentifyCache, cacheKey, result);
  return { result, fromCache: false };
}

export async function reflectPurchaseWithAI(params: {
  candidate: PurchaseIdentifiedAttributes;
  price: number | null;
  similarGarments: Array<{
    garment: Garment;
    matchType?: 'similar' | 'alternative';
    score: number;
    reasons: string[];
  }>;
  answers: PurchaseReflectionAnswers;
  profile: UserProfile;
  includeProfile: boolean;
  consented: boolean;
  signal?: AbortSignal;
}): Promise<PurchaseReflectionAIResult> {
  const res = await postJson<PurchaseReflectionAIResult>(
    '/api/ai/evaluate-purchase-reflect',
    {
      candidate: params.candidate,
      price: params.price,
      similarItems: params.similarGarments.map((m) => ({
        ...compactGarmentForAI(m.garment),
        nivelSimilitud:
          m.matchType === 'alternative' ? 'alternativa_funcional' : 'similar',
        puntajeSimilitud: m.score,
        razonesSimilitud: m.reasons,
      })),
      answers: params.answers,
      profileContext: params.includeProfile
        ? compactProfileForAI(params.profile, true)
        : undefined,
      consented: params.consented,
    },
    { signal: params.signal, timeoutMs: 28_000 },
  );
  if (!res || !Array.isArray(res.observaciones) || res.observaciones.length === 0) {
    throw new Error('Gemini no devolvió observaciones válidas. Puedes volver a intentarlo.');
  }
  return {
    observaciones: res.observaciones,
    preguntasReflexion: Array.isArray(res.preguntasReflexion) ? res.preguntasReflexion : [],
  };
}

export async function generateWaitlistReflectionWithAI(params: {
  waitlistItem: WaitlistItem;
  garments: Garment[];
  profile: UserProfile;
  includeProfile: boolean;
  consented: boolean;
  signal?: AbortSignal;
}): Promise<WaitlistReflectionAIResult> {
  const active = params.garments.filter((g) => isGarmentActive(g)).map(compactGarmentForAI);
  return await postJson<WaitlistReflectionAIResult>(
    '/api/ai/waitlist-reflection',
    {
      waitlistItem: {
        nombre: params.waitlistItem.nombre,
        categoria: params.waitlistItem.categoria,
        tipoPrenda: params.waitlistItem.tipoPrenda,
        color: params.waitlistItem.color,
        estilo: params.waitlistItem.estilo,
        funcion: params.waitlistItem.funcion,
        precio: params.waitlistItem.precio,
        notasReflexion: params.waitlistItem.notasReflexion,
      },
      inventory: active,
      preferences: params.includeProfile ? compactProfileForAI(params.profile, true) : undefined,
      consented: params.consented,
    },
    { signal: params.signal, timeoutMs: 28_000 },
  );
}

export async function analyzeVisualReferencesWithAI(params: {
  images: string[];
  notes?: string;
  consented: boolean;
  signal?: AbortSignal;
}): Promise<VisualReferencesAIResult> {
  return await postJson<VisualReferencesAIResult>(
    '/api/ai/analyze-visual-references',
    {
      images: params.images,
      notes: params.notes || '',
      consented: params.consented,
    },
    { signal: params.signal, timeoutMs: 30_000 },
  );
}

export async function visualizeOutfitWithAI(params: {
  items: Array<{
    nombre: string;
    categoria: string;
    tipoPrenda?: string;
    color?: string;
    estampado?: string;
    ajuste?: string;
    imageDataUrl?: string | null;
  }>;
  criteria: {
    estilo?: string;
    ocasion?: string;
    clima?: string;
  };
  consented: boolean;
  signal?: AbortSignal;
}): Promise<OutfitVisualizationAIResult> {
  if (sessionImageGenBlockedReason) {
    return {
      available: false,
      imageDataUrl: null,
      disclaimer: '',
      fallbackReason: sessionImageGenBlockedReason,
    };
  }

  const res = await postJson<OutfitVisualizationAIResult>(
    '/api/ai/visualize-outfit',
    {
      items: params.items,
      criteria: params.criteria,
      consented: params.consented,
    },
    { signal: params.signal, timeoutMs: 32_000 },
  );

  if (!res.available) {
    sessionImageGenBlockedReason =
      res.fallbackReason ||
      'No hay un modelo gratuito de generación de imágenes disponible en este entorno.';
  }

  return res;
}

export async function generateSecondLifeListingWithAI(params: {
  garment: Garment;
  actionGoal: 'reutilizar' | 'reparar' | 'donar' | 'intercambiar' | 'vender';
  userCondition: string;
  imageDataUrl?: string | null;
  consented: boolean;
  signal?: AbortSignal;
}): Promise<SecondLifeListingAIResult> {
  return await postJson<SecondLifeListingAIResult>(
    '/api/ai/second-life-listing',
    {
      garment: {
        nombre: params.garment.nombre,
        categoria: params.garment.categoria,
        tipoPrenda: params.garment.tipoPrenda,
        color: params.garment.color,
        colores: params.garment.colores,
        estampado: params.garment.estampado,
        estilo: params.garment.estilo,
        ajuste: params.garment.ajuste,
        temporadas: params.garment.temporadas,
        ocasiones: params.garment.ocasiones,
        material: params.garment.material,
        talla: params.garment.talla,
        marca: params.garment.marca,
        notas: params.garment.notas,
      },
      actionGoal: params.actionGoal,
      userCondition: params.userCondition,
      imageDataUrl: params.imageDataUrl ?? null,
      consented: params.consented,
    },
    { signal: params.signal, timeoutMs: 28_000 },
  );
}

import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';

export const GEMINI_MODEL = 'gemini-3.1-flash-lite';
export const GEMINI_FAST_VISION_MODEL = 'gemini-3.1-flash-lite';
export const GEMINI_IMAGE_MODEL = 'gemini-3.1-flash-lite-image';
const DEFAULT_GEMINI_TIMEOUT_MS = 22_000;

interface ImageGenCircuitState {
  blocked: boolean;
  reason: string;
  blockedAt: number | null;
}

const imageGenCircuit: ImageGenCircuitState = {
  blocked: false,
  reason: '',
  blockedAt: null,
};

export function isImageGenerationEnabledByConfig(): boolean {
  return String(process.env.ENABLE_GEMINI_IMAGE_GENERATION || '').trim().toLowerCase() === 'true';
}

export function getImageGenerationCapability(): {
  available: boolean;
  configured: boolean;
  reason: string;
} {
  if (!isGeminiConfigured()) {
    return {
      available: false,
      configured: false,
      reason:
        'La clave de Gemini no está configurada en el servidor. ConsumeLess utiliza la composición visual tipo tablero de moda con tus fotografías originales.',
    };
  }
  if (!isImageGenerationEnabledByConfig()) {
    return {
      available: false,
      configured: false,
      reason:
        'No hay un modelo gratuito de generación de imágenes disponible en Gemini para el entorno actual (la generación gráfica requiere acceso de pago adicional). Mostramos el tablero estético con tus fotografías originales.',
    };
  }
  if (imageGenCircuit.blocked) {
    return {
      available: false,
      configured: true,
      reason: imageGenCircuit.reason,
    };
  }
  return { available: true, configured: true, reason: '' };
}

export class GeminiTimeoutError extends Error {
  constructor(message = 'La solicitud a Gemini superó el tiempo máximo de espera.') {
    super(message);
    this.name = 'GeminiTimeoutError';
  }
}

export class GeminiAbortedError extends Error {
  constructor(message = 'La solicitud fue cancelada.') {
    super(message);
    this.name = 'GeminiAbortedError';
  }
}

export function isGeminiConfigured(): boolean {
  const key = process.env.GEMINI_API_KEY;
  return Boolean(key && key.trim() && key !== 'MY_GEMINI_API_KEY');
}

export function getGeminiClient(): GoogleGenAI {
  if (!isGeminiConfigured()) {
    throw new Error(
      'La clave GEMINI_API_KEY no está configurada en el servidor. Puedes continuar usando las funciones manuales o configurarla en Ajustes > Secrets.',
    );
  }
  return new GoogleGenAI({
    apiKey: process.env.GEMINI_API_KEY,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function parseJsonPayload<T>(rawText: string): T {
  const cleaned = rawText
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  try {
    return JSON.parse(cleaned) as T;
  } catch {
    const firstBrace = cleaned.indexOf('{');
    const lastBrace = cleaned.lastIndexOf('}');
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      return JSON.parse(cleaned.slice(firstBrace, lastBrace + 1)) as T;
    }
    throw new Error('La respuesta de Gemini no tuvo formato JSON válido.');
  }
}

export function parseDataUrlImage(dataUrl: string): {
  mimeType: string;
  base64Data: string;
} {
  const match = /^data:(image\/(?:jpeg|jpg|png|webp));base64,([A-Za-z0-9+/=]+)$/i.exec(
    dataUrl.trim(),
  );
  if (!match) {
    throw new Error('Formato de imagen inválido. Se requiere JPEG, PNG o WEBP en base64.');
  }
  const mimeType = match[1].toLowerCase() === 'image/jpg' ? 'image/jpeg' : match[1].toLowerCase();
  const base64Data = match[2];
  if (base64Data.length > 8_000_000 || base64Data.length < 32) {
    throw new Error('La imagen es demasiado pequeña o excede el tamaño máximo permitido para análisis.');
  }

  const bytes = Buffer.from(base64Data, 'base64');
  if (bytes.length < 16) {
    throw new Error('El contenido binario de la imagen no es válido.');
  }

  const isJpeg = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  const isPng =
    bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
  const isWebp =
    bytes.subarray(0, 4).toString('ascii') === 'RIFF' &&
    bytes.subarray(8, 12).toString('ascii') === 'WEBP';

  if (
    (mimeType === 'image/jpeg' && !isJpeg) ||
    (mimeType === 'image/png' && !isPng) ||
    (mimeType === 'image/webp' && !isWebp)
  ) {
    throw new Error('El archivo no coincide con una imagen real válida (JPEG, PNG o WEBP).');
  }

  return { mimeType, base64Data };
}

export async function generateStructuredJson<T>(params: {
  model?: string;
  systemInstruction: string;
  parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }>;
  responseSchema: Record<string, unknown>;
  thinkingLevel?: ThinkingLevel;
  timeoutMs?: number;
  signal?: AbortSignal;
}): Promise<T> {
  const ai = getGeminiClient();
  const model = params.model || GEMINI_MODEL;
  const timeoutMs = params.timeoutMs ?? DEFAULT_GEMINI_TIMEOUT_MS;
  const startedAt = Date.now();

  let lastError: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    if (params.signal?.aborted) {
      throw new GeminiAbortedError();
    }

    const remainingMs = timeoutMs - (Date.now() - startedAt);
    if (remainingMs <= 1_500) {
      throw new GeminiTimeoutError();
    }

    const attemptController = new AbortController();
    let timedOut = false;

    const onParentAbort = () => attemptController.abort();
    params.signal?.addEventListener('abort', onParentAbort, { once: true });

    const timer = setTimeout(() => {
      timedOut = true;
      attemptController.abort();
    }, remainingMs);

    try {
      const abortPromise = new Promise<never>((_resolve, reject) => {
        if (attemptController.signal.aborted) {
          reject(timedOut ? new GeminiTimeoutError() : new GeminiAbortedError());
          return;
        }
        attemptController.signal.addEventListener(
          'abort',
          () => {
            reject(timedOut ? new GeminiTimeoutError() : new GeminiAbortedError());
          },
          { once: true },
        );
      });

      const resolvedThinking = params.thinkingLevel ?? ThinkingLevel.LOW;

      const sdkPromise = ai.models.generateContent({
        model,
        contents: { parts: params.parts },
        config: {
          abortSignal: attemptController.signal,
          systemInstruction: params.systemInstruction,
          responseMimeType: 'application/json',
          responseSchema: params.responseSchema as never,
          thinkingConfig: {
            thinkingLevel: resolvedThinking,
          },
        },
      });

      const response = await Promise.race([sdkPromise, abortPromise]);
      const rawText = (response.text ?? '').trim();
      if (!rawText) {
        throw new Error('Gemini devolvió una respuesta vacía.');
      }
      return parseJsonPayload<T>(rawText);
    } catch (err) {
      lastError = err;
      if (
        err instanceof GeminiTimeoutError ||
        err instanceof GeminiAbortedError ||
        timedOut ||
        params.signal?.aborted
      ) {
        throw timedOut ? new GeminiTimeoutError() : new GeminiAbortedError();
      }
      const msg = err instanceof Error ? err.message : String(err);
      if (/API_KEY_INVALID|PERMISSION_DENIED|403|400|NOT_FOUND|404/i.test(msg)) {
        break;
      }
      const elapsed = Date.now() - startedAt;
      if (attempt === 0 && elapsed < timeoutMs * 0.45) {
        await new Promise((r) => setTimeout(r, 300));
      } else {
        break;
      }
    } finally {
      clearTimeout(timer);
      params.signal?.removeEventListener('abort', onParentAbort);
    }
  }

  throw lastError instanceof Error ? lastError : new Error(String(lastError));
}

export async function generateOutfitImageWithGemini(params: {
  parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }>;
  timeoutMs?: number;
  signal?: AbortSignal;
}): Promise<{ available: boolean; imageDataUrl: string | null; fallbackReason?: string }> {
  const capability = getImageGenerationCapability();
  if (!capability.available) {
    return {
      available: false,
      imageDataUrl: null,
      fallbackReason: capability.reason,
    };
  }

  const ai = getGeminiClient();
  const timeoutMs = params.timeoutMs ?? 28_000;
  const controller = new AbortController();
  let timedOut = false;
  const onParentAbort = () => controller.abort();
  params.signal?.addEventListener('abort', onParentAbort, { once: true });

  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  try {
    const abortPromise = new Promise<never>((_resolve, reject) => {
      if (controller.signal.aborted) {
        reject(timedOut ? new GeminiTimeoutError() : new GeminiAbortedError());
        return;
      }
      controller.signal.addEventListener(
        'abort',
        () => {
          reject(timedOut ? new GeminiTimeoutError() : new GeminiAbortedError());
        },
        { once: true },
      );
    });

    const sdkPromise = ai.models.generateContent({
      model: GEMINI_IMAGE_MODEL,
      contents: { parts: params.parts },
      config: {
        abortSignal: controller.signal,
        imageConfig: {
          aspectRatio: '3:4',
        },
      },
    });

    const response = await Promise.race([sdkPromise, abortPromise]);
    const respParts = response.candidates?.[0]?.content?.parts ?? [];
    for (const part of respParts) {
      if (part.inlineData?.data) {
        const mime = part.inlineData.mimeType || 'image/png';
        return {
          available: true,
          imageDataUrl: `data:${mime};base64,${part.inlineData.data}`,
        };
      }
    }

    return {
      available: false,
      imageDataUrl: null,
      fallbackReason:
        'El modelo de generación de imagen no devolvió un archivo gráfico para estas prendas. Mostramos el tablero estético con tus fotografías originales.',
    };
  } catch (err) {
    if (err instanceof GeminiAbortedError || params.signal?.aborted) {
      throw new GeminiAbortedError();
    }
    const rawMsg = err instanceof Error ? err.message : String(err);
    if (err instanceof GeminiTimeoutError || timedOut) {
      return {
        available: false,
        imageDataUrl: null,
        fallbackReason:
          'La generación visual con IA superó el tiempo de espera. Conservamos el tablero estético con tus fotografías originales.',
      };
    }
    if (/PERMISSION_DENIED|403|NOT_FOUND|404|billed|tier|quota|RESOURCE_EXHAUSTED|429/i.test(rawMsg)) {
      const reason =
        'El modelo de generación de imágenes requiere acceso de pago adicional en este entorno. Para evitar solicitudes repetidas innecesarias, ConsumeLess utiliza automáticamente el tablero estético (flat lay) con tus fotografías originales.';
      imageGenCircuit.blocked = true;
      imageGenCircuit.reason = reason;
      imageGenCircuit.blockedAt = Date.now();
      return {
        available: false,
        imageDataUrl: null,
        fallbackReason: reason,
      };
    }
    return {
      available: false,
      imageDataUrl: null,
      fallbackReason:
        'No fue posible generar una imagen con IA en este entorno; mostramos el tablero estético con tus fotografías originales.',
    };
  } finally {
    clearTimeout(timer);
    params.signal?.removeEventListener('abort', onParentAbort);
  }
}

export const GARMENT_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    nombreSugerido: { type: Type.STRING },
    categoria: { type: Type.STRING },
    tipoPrenda: { type: Type.STRING },
    colorPrincipal: { type: Type.STRING },
    colores: { type: Type.ARRAY, items: { type: Type.STRING } },
    estampado: { type: Type.STRING },
    estilo: { type: Type.STRING },
    ajusteAparente: { type: Type.STRING },
    temporadas: { type: Type.ARRAY, items: { type: Type.STRING } },
    ocasiones: { type: Type.ARRAY, items: { type: Type.STRING } },
    comodidadEstimada: { type: Type.INTEGER },
    observacionesVisuales: { type: Type.STRING },
  },
  required: [
    'nombreSugerido',
    'categoria',
    'tipoPrenda',
    'colorPrincipal',
    'colores',
    'estampado',
    'estilo',
    'ajusteAparente',
    'temporadas',
    'ocasiones',
    'comodidadEstimada',
    'observacionesVisuales',
  ],
};

export const OUTFIT_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    suficiente: { type: Type.BOOLEAN },
    limitacion: { type: Type.STRING },
    itemIds: { type: Type.ARRAY, items: { type: Type.STRING } },
    resumenEstilo: { type: Type.STRING },
    explicacion: { type: Type.ARRAY, items: { type: Type.STRING } },
  },
  required: ['suficiente', 'itemIds', 'resumenEstilo', 'explicacion'],
};

export const PURCHASE_IDENTIFY_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    nombreSugerido: { type: Type.STRING },
    categoria: { type: Type.STRING },
    tipoPrenda: { type: Type.STRING },
    colorPrincipal: { type: Type.STRING },
    colores: { type: Type.ARRAY, items: { type: Type.STRING } },
    estampado: { type: Type.STRING },
    estilo: { type: Type.STRING },
    ajuste: { type: Type.STRING },
    funcion: { type: Type.STRING },
    temporadas: { type: Type.ARRAY, items: { type: Type.STRING } },
    ocasiones: { type: Type.ARRAY, items: { type: Type.STRING } },
    caracteristicasRelevantes: { type: Type.ARRAY, items: { type: Type.STRING } },
  },
  required: [
    'nombreSugerido',
    'categoria',
    'tipoPrenda',
    'colorPrincipal',
    'colores',
    'estampado',
    'estilo',
    'ajuste',
    'funcion',
    'temporadas',
    'ocasiones',
    'caracteristicasRelevantes',
  ],
};

export const PURCHASE_REFLECT_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    observaciones: { type: Type.ARRAY, items: { type: Type.STRING } },
    preguntasReflexion: { type: Type.ARRAY, items: { type: Type.STRING } },
  },
  required: ['observaciones', 'preguntasReflexion'],
};

export const WAITLIST_REFLECTION_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    titulo: { type: Type.STRING },
    pasos: { type: Type.ARRAY, items: { type: Type.STRING } },
    outfitsAlternativos: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          itemIds: { type: Type.ARRAY, items: { type: Type.STRING } },
          razon: { type: Type.STRING },
        },
        required: ['itemIds', 'razon'],
      },
    },
  },
  required: ['titulo', 'pasos', 'outfitsAlternativos'],
};

export const VISUAL_REFERENCES_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    patronesEsteticos: { type: Type.ARRAY, items: { type: Type.STRING } },
    colores: { type: Type.ARRAY, items: { type: Type.STRING } },
    cortesSiluetas: { type: Type.ARRAY, items: { type: Type.STRING } },
    accesorios: { type: Type.ARRAY, items: { type: Type.STRING } },
    tiposCombinaciones: { type: Type.ARRAY, items: { type: Type.STRING } },
    notas: { type: Type.STRING },
  },
  required: [
    'patronesEsteticos',
    'colores',
    'cortesSiluetas',
    'accesorios',
    'tiposCombinaciones',
    'notas',
  ],
};

export const SECOND_LIFE_LISTING_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    tituloPublicacion: { type: Type.STRING },
    descripcionPublicacion: { type: Type.STRING },
    consejosReutilizacion: { type: Type.ARRAY, items: { type: Type.STRING } },
  },
  required: ['tituloPublicacion', 'descripcionPublicacion', 'consejosReutilizacion'],
};

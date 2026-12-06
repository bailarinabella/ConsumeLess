import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { ThinkingLevel } from '@google/genai';
import {
  GARMENT_RESPONSE_SCHEMA,
  GEMINI_FAST_VISION_MODEL,
  GEMINI_IMAGE_MODEL,
  GEMINI_MODEL,
  GeminiAbortedError,
  GeminiTimeoutError,
  OUTFIT_RESPONSE_SCHEMA,
  PURCHASE_IDENTIFY_SCHEMA,
  PURCHASE_REFLECT_SCHEMA,
  SECOND_LIFE_LISTING_SCHEMA,
  VISUAL_REFERENCES_SCHEMA,
  WAITLIST_REFLECTION_SCHEMA,
  generateOutfitImageWithGemini,
  generateStructuredJson,
  getImageGenerationCapability,
  isGeminiConfigured,
  parseDataUrlImage,
} from './server/gemini.ts';
import {
  GARMENT_RECOGNITION_SYSTEM_PROMPT,
  OUTFIT_GENERATOR_SYSTEM_PROMPT,
  PROMPT_METADATA,
  PURCHASE_IDENTIFY_SYSTEM_PROMPT,
  PURCHASE_REFLECT_SYSTEM_PROMPT,
  SECOND_LIFE_LISTING_SYSTEM_PROMPT,
  VISUAL_REFERENCES_SYSTEM_PROMPT,
  WAITLIST_REFLECTION_SYSTEM_PROMPT,
  buildGarmentRecognitionUserPrompt,
  buildOutfitUserPrompt,
  buildOutfitVisualizationPrompt,
  buildPurchaseIdentifyPrompt,
  buildPurchaseReflectPrompt,
  buildSecondLifeListingPrompt,
  buildVisualReferencesUserPrompt,
  buildWaitlistReflectionPrompt,
  sanitizeUntrustedText,
} from './server/prompts.ts';
import {
  type CompactInventoryItem,
  isItemCompatibleWithClimate,
  validateGarmentAnalysis,
  validateOutfitResult,
  validatePurchaseAttributes,
  validatePurchaseReflection,
  validateSecondLifeListing,
  validateVisualReferencesAnalysis,
  validateWaitlistReflection,
} from './server/validators.ts';
import { GARMENT_CATEGORIES, WEATHERS, type GarmentCategory } from './src/types/domain.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(express.json({ limit: '10mb' }));

// Cabeceras de seguridad básicas y desactivación de caché para rutas API
app.use('/api', (_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Cache-Control', 'no-store');
  next();
});

// Límite de uso (Rate Limiter) por IP en ventana deslizante para proteger /api/ai/*
const RATE_WINDOW_MS = 60_000;
const RATE_MAX_REQUESTS = 24;
const aiRateBuckets = new Map<string, number[]>();

function aiRateLimitMiddleware(req: Request, res: Response, next: NextFunction) {
  const clientKey = req.ip || req.socket.remoteAddress || 'unknown';
  const now = Date.now();
  const timestamps = (aiRateBuckets.get(clientKey) || []).filter(
    (ts) => now - ts < RATE_WINDOW_MS,
  );

  if (timestamps.length >= RATE_MAX_REQUESTS) {
    const oldest = timestamps[0] || now;
    const retryAfterSec = Math.max(1, Math.ceil((RATE_WINDOW_MS - (now - oldest)) / 1000));
    res.setHeader('Retry-After', String(retryAfterSec));
    res.status(429).json({
      error:
        'Has realizado demasiadas consultas de IA en poco tiempo. Espera unos segundos antes de volver a intentarlo.',
      code: 'RATE_LIMIT',
    });
    return;
  }

  timestamps.push(now);
  aiRateBuckets.set(clientKey, timestamps);

  // Limpieza periódica del mapa en memoria para evitar crecimiento indefinido
  if (aiRateBuckets.size > 500) {
    for (const [key, list] of aiRateBuckets.entries()) {
      if (list.every((ts) => now - ts >= RATE_WINDOW_MS)) {
        aiRateBuckets.delete(key);
      }
    }
  }

  next();
}

function sanitizeInventoryList(rawInventory: unknown, maxItems = 120): CompactInventoryItem[] {
  if (!Array.isArray(rawInventory)) {
    throw new Error('Inventario inválido.');
  }
  const clean: CompactInventoryItem[] = [];
  const seen = new Set<string>();

  for (const raw of rawInventory.slice(0, maxItems)) {
    if (!raw || typeof raw !== 'object') continue;
    const item = raw as Record<string, unknown>;
    const id = sanitizeUntrustedText(item.id, 60);
    if (!id || seen.has(id)) continue;
    if (item.archivada === true) continue;
    if (typeof item.estado === 'string' && item.estado !== '' && item.estado !== 'activa') continue;

    const catRaw = sanitizeUntrustedText(item.categoria, 30);
    const categoria = (GARMENT_CATEGORIES.find((c) => c === catRaw) ?? '') as
      | GarmentCategory
      | '';

    seen.add(id);
    clean.push({
      id,
      nombre: sanitizeUntrustedText(item.nombre, 60) || 'Prenda',
      categoria,
      tipoPrenda: sanitizeUntrustedText(item.tipoPrenda, 45),
      color: sanitizeUntrustedText(item.color, 30),
      colores: Array.isArray(item.colores)
        ? item.colores.map((c) => sanitizeUntrustedText(c, 30)).filter(Boolean).slice(0, 5)
        : [],
      estampado: sanitizeUntrustedText(item.estampado, 35),
      estilo: sanitizeUntrustedText(item.estilo, 30),
      ajuste: sanitizeUntrustedText(item.ajuste, 30),
      material: sanitizeUntrustedText(item.material, 45),
      temporadas: Array.isArray(item.temporadas)
        ? item.temporadas.map((t) => sanitizeUntrustedText(t, 20)).filter(Boolean).slice(0, 4)
        : [],
      ocasiones: Array.isArray(item.ocasiones)
        ? item.ocasiones.map((o) => sanitizeUntrustedText(o, 20)).filter(Boolean).slice(0, 6)
        : [],
      comodidad:
        item.comodidad === 1 || item.comodidad === 2 || item.comodidad === 3
          ? item.comodidad
          : null,
      archivada: false,
      usosTotal: typeof item.usosTotal === 'number' && Number.isFinite(item.usosTotal) ? item.usosTotal : 0,
      usos30d: typeof item.usos30d === 'number' && Number.isFinite(item.usos30d) ? item.usos30d : 0,
    });
  }
  return clean;
}

function formatApiError(err: unknown, route?: string): { status: number; message: string; code: string } {
  const rawMsg = err instanceof Error ? err.message : String(err);
  if (route) {
    console.error(`[ConsumeLess AI][${route}]`, rawMsg);
  }
  if (err instanceof GeminiTimeoutError) {
    return {
      status: 504,
      code: 'AI_TIMEOUT',
      message:
        'La solicitud a Gemini superó el tiempo máximo de espera. Puedes reintentar o continuar manualmente conservando tu fotografía.',
    };
  }
  if (err instanceof GeminiAbortedError) {
    return {
      status: 499,
      code: 'CLIENT_ABORTED',
      message: 'Análisis cancelado.',
    };
  }
  const msg = rawMsg;
  if (/GEMINI_API_KEY|API_KEY_INVALID|PERMISSION_DENIED/i.test(msg)) {
    return {
      status: 503,
      code: 'AI_UNAVAILABLE',
      message:
        'El servicio de IA no está disponible o no cuenta con autorización válida en el servidor. Puedes usar las funciones manuales sin inconvenientes.',
    };
  }
  if (/RESOURCE_EXHAUSTED|429|quota/i.test(msg)) {
    return {
      status: 429,
      code: 'RATE_LIMIT',
      message:
        'Se alcanzó temporalmente el límite de consultas a Gemini. Intenta en unos segundos o continúa manualmente.',
    };
  }
  if (
    /Formato de imagen inválido|contenido binario|archivo no coincide|demasiado pequeña|autorización|consentimiento|excede|Inventario inválido|no existe|está archivada|Debes proporcionar|Debes adjuntar|Debe incluir|Describe el artículo|solicitud inválida/i.test(
      msg,
    )
  ) {
    return { status: 400, code: 'BAD_REQUEST', message: msg };
  }
  return {
    status: 502,
    code: 'AI_ERROR',
    message:
      'No fue posible obtener una respuesta válida de Gemini en este momento. Puedes intentarlo de nuevo o continuar manualmente.',
  };
}

function attachDisconnectAbort(res: Response): {
  signal: AbortSignal;
  cleanup: () => void;
} {
  const controller = new AbortController();
  const onClose = () => {
    if (!res.writableFinished) {
      controller.abort();
    }
  };
  res.on('close', onClose);
  return {
    signal: controller.signal,
    cleanup: () => res.off('close', onClose),
  };
}

// Captura limpia de JSON malformado en peticiones entrantes
app.use((err: unknown, _req: Request, res: Response, next: NextFunction) => {
  if (err && typeof err === 'object' && 'type' in err && (err as { type?: string }).type === 'entity.parse.failed') {
    res.status(400).json({ error: 'Cuerpo JSON malformado.', code: 'BAD_REQUEST' });
    return;
  }
  next(err);
});

app.get('/api/health', (_req, res) => {
  const imgCap = getImageGenerationCapability();
  res.json({
    ok: true,
    aiAvailable: isGeminiConfigured(),
    model: GEMINI_MODEL,
    visionModel: GEMINI_FAST_VISION_MODEL,
    imageModel: GEMINI_IMAGE_MODEL,
    imageGenerationAvailable: imgCap.available,
    imageGenerationReason: imgCap.reason,
  });
});

app.get('/api/prompts-doc', (_req, res) => {
  const imgCap = getImageGenerationCapability();
  res.json({
    model: GEMINI_MODEL,
    visionModel: GEMINI_FAST_VISION_MODEL,
    imageModel: GEMINI_IMAGE_MODEL,
    imageGenerationAvailable: imgCap.available,
    prompts: PROMPT_METADATA,
  });
});

app.use('/api/ai', aiRateLimitMiddleware);

app.post('/api/ai/analyze-garment', async (req, res) => {
  const { signal, cleanup } = attachDisconnectAbort(res);
  try {
    if (!req.body || typeof req.body !== 'object') {
      throw new Error('Solicitud inválida.');
    }
    const { imageDataUrl, consented } = req.body as Record<string, unknown>;
    if (consented !== true) {
      throw new Error('Se requiere autorización explícita del usuario antes de enviar fotografías al modelo.');
    }
    if (typeof imageDataUrl !== 'string' || !imageDataUrl) {
      throw new Error('Debes proporcionar una fotografía válida.');
    }

    const { mimeType, base64Data } = parseDataUrlImage(imageDataUrl);
    const rawJson = await generateStructuredJson<unknown>({
      model: GEMINI_FAST_VISION_MODEL,
      systemInstruction: GARMENT_RECOGNITION_SYSTEM_PROMPT,
      parts: [
        { inlineData: { mimeType, data: base64Data } },
        { text: buildGarmentRecognitionUserPrompt() },
      ],
      responseSchema: GARMENT_RESPONSE_SCHEMA,
      thinkingLevel: ThinkingLevel.MINIMAL,
      timeoutMs: 20_000,
      signal,
    });

    const validated = validateGarmentAnalysis(rawJson);
    if (!res.writableEnded) {
      res.json({ result: validated });
    }
  } catch (err) {
    if (!res.writableEnded && !signal.aborted) {
      const formatted = formatApiError(err, '/api/ai/analyze-garment');
      res.status(formatted.status).json({ error: formatted.message, code: formatted.code });
    }
  } finally {
    cleanup();
  }
});

app.post('/api/ai/generate-outfit', async (req, res) => {
  const { signal, cleanup } = attachDisconnectAbort(res);
  try {
    if (!req.body || typeof req.body !== 'object') {
      throw new Error('Solicitud inválida.');
    }
    const {
      inventory,
      preferences,
      visualSummary,
      criteria,
      previousSignatures,
      consented,
    } = req.body as Record<string, unknown>;
    if (consented !== true) {
      throw new Error('Se requiere autorización explícita para consultar el generador con IA.');
    }

    const compactInventory = sanitizeInventoryList(inventory, 120);
    const eligibleInventory = compactInventory.filter((i) => i.categoria !== '');

    const rawCriteria = (criteria && typeof criteria === 'object' ? criteria : {}) as Record<
      string,
      unknown
    >;
    const climaStr = sanitizeUntrustedText(rawCriteria.clima, 20);
    const clima = WEATHERS.find((w) => w === climaStr) || 'Templado';

    const requiredItemId =
      typeof rawCriteria.incluirPrendaId === 'string' && rawCriteria.incluirPrendaId.trim()
        ? sanitizeUntrustedText(rawCriteria.incluirPrendaId, 60)
        : undefined;

    const targetItem = requiredItemId
      ? eligibleInventory.find((i) => i.id === requiredItemId)
      : undefined;

    if (requiredItemId && !targetItem) {
      throw new Error('La prenda solicitada no existe, está archivada o no tiene categoría asignada.');
    }

    const climateCompatible = eligibleInventory.filter((i) =>
      isItemCompatibleWithClimate(i, clima),
    );

    const hasCalzado = climateCompatible.some((i) => i.categoria === 'Calzado');
    const hasDress = climateCompatible.some((i) => i.categoria === 'Vestidos');
    const hasTop = climateCompatible.some((i) => i.categoria === 'Superiores');
    const hasBottom = climateCompatible.some((i) => i.categoria === 'Inferiores');

    if (!hasCalzado || (!hasDress && !(hasTop && hasBottom))) {
      res.json({
        result: {
          suficiente: false,
          limitacion:
            'No hay suficientes prendas compatibles activas (con categoría asignada y acordes al clima) para formar una combinación completa.',
          itemIds: [],
          resumenEstilo: '',
          explicacion: [],
        },
      });
      return;
    }

    if (targetItem) {
      if (!isItemCompatibleWithClimate(targetItem, clima)) {
        res.json({
          result: {
            suficiente: false,
            limitacion: `La prenda "${targetItem.nombre}" no corresponde al clima "${clima}" elegido.`,
            itemIds: [],
            resumenEstilo: '',
            explicacion: [],
          },
        });
        return;
      }
      if (
        (targetItem.categoria === 'Superiores' && !hasBottom) ||
        (targetItem.categoria === 'Inferiores' && !hasTop)
      ) {
        res.json({
          result: {
            suficiente: false,
            limitacion: `Falta una prenda ${
              targetItem.categoria === 'Superiores' ? 'inferior' : 'superior'
            } compatible para combinar con "${targetItem.nombre}".`,
            itemIds: [],
            resumenEstilo: '',
            explicacion: [],
          },
        });
        return;
      }
    }

    const prevSigs = Array.isArray(previousSignatures)
      ? previousSignatures.map((s) => sanitizeUntrustedText(s, 140)).filter(Boolean).slice(0, 25)
      : [];

    const confirmedVisualSummary =
      visualSummary &&
      typeof visualSummary === 'object' &&
      (visualSummary as Record<string, unknown>).confirmado === true
        ? visualSummary
        : undefined;

    const rawJson = await generateStructuredJson<unknown>({
      model: GEMINI_MODEL,
      systemInstruction: OUTFIT_GENERATOR_SYSTEM_PROMPT,
      parts: [
        {
          text: buildOutfitUserPrompt({
            inventory: climateCompatible,
            preferences: preferences ?? {},
            visualSummary: confirmedVisualSummary,
            criteria: { ...rawCriteria, clima },
            previousSignatures: prevSigs,
          }),
        },
      ],
      responseSchema: OUTFIT_RESPONSE_SCHEMA,
      thinkingLevel: ThinkingLevel.LOW,
      timeoutMs: 24_000,
      signal,
    });

    const validated = validateOutfitResult(rawJson, climateCompatible, requiredItemId, clima);
    if (!res.writableEnded) {
      res.json({ result: validated });
    }
  } catch (err) {
    if (!res.writableEnded && !signal.aborted) {
      const formatted = formatApiError(err, '/api/ai/generate-outfit');
      res.status(formatted.status).json({ error: formatted.message, code: formatted.code });
    }
  } finally {
    cleanup();
  }
});

app.post('/api/ai/evaluate-purchase-identify', async (req, res) => {
  const { signal, cleanup } = attachDisconnectAbort(res);
  try {
    if (!req.body || typeof req.body !== 'object') {
      throw new Error('Solicitud inválida.');
    }
    const { description, imageDataUrl, consented } = req.body as Record<string, unknown>;
    if (consented !== true) {
      throw new Error('Se requiere autorización explícita antes de enviar datos al modelo.');
    }

    const desc = sanitizeUntrustedText(description, 260);
    const hasImage = typeof imageDataUrl === 'string' && imageDataUrl.length > 0;
    if (!desc && !hasImage) {
      throw new Error('Describe el artículo o adjunta una fotografía para analizarlo.');
    }

    const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];
    if (hasImage) {
      const { mimeType, base64Data } = parseDataUrlImage(imageDataUrl);
      parts.push({ inlineData: { mimeType, data: base64Data } });
    }
    parts.push({ text: buildPurchaseIdentifyPrompt(desc, hasImage) });

    const rawJson = await generateStructuredJson<unknown>({
      model: GEMINI_FAST_VISION_MODEL,
      systemInstruction: PURCHASE_IDENTIFY_SYSTEM_PROMPT,
      parts,
      responseSchema: PURCHASE_IDENTIFY_SCHEMA,
      thinkingLevel: ThinkingLevel.MINIMAL,
      timeoutMs: 20_000,
      signal,
    });

    const validated = validatePurchaseAttributes(rawJson);
    if (!res.writableEnded) {
      res.json({ result: validated });
    }
  } catch (err) {
    if (!res.writableEnded && !signal.aborted) {
      const formatted = formatApiError(err, '/api/ai/evaluate-purchase-identify');
      res.status(formatted.status).json({ error: formatted.message, code: formatted.code });
    }
  } finally {
    cleanup();
  }
});

app.post('/api/ai/evaluate-purchase-reflect', async (req, res) => {
  const { signal, cleanup } = attachDisconnectAbort(res);
  try {
    if (!req.body || typeof req.body !== 'object') {
      throw new Error('Solicitud inválida.');
    }
    const { candidate, price, similarItems, answers, profileContext, consented } =
      req.body as Record<string, unknown>;
    if (consented !== true) {
      throw new Error('Se requiere autorización explícita antes de generar observaciones con IA.');
    }

    const parsedPrice =
      typeof price === 'number' && Number.isFinite(price) && price >= 0 ? price : null;

    const rawJson = await generateStructuredJson<unknown>({
      model: GEMINI_MODEL,
      systemInstruction: PURCHASE_REFLECT_SYSTEM_PROMPT,
      parts: [
        {
          text: buildPurchaseReflectPrompt({
            candidate: candidate && typeof candidate === 'object' ? candidate : {},
            price: parsedPrice,
            similarItems: Array.isArray(similarItems) ? similarItems.slice(0, 8) : [],
            answers: answers && typeof answers === 'object' ? answers : {},
            profileContext,
          }),
        },
      ],
      responseSchema: PURCHASE_REFLECT_SCHEMA,
      thinkingLevel: ThinkingLevel.LOW,
      timeoutMs: 24_000,
      signal,
    });

    const validated = validatePurchaseReflection(rawJson);
    if (!res.writableEnded) {
      res.json({ result: validated });
    }
  } catch (err) {
    if (!res.writableEnded && !signal.aborted) {
      const formatted = formatApiError(err, '/api/ai/evaluate-purchase-reflect');
      res.status(formatted.status).json({ error: formatted.message, code: formatted.code });
    }
  } finally {
    cleanup();
  }
});

app.post('/api/ai/waitlist-reflection', async (req, res) => {
  const { signal, cleanup } = attachDisconnectAbort(res);
  try {
    if (!req.body || typeof req.body !== 'object') {
      throw new Error('Solicitud inválida.');
    }
    const { waitlistItem, inventory, preferences, consented } = req.body as Record<
      string,
      unknown
    >;
    if (consented !== true) {
      throw new Error('Se requiere autorización explícita para generar actividades con IA.');
    }
    if (!waitlistItem || typeof waitlistItem !== 'object') {
      throw new Error('Solicitud inválida.');
    }
    const compactInventory = Array.isArray(inventory)
      ? sanitizeInventoryList(inventory, 100).filter((i) => i.categoria !== '')
      : [];

    const rawJson = await generateStructuredJson<unknown>({
      model: GEMINI_MODEL,
      systemInstruction: WAITLIST_REFLECTION_SYSTEM_PROMPT,
      parts: [
        {
          text: buildWaitlistReflectionPrompt({
            waitlistItem: waitlistItem ?? {},
            inventory: compactInventory,
            preferences,
          }),
        },
      ],
      responseSchema: WAITLIST_REFLECTION_SCHEMA,
      thinkingLevel: ThinkingLevel.LOW,
      timeoutMs: 24_000,
      signal,
    });

    const validated = validateWaitlistReflection(rawJson, compactInventory);
    if (!res.writableEnded) {
      res.json({ result: validated });
    }
  } catch (err) {
    if (!res.writableEnded && !signal.aborted) {
      const formatted = formatApiError(err, '/api/ai/waitlist-reflection');
      res.status(formatted.status).json({ error: formatted.message, code: formatted.code });
    }
  } finally {
    cleanup();
  }
});

app.post('/api/ai/analyze-visual-references', async (req, res) => {
  const { signal, cleanup } = attachDisconnectAbort(res);
  try {
    if (!req.body || typeof req.body !== 'object') {
      throw new Error('Solicitud inválida.');
    }
    const { images, notes, consented } = req.body as Record<string, unknown>;
    if (consented !== true) {
      throw new Error(
        'Se requiere autorización explícita del usuario antes de enviar imágenes de referencia al modelo.',
      );
    }
    if (!Array.isArray(images) || images.length === 0) {
      throw new Error('Debes adjuntar al menos una fotografía de referencia visual.');
    }

    const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];
    const slice = images.slice(0, 5);
    for (const img of slice) {
      if (typeof img !== 'string' || !img.trim()) continue;
      const { mimeType, base64Data } = parseDataUrlImage(img);
      parts.push({ inlineData: { mimeType, data: base64Data } });
    }
    if (parts.length === 0) {
      throw new Error('Debes adjuntar al menos una fotografía de referencia visual válida.');
    }

    parts.push({
      text: buildVisualReferencesUserPrompt(
        parts.length,
        typeof notes === 'string' ? notes : '',
      ),
    });

    const rawJson = await generateStructuredJson<unknown>({
      model: GEMINI_FAST_VISION_MODEL,
      systemInstruction: VISUAL_REFERENCES_SYSTEM_PROMPT,
      parts,
      responseSchema: VISUAL_REFERENCES_SCHEMA,
      thinkingLevel: ThinkingLevel.LOW,
      timeoutMs: 26_000,
      signal,
    });

    const validated = validateVisualReferencesAnalysis(rawJson);
    if (!res.writableEnded) {
      res.json({ result: validated });
    }
  } catch (err) {
    if (!res.writableEnded && !signal.aborted) {
      const formatted = formatApiError(err, '/api/ai/analyze-visual-references');
      res.status(formatted.status).json({ error: formatted.message, code: formatted.code });
    }
  } finally {
    cleanup();
  }
});

app.post('/api/ai/visualize-outfit', async (req, res) => {
  const { signal, cleanup } = attachDisconnectAbort(res);
  try {
    if (!req.body || typeof req.body !== 'object') {
      throw new Error('Solicitud inválida.');
    }
    const { items, criteria, consented } = req.body as Record<string, unknown>;
    if (consented !== true) {
      throw new Error('Se requiere autorización explícita para generar la visualización con IA.');
    }

    const imgCap = getImageGenerationCapability();
    if (!imgCap.available) {
      if (!res.writableEnded) {
        res.json({
          result: {
            available: false,
            imageDataUrl: null,
            disclaimer: '',
            fallbackReason: imgCap.reason,
          },
        });
      }
      return;
    }

    if (!Array.isArray(items) || items.length < 2) {
      throw new Error('Debe incluir al menos 2 prendas del outfit para generar la visualización.');
    }

    const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];
    const promptItems: Array<{
      nombre: string;
      categoria: string;
      tipoPrenda?: string;
      color?: string;
      estampado?: string;
      ajuste?: string;
      hasPhoto: boolean;
    }> = [];

    for (const rawItem of items.slice(0, 6)) {
      if (!rawItem || typeof rawItem !== 'object') continue;
      const item = rawItem as Record<string, unknown>;
      let hasPhoto = false;
      if (typeof item.imageDataUrl === 'string' && item.imageDataUrl.trim()) {
        try {
          const { mimeType, base64Data } = parseDataUrlImage(item.imageDataUrl);
          parts.push({ inlineData: { mimeType, data: base64Data } });
          hasPhoto = true;
        } catch {
          hasPhoto = false;
        }
      }
      promptItems.push({
        nombre: sanitizeUntrustedText(item.nombre, 60) || 'Prenda',
        categoria: sanitizeUntrustedText(item.categoria, 30),
        tipoPrenda: sanitizeUntrustedText(item.tipoPrenda, 45),
        color: sanitizeUntrustedText(item.color, 30),
        estampado: sanitizeUntrustedText(item.estampado, 35),
        ajuste: sanitizeUntrustedText(item.ajuste, 30),
        hasPhoto,
      });
    }

    if (promptItems.length < 2) {
      throw new Error('Debe incluir al menos 2 prendas válidas para generar la visualización.');
    }

    const rawCriteria = (criteria && typeof criteria === 'object' ? criteria : {}) as Record<
      string,
      unknown
    >;
    parts.push({
      text: buildOutfitVisualizationPrompt({
        items: promptItems,
        estilo: sanitizeUntrustedText(rawCriteria.estilo, 40),
        ocasion: sanitizeUntrustedText(rawCriteria.ocasion, 40),
        clima: sanitizeUntrustedText(rawCriteria.clima, 25),
      }),
    });

    const generated = await generateOutfitImageWithGemini({
      parts,
      timeoutMs: 28_000,
      signal,
    });

    if (!res.writableEnded) {
      res.json({
        result: {
          available: generated.available,
          imageDataUrl: generated.imageDataUrl,
          disclaimer:
            'Visualización aproximada generada mediante IA — no es una simulación exacta del ajuste corporal',
          fallbackReason: generated.fallbackReason,
        },
      });
    }
  } catch (err) {
    if (!res.writableEnded && !signal.aborted) {
      const formatted = formatApiError(err, '/api/ai/visualize-outfit');
      res.status(formatted.status).json({ error: formatted.message, code: formatted.code });
    }
  } finally {
    cleanup();
  }
});

app.post('/api/ai/second-life-listing', async (req, res) => {
  const { signal, cleanup } = attachDisconnectAbort(res);
  try {
    if (!req.body || typeof req.body !== 'object') {
      throw new Error('Solicitud inválida.');
    }
    const { garment, actionGoal, userCondition, imageDataUrl, consented } = req.body as Record<
      string,
      unknown
    >;
    if (consented !== true) {
      throw new Error('Se requiere autorización explícita antes de redactar con Gemini.');
    }
    if (!garment || typeof garment !== 'object') {
      throw new Error('Debes proporcionar una prenda válida.');
    }

    const g = garment as Record<string, unknown>;
    const sanitizedGarment = {
      nombre: sanitizeUntrustedText(g.nombre, 60),
      categoria: sanitizeUntrustedText(g.categoria, 30),
      tipoPrenda: sanitizeUntrustedText(g.tipoPrenda, 45),
      color: sanitizeUntrustedText(g.color, 30),
      colores: Array.isArray(g.colores)
        ? g.colores.map((c) => sanitizeUntrustedText(c, 30)).filter(Boolean).slice(0, 5)
        : [],
      estampado: sanitizeUntrustedText(g.estampado, 35),
      estilo: sanitizeUntrustedText(g.estilo, 30),
      ajuste: sanitizeUntrustedText(g.ajuste, 30),
      temporadas: Array.isArray(g.temporadas)
        ? g.temporadas.map((t) => sanitizeUntrustedText(t, 20)).filter(Boolean).slice(0, 4)
        : [],
      ocasiones: Array.isArray(g.ocasiones)
        ? g.ocasiones.map((o) => sanitizeUntrustedText(o, 25)).filter(Boolean).slice(0, 6)
        : [],
      material: sanitizeUntrustedText(g.material, 45),
      talla: sanitizeUntrustedText(g.talla, 20),
      marca: sanitizeUntrustedText(g.marca, 40),
      notas: sanitizeUntrustedText(g.notas, 180),
    };

    const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];
    let hasPhoto = false;
    if (typeof imageDataUrl === 'string' && imageDataUrl.trim()) {
      try {
        const { mimeType, base64Data } = parseDataUrlImage(imageDataUrl);
        parts.push({ inlineData: { mimeType, data: base64Data } });
        hasPhoto = true;
      } catch {
        hasPhoto = false;
      }
    }

    parts.push({
      text: buildSecondLifeListingPrompt({
        garment: sanitizedGarment,
        actionGoal: sanitizeUntrustedText(actionGoal, 30) || 'vender',
        userCondition: sanitizeUntrustedText(userCondition, 80),
        hasPhoto,
      }),
    });

    const rawJson = await generateStructuredJson<unknown>({
      model: GEMINI_MODEL,
      systemInstruction: SECOND_LIFE_LISTING_SYSTEM_PROMPT,
      parts,
      responseSchema: SECOND_LIFE_LISTING_SCHEMA,
      thinkingLevel: ThinkingLevel.LOW,
      timeoutMs: 24_000,
      signal,
    });

    const validated = validateSecondLifeListing(rawJson);
    if (!res.writableEnded) {
      res.json({ result: validated });
    }
  } catch (err) {
    if (!res.writableEnded && !signal.aborted) {
      const formatted = formatApiError(err, '/api/ai/second-life-listing');
      res.status(formatted.status).json({ error: formatted.message, code: formatted.code });
    }
  } finally {
    cleanup();
  }
});

const PORT = Number(process.env.PORT) || 3000;
const isProd = process.env.NODE_ENV === 'production';

async function startServer() {
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`ConsumeLess server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();

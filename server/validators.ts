import {
  COLOR_SWATCHES,
  FIT_OPTIONS,
  GARMENT_CATEGORIES,
  OCCASIONS,
  SEASONS,
  STYLES,
  type FitOption,
  type GarmentAIAnalysisResult,
  type GarmentCategory,
  type OccasionOption,
  type OutfitAIResult,
  type PurchaseIdentifiedAttributes,
  type PurchaseReflectionAIResult,
  type SeasonOption,
  type SecondLifeListingAIResult,
  type StyleOption,
  type VisualReferencesAIResult,
  type WaitlistReflectionAIResult,
  type WeatherOption,
} from '../src/types/domain.ts';

export interface CompactInventoryItem {
  id: string;
  nombre: string;
  categoria: GarmentCategory | '';
  tipoPrenda?: string;
  color: string;
  colores?: string[];
  estampado?: string;
  estilo?: string;
  ajuste?: string;
  material?: string;
  temporadas: string[];
  ocasiones: string[];
  comodidad?: number | null;
  archivada?: boolean;
  usosTotal?: number;
  usos30d?: number;
}

const KNOWN_COLORS = Object.keys(COLOR_SWATCHES);

const UNKNOWN_PHRASE_RE =
  /^(desconocid[oa]|no\s+(identificad[oa]|visible|claro|definid[oa]|apreciable|determinad[oa])|sin\s+(identificar|color|especificar|definir|estampado)|indeterminad[oa]|n\/a|ningun[oa]|none|unknown|null|-)$/i;

function sanitizeString(val: unknown, maxLen = 120): string {
  if (typeof val !== 'string') return '';
  return val.replace(/[\r\n\t]+/g, ' ').trim().slice(0, maxLen);
}

function sanitizeOptionalAttribute(val: unknown, maxLen = 45): string {
  const s = sanitizeString(val, maxLen);
  if (!s || UNKNOWN_PHRASE_RE.test(s)) return '';
  return s;
}

function normalizeColor(c: unknown): string {
  const s = sanitizeOptionalAttribute(c, 30);
  if (!s) return '';
  const match = KNOWN_COLORS.find((k) => k.toLowerCase() === s.toLowerCase());
  return match || s;
}

export function validateGarmentAnalysis(raw: unknown): GarmentAIAnalysisResult {
  if (!raw || typeof raw !== 'object') {
    throw new Error('La respuesta de análisis de prenda no tiene formato JSON válido.');
  }
  const obj = raw as Record<string, unknown>;

  const catRaw = sanitizeString(obj.categoria, 30);
  const categoria = (GARMENT_CATEGORIES.find(
    (c) => c.toLowerCase() === catRaw.toLowerCase(),
  ) ?? '') as GarmentCategory | '';

  const styleRaw = sanitizeString(obj.estilo, 30);
  const estilo = (STYLES.find((s) => s.toLowerCase() === styleRaw.toLowerCase()) ??
    '') as StyleOption | '';

  const fitRaw = sanitizeString(obj.ajusteAparente, 30);
  const ajusteAparente = (FIT_OPTIONS.find(
    (f) => f.toLowerCase() === fitRaw.toLowerCase(),
  ) ?? '') as FitOption | '';

  const coloresRaw = Array.isArray(obj.colores) ? obj.colores : [];
  const colores = Array.from(
    new Set(coloresRaw.map(normalizeColor).filter(Boolean)),
  ).slice(0, 4);

  const colorPrincipal = normalizeColor(obj.colorPrincipal) || colores[0] || '';
  if (colorPrincipal && !colores.includes(colorPrincipal)) {
    colores.unshift(colorPrincipal);
  }

  const temporadasRaw = Array.isArray(obj.temporadas) ? obj.temporadas : [];
  const temporadas = Array.from(
    new Set(
      temporadasRaw
        .map((s) => sanitizeString(s, 20))
        .map((s) => SEASONS.find((v) => v.toLowerCase() === s.toLowerCase()))
        .filter((v): v is SeasonOption => Boolean(v)),
    ),
  );

  const ocasionesRaw = Array.isArray(obj.ocasiones) ? obj.ocasiones : [];
  const ocasiones = Array.from(
    new Set(
      ocasionesRaw
        .map((o) => sanitizeString(o, 20))
        .map((o) => OCCASIONS.find((v) => v.toLowerCase() === o.toLowerCase()))
        .filter((v): v is OccasionOption => Boolean(v)),
    ),
  );

  const comRaw = Number(obj.comodidadEstimada);
  const comodidadEstimada: 1 | 2 | 3 | null =
    comRaw === 1 || comRaw === 2 || comRaw === 3 ? comRaw : null;

  return {
    nombreSugerido: sanitizeOptionalAttribute(obj.nombreSugerido, 45),
    categoria,
    tipoPrenda: sanitizeOptionalAttribute(obj.tipoPrenda, 40),
    colorPrincipal,
    colores,
    estampado: sanitizeOptionalAttribute(obj.estampado, 35),
    estilo,
    ajusteAparente,
    temporadas,
    ocasiones,
    comodidadEstimada,
    observacionesVisuales: sanitizeString(obj.observacionesVisuales, 240),
  };
}

export function isItemCompatibleWithClimate(
  item: CompactInventoryItem,
  clima?: WeatherOption | string,
): boolean {
  if (!clima) return true;
  if (clima === 'Calor') {
    if (item.categoria === 'Abrigos') return false;
    if (
      item.temporadas.length > 0 &&
      !item.temporadas.includes('Calor') &&
      !item.temporadas.includes('Templado') &&
      item.categoria !== 'Accesorios' &&
      item.categoria !== 'Calzado'
    ) {
      return false;
    }
  }
  if (clima === 'Frío') {
    if (
      item.temporadas.length === 1 &&
      item.temporadas[0] === 'Calor' &&
      item.categoria !== 'Accesorios'
    ) {
      return false;
    }
  }
  return true;
}

export function isOutfitCoherent(
  items: CompactInventoryItem[],
  requiredItemId?: string,
  clima?: WeatherOption | string,
): { valid: boolean; reason?: string } {
  if (items.length < 2) {
    return { valid: false, reason: 'Un outfit requiere al menos dos prendas compatibles.' };
  }

  const seenIds = new Set<string>();
  const counts: Record<string, number> = {
    Superiores: 0,
    Inferiores: 0,
    Vestidos: 0,
    Abrigos: 0,
    Calzado: 0,
    Accesorios: 0,
  };

  for (const item of items) {
    if (item.archivada) {
      return { valid: false, reason: 'El outfit contiene una prenda archivada no disponible.' };
    }
    if (!item.categoria || !GARMENT_CATEGORIES.includes(item.categoria as GarmentCategory)) {
      return { valid: false, reason: 'El outfit incluye una prenda sin categoría asignada.' };
    }
    if (seenIds.has(item.id)) {
      return { valid: false, reason: 'El outfit contiene identificadores duplicados.' };
    }
    if (!isItemCompatibleWithClimate(item, clima)) {
      return {
        valid: false,
        reason: `La prenda "${item.nombre}" no es compatible con el clima seleccionado (${clima}).`,
      };
    }
    seenIds.add(item.id);
    counts[item.categoria] = (counts[item.categoria] || 0) + 1;
  }

  if (requiredItemId && !seenIds.has(requiredItemId)) {
    return { valid: false, reason: 'El outfit no incluyó la prenda solicitada.' };
  }

  if (counts.Calzado !== 1) {
    return { valid: false, reason: 'El outfit debe incluir exactamente un par de calzado.' };
  }
  if (counts.Abrigos > 1) {
    return { valid: false, reason: 'El outfit no debe incluir más de un abrigo.' };
  }
  if (counts.Accesorios > 2) {
    return { valid: false, reason: 'El outfit incluye demasiados accesorios.' };
  }

  const hasDressCombo = counts.Vestidos === 1 && counts.Superiores === 0 && counts.Inferiores === 0;
  const hasSeparatesCombo =
    counts.Vestidos === 0 && counts.Superiores === 1 && counts.Inferiores === 1;

  if (!hasDressCombo && !hasSeparatesCombo) {
    return {
      valid: false,
      reason:
        'La combinación debe estructurarse como (Superior + Inferior + Calzado) o (Vestido + Calzado).',
    };
  }

  return { valid: true };
}

export function validateOutfitResult(
  raw: unknown,
  inventory: CompactInventoryItem[],
  requiredItemId?: string,
  clima?: WeatherOption | string,
): OutfitAIResult {
  if (!raw || typeof raw !== 'object') {
    throw new Error('La respuesta del generador de outfits no es un JSON válido.');
  }
  const obj = raw as Record<string, unknown>;
  const invMap = new Map(inventory.filter((i) => !i.archivada).map((i) => [i.id, i]));

  const suficiente = Boolean(obj.suficiente);
  if (!suficiente) {
    return {
      suficiente: false,
      limitacion:
        sanitizeString(obj.limitacion, 280) ||
        'No hay prendas suficientes y compatibles para formar un outfit completo en tu armario.',
      itemIds: [],
      resumenEstilo: '',
      explicacion: [],
    };
  }

  const rawIds = Array.isArray(obj.itemIds)
    ? obj.itemIds.map((x) => sanitizeString(x, 60)).filter(Boolean)
    : [];

  const uniqueIds = Array.from(new Set(rawIds));
  if (uniqueIds.length !== rawIds.length) {
    throw new Error('La IA propuso identificadores duplicados en el outfit.');
  }

  const matchedItems: CompactInventoryItem[] = [];
  for (const id of uniqueIds) {
    const found = invMap.get(id);
    if (!found) {
      throw new Error(`La IA propuso un identificador inexistente o no disponible (${id}).`);
    }
    matchedItems.push(found);
  }

  const coherence = isOutfitCoherent(matchedItems, requiredItemId, clima);
  if (!coherence.valid) {
    throw new Error(coherence.reason || 'La combinación generada no es coherente.');
  }

  const explicacion = Array.isArray(obj.explicacion)
    ? obj.explicacion.map((s) => sanitizeString(s, 360)).filter(Boolean).slice(0, 5)
    : [];

  return {
    suficiente: true,
    limitacion: '',
    itemIds: uniqueIds,
    resumenEstilo: sanitizeString(obj.resumenEstilo, 100) || 'Combinación personalizada',
    explicacion:
      explicacion.length > 0
        ? explicacion
        : ['Combinación equilibrada creada con prendas reales de tu armario.'],
  };
}

export function validatePurchaseAttributes(raw: unknown): PurchaseIdentifiedAttributes {
  if (!raw || typeof raw !== 'object') {
    throw new Error('La respuesta de identificación del artículo no es un JSON válido.');
  }
  const obj = raw as Record<string, unknown>;

  const catRaw = sanitizeString(obj.categoria, 30);
  const categoria = (GARMENT_CATEGORIES.find(
    (c) => c.toLowerCase() === catRaw.toLowerCase(),
  ) ?? '') as GarmentCategory | '';

  const styleRaw = sanitizeString(obj.estilo, 30);
  const estilo = (STYLES.find((s) => s.toLowerCase() === styleRaw.toLowerCase()) ??
    '') as StyleOption | '';

  const fitRaw = sanitizeString(obj.ajuste, 30);
  const ajuste = (FIT_OPTIONS.find((f) => f.toLowerCase() === fitRaw.toLowerCase()) ??
    '') as FitOption | '';

  const coloresRaw = Array.isArray(obj.colores) ? obj.colores : [];
  const colores = Array.from(
    new Set(coloresRaw.map(normalizeColor).filter(Boolean)),
  ).slice(0, 4);
  const colorPrincipal = normalizeColor(obj.colorPrincipal) || colores[0] || '';
  if (colorPrincipal && !colores.includes(colorPrincipal)) {
    colores.unshift(colorPrincipal);
  }

  const temporadas = Array.isArray(obj.temporadas)
    ? Array.from(
        new Set(
          obj.temporadas
            .map((s) => sanitizeString(s, 20))
            .map((s) => SEASONS.find((v) => v.toLowerCase() === s.toLowerCase()))
            .filter((v): v is SeasonOption => Boolean(v)),
        ),
      )
    : [];

  const ocasiones = Array.isArray(obj.ocasiones)
    ? Array.from(
        new Set(
          obj.ocasiones
            .map((o) => sanitizeString(o, 20))
            .map((o) => OCCASIONS.find((v) => v.toLowerCase() === o.toLowerCase()))
            .filter((v): v is OccasionOption => Boolean(v)),
        ),
      )
    : [];

  const caracteristicasRelevantes = Array.isArray(obj.caracteristicasRelevantes)
    ? obj.caracteristicasRelevantes
        .map((c) => sanitizeOptionalAttribute(c, 60))
        .filter(Boolean)
        .slice(0, 8)
    : [];

  return {
    nombreSugerido: sanitizeOptionalAttribute(obj.nombreSugerido, 45),
    categoria,
    tipoPrenda: sanitizeOptionalAttribute(obj.tipoPrenda, 55),
    colorPrincipal,
    colores,
    estampado: sanitizeOptionalAttribute(obj.estampado, 35),
    estilo,
    ajuste,
    funcion: sanitizeOptionalAttribute(obj.funcion, 120),
    temporadas,
    ocasiones,
    caracteristicasRelevantes,
  };
}

export function validatePurchaseReflection(raw: unknown): PurchaseReflectionAIResult {
  if (!raw || typeof raw !== 'object') {
    throw new Error('La respuesta de reflexión no es un JSON válido.');
  }
  const obj = raw as Record<string, unknown>;
  const observaciones = Array.isArray(obj.observaciones)
    ? obj.observaciones.map((s) => sanitizeString(s, 420)).filter(Boolean).slice(0, 5)
    : [];
  const preguntasReflexion = Array.isArray(obj.preguntasReflexion)
    ? obj.preguntasReflexion.map((s) => sanitizeString(s, 300)).filter(Boolean).slice(0, 3)
    : [];

  if (observaciones.length === 0) {
    throw new Error('La IA no devolvió observaciones válidas.');
  }

  return { observaciones, preguntasReflexion };
}

export function validateWaitlistReflection(
  raw: unknown,
  inventory: CompactInventoryItem[],
): WaitlistReflectionAIResult {
  if (!raw || typeof raw !== 'object') {
    throw new Error('La respuesta de actividad reflexiva no es un JSON válido.');
  }
  const obj = raw as Record<string, unknown>;
  const invMap = new Map(inventory.filter((i) => !i.archivada).map((i) => [i.id, i]));

  const titulo =
    sanitizeString(obj.titulo, 90) || 'Pausa de reflexión consciente';
  const pasos = Array.isArray(obj.pasos)
    ? obj.pasos.map((s) => sanitizeString(s, 360)).filter(Boolean).slice(0, 4)
    : [];

  const rawOutfits = Array.isArray(obj.outfitsAlternativos)
    ? obj.outfitsAlternativos
    : [];

  const outfitsAlternativos: Array<{ itemIds: string[]; razon: string }> = [];

  for (const entry of rawOutfits.slice(0, 3)) {
    if (!entry || typeof entry !== 'object') continue;
    const e = entry as Record<string, unknown>;
    const rawIds = Array.isArray(e.itemIds)
      ? e.itemIds.map((id) => sanitizeString(id, 60)).filter(Boolean)
      : [];
    const uniqueIds = Array.from(new Set(rawIds));
    if (uniqueIds.length !== rawIds.length) continue;

    const matched: CompactInventoryItem[] = [];
    let allExist = true;
    for (const id of uniqueIds) {
      const item = invMap.get(id);
      if (!item) {
        allExist = false;
        break;
      }
      matched.push(item);
    }
    if (!allExist) continue;
    if (!isOutfitCoherent(matched).valid) continue;

    outfitsAlternativos.push({
      itemIds: uniqueIds,
      razon:
        sanitizeString(e.razon, 360) ||
        'Combinación creada con tus prendas actuales.',
    });
    if (outfitsAlternativos.length >= 2) break;
  }

  return {
    titulo,
    pasos:
      pasos.length > 0
        ? pasos
        : [
            'Imagina tres momentos reales de tu próxima semana en los que usarías este artículo.',
            'Revisa si alguna prenda que ya tienes cumple la misma función.',
          ],
    outfitsAlternativos,
  };
}

export function validateVisualReferencesAnalysis(raw: unknown): VisualReferencesAIResult {
  if (!raw || typeof raw !== 'object') {
    throw new Error('La respuesta de análisis de referencias visuales no es un JSON válido.');
  }
  const obj = raw as Record<string, unknown>;
  const cleanArr = (val: unknown, maxLen = 60, maxItems = 10): string[] =>
    Array.isArray(val)
      ? Array.from(
          new Set(
            val.map((s) => sanitizeOptionalAttribute(s, maxLen)).filter(Boolean),
          ),
        ).slice(0, maxItems)
      : [];

  return {
    patronesEsteticos: cleanArr(obj.patronesEsteticos, 50, 8),
    colores: cleanArr(obj.colores, 30, 10),
    cortesSiluetas: cleanArr(obj.cortesSiluetas, 55, 8),
    accesorios: cleanArr(obj.accesorios, 50, 8),
    tiposCombinaciones: cleanArr(obj.tiposCombinaciones, 80, 8),
    notas: sanitizeString(obj.notas, 320),
  };
}

export function validateSecondLifeListing(raw: unknown): SecondLifeListingAIResult {
  if (!raw || typeof raw !== 'object') {
    throw new Error('La respuesta de segunda vida no es un JSON válido.');
  }
  const obj = raw as Record<string, unknown>;
  const tituloPublicacion = sanitizeString(obj.tituloPublicacion, 80);
  const descripcionPublicacion = sanitizeString(obj.descripcionPublicacion, 750);
  const consejosReutilizacion = Array.isArray(obj.consejosReutilizacion)
    ? obj.consejosReutilizacion
        .map((s) => sanitizeString(s, 220))
        .filter(Boolean)
        .slice(0, 4)
    : [];

  if (!descripcionPublicacion) {
    throw new Error('Gemini no devolvió una descripción editable válida.');
  }

  return {
    tituloPublicacion: tituloPublicacion || 'Prenda disponible para segunda vida',
    descripcionPublicacion,
    consejosReutilizacion,
  };
}

import {
  isGarmentActive,
  type FitOption,
  type Garment,
  type GarmentCategory,
  type PurchaseIdentifiedAttributes,
  type StyleOption,
} from '../types/domain';

export type SimilarityMatchType = 'similar' | 'alternative';

export interface SimilarGarmentMatch {
  garment: Garment;
  matchType: SimilarityMatchType;
  score: number;
  reasons: string[];
}

export interface CategorizedSimilarityResult {
  similar: SimilarGarmentMatch[];
  alternatives: SimilarGarmentMatch[];
  all: SimilarGarmentMatch[];
}

interface SubtypeSpec {
  id: string;
  label: string;
  group: string;
  category: GarmentCategory;
  patterns: RegExp[];
}

type SleeveType = 'manga larga' | 'manga corta' | 'sin mangas' | 'manga tres cuartos';
type LengthType = 'largo' | 'midi' | 'corto';
type FormalityType = 'formal' | 'casual' | 'deportivo';

interface ExtractedProfile {
  subtype: SubtypeSpec | null;
  baseTypeTokens: string[];
  functionTokens: string[];
  structuralDetails: string[];
  sleeve: SleeveType | null;
  length: LengthType | null;
  formality: FormalityType | null;
  fit: FitOption | null;
}

/**
 * Ordenado de frases específicas a términos más generales para evitar falsas detecciones
 * (p. ej. "camisa polo" -> polo antes que camisa; "pantalón de vestir" antes que pantalón).
 */
const SUBTYPE_TAXONOMY: SubtypeSpec[] = [
  // Superiores
  {
    id: 'polo',
    label: 'Polo',
    group: 'top_polo',
    category: 'Superiores',
    patterns: [/\b(camisa\s+polo|playera\s+polo|polo)\b/],
  },
  {
    id: 'blusa',
    label: 'Blusa',
    group: 'top_vestir',
    category: 'Superiores',
    patterns: [/\b(blusas?|blus[oó]n(?:es)?|t[uú]nica)\b/],
  },
  {
    id: 'camisa',
    label: 'Camisa',
    group: 'top_vestir',
    category: 'Superiores',
    patterns: [/\b(camisas?|camisera|guayabera|oxford)\b/],
  },
  {
    id: 'camiseta',
    label: 'Camiseta',
    group: 'top_basico',
    category: 'Superiores',
    patterns: [/\b(camisetas?|playeras?|t[\s-]?shirts?|remeras?|franelas?)\b/],
  },
  {
    id: 'top',
    label: 'Top',
    group: 'top_entallado',
    category: 'Superiores',
    patterns: [
      /\b(crop\s*tops?|tops?|corset|bodysuits?|bodys?|musculosas?|tan[k]\s*tops?|sin\s+mangas)\b/,
    ],
  },
  {
    id: 'sudadera',
    label: 'Sudadera',
    group: 'top_abrigo_deportivo',
    category: 'Superiores',
    patterns: [/\b(sudaderas?|hoodies?|poleron(?:es)?|canguros?|buzos?)\b/],
  },
  {
    id: 'sueter',
    label: 'Suéter / Tejido',
    group: 'top_tejido',
    category: 'Superiores',
    patterns: [/\b(su[eé]ter(?:es)?|cardigans?|jerseys?|chompas?|tejidos?|chalecos?\s+tejidos?)\b/],
  },

  // Inferiores
  {
    id: 'pants_deportivo',
    label: 'Pants / Deportivo',
    group: 'bottom_deportivo',
    category: 'Inferiores',
    patterns: [
      /\b(pants|pantal[oó]n\s+deportivo|joggers?|leggings?|licras?|mallas?\s+deportivas?|ch[aá]ndal)\b/,
    ],
  },
  {
    id: 'pantalon_vestir',
    label: 'Pantalón de vestir',
    group: 'bottom_vestir',
    category: 'Inferiores',
    patterns: [
      /\b(pantal[oó]n(?:es)?\s+(?:de\s+vestir|sastre|de\s+pinzas|formal|chino)|palazzo|sastre)\b/,
    ],
  },
  {
    id: 'jeans',
    label: 'Jeans / Mezclilla',
    group: 'bottom_casual_denim',
    category: 'Inferiores',
    patterns: [/\b(jeans?|mezclilla|denim|vaqueros?)\b/],
  },
  {
    id: 'shorts',
    label: 'Short / Bermuda',
    group: 'bottom_corto',
    category: 'Inferiores',
    patterns: [/\b(shorts?|bermudas?|pantal[oó]n\s+corto)\b/],
  },
  {
    id: 'falda',
    label: 'Falda',
    group: 'bottom_falda',
    category: 'Inferiores',
    patterns: [/\b(faldas?|minifaldas?|polleras?)\b/],
  },
  {
    id: 'pantalon_casual',
    label: 'Pantalón casual',
    group: 'bottom_casual',
    category: 'Inferiores',
    patterns: [/\b(pantal[oó]n(?:es)?|cargo|gabardina)\b/],
  },

  // Vestidos
  {
    id: 'mono',
    label: 'Mono / Enterizo',
    group: 'dress_mono',
    category: 'Vestidos',
    patterns: [/\b(monos?|enterizos?|jumpsuits?|overol(?:es)?)\b/],
  },
  {
    id: 'vestido_fiesta',
    label: 'Vestido de vestir / fiesta',
    group: 'dress_formal',
    category: 'Vestidos',
    patterns: [/\b(vestido\s+(?:de\s+fiesta|de\s+noche|elegante|formal|gala|c[oó]ctel|largo))\b/],
  },
  {
    id: 'vestido_casual',
    label: 'Vestido',
    group: 'dress_casual',
    category: 'Vestidos',
    patterns: [/\b(vestidos?|soleros?)\b/],
  },

  // Abrigos
  {
    id: 'blazer',
    label: 'Blazer / Saco',
    group: 'outer_formal',
    category: 'Abrigos',
    patterns: [/\b(blazers?|sacos?|americanas?)\b/],
  },
  {
    id: 'abrigo',
    label: 'Abrigo / Gabardina',
    group: 'outer_abrigo',
    category: 'Abrigos',
    patterns: [/\b(abrigos?|gabardinas?|trench|tapados?|sobretodos?)\b/],
  },
  {
    id: 'chaleco',
    label: 'Chaleco',
    group: 'outer_chaleco',
    category: 'Abrigos',
    patterns: [/\b(chalecos?)\b/],
  },
  {
    id: 'chamarra',
    label: 'Chamarra / Chaqueta',
    group: 'outer_casual',
    category: 'Abrigos',
    patterns: [
      /\b(chamarras?|cazadoras?|chaquetas?|bombers?|bikers?|parkas?|rompevientos?|sobrecamisas?)\b/,
    ],
  },

  // Calzado
  {
    id: 'tenis',
    label: 'Tenis / Deportivos',
    group: 'shoe_sport_casual',
    category: 'Calzado',
    patterns: [/\b(tenis|sneakers?|zapatillas?\s+deportivas?|running|calzado\s+deportivo)\b/],
  },
  {
    id: 'tacones',
    label: 'Tacones',
    group: 'shoe_heels',
    category: 'Calzado',
    patterns: [/\b(tac[oó]n(?:es)?|stilettos?|zapatillas?\s+de\s+tac[oó]n|plataformas?)\b/],
  },
  {
    id: 'zapatos_vestir',
    label: 'Zapatos de vestir',
    group: 'shoe_formal',
    category: 'Calzado',
    patterns: [
      /\b(mocas[ií]n(?:es)?|oxfords?|loafers?|derbys?|brogues?|zapatos?\s+(?:de\s+vestir|formales?))\b/,
    ],
  },
  {
    id: 'botas',
    label: 'Botas / Botines',
    group: 'shoe_boots',
    category: 'Calzado',
    patterns: [/\b(botines?|botas?)\b/],
  },
  {
    id: 'sandalias',
    label: 'Sandalias / Flats',
    group: 'shoe_open_flat',
    category: 'Calzado',
    patterns: [/\b(sandalias?|huaraches?|flats|balerinas?|alpargatas?|chanclas?)\b/],
  },

  // Accesorios
  {
    id: 'bolso',
    label: 'Bolso / Mochila',
    group: 'acc_bag',
    category: 'Accesorios',
    patterns: [/\b(bolsos?|bolsas?|mochilas?|carteras?|bandoleras?|totes?|ri[nñ]oneras?)\b/],
  },
  {
    id: 'cinturon',
    label: 'Cinturón',
    group: 'acc_belt',
    category: 'Accesorios',
    patterns: [/\b(cintur[oó]n(?:es)?|fajas?)\b/],
  },
  {
    id: 'sombrero',
    label: 'Gorra / Sombrero',
    group: 'acc_head',
    category: 'Accesorios',
    patterns: [/\b(gorras?|sombreros?|boinas?|beanies?)\b/],
  },
  {
    id: 'bufanda',
    label: 'Bufanda / Pañuelo',
    group: 'acc_neck',
    category: 'Accesorios',
    patterns: [/\b(bufandas?|pa[nñ]uelos?|pashminas?|mascadas?)\b/],
  },
  {
    id: 'lentes',
    label: 'Lentes',
    group: 'acc_eyewear',
    category: 'Accesorios',
    patterns: [/\b(lentes|gafas)\b/],
  },
  {
    id: 'joyeria',
    label: 'Joyería / Reloj',
    group: 'acc_jewelry',
    category: 'Accesorios',
    patterns: [/\b(collares?|aretes?|pulseras?|anillos?|reloj(?:es)?)\b/],
  },
];

// Grupos afines capaces de servir como "alternativa funcional" dentro de la misma categoría
const RELATED_SUBTYPE_GROUPS: Array<[string, string]> = [
  ['top_vestir', 'top_polo'],
  ['top_vestir', 'top_entallado'],
  ['top_basico', 'top_polo'],
  ['top_tejido', 'top_abrigo_deportivo'],
  ['bottom_vestir', 'bottom_casual'],
  ['bottom_casual_denim', 'bottom_casual'],
  ['outer_formal', 'outer_abrigo'],
  ['outer_casual', 'outer_abrigo'],
  ['dress_formal', 'dress_casual'],
  ['shoe_formal', 'shoe_heels'],
  ['shoe_formal', 'shoe_boots'],
];

const RELATED_STYLE_PAIRS: Array<[StyleOption, StyleOption]> = [
  ['Elegante', 'Minimalista'],
  ['Elegante', 'Clásico'],
  ['Clásico', 'Minimalista'],
  ['Casual', 'Minimalista'],
  ['Casual', 'Juvenil'],
  ['Casual', 'Streetwear'],
  ['Juvenil', 'Creativo'],
  ['Juvenil', 'Streetwear'],
  ['Streetwear', 'Oversize'],
  ['Bohemio', 'Romántico'],
  ['Bohemio', 'Vintage'],
  ['Vintage', 'Clásico'],
  ['Minimalista', 'Deportivo'],
  ['Juvenil', 'Deportivo'],
];

const INCOMPATIBLE_STYLE_PAIRS: Array<[StyleOption, StyleOption]> = [
  ['Elegante', 'Deportivo'],
  ['Clásico', 'Streetwear'],
  ['Elegante', 'Streetwear'],
];

const LIGHT_NEUTRALS = new Set(['Blanco', 'Beige']);
const DARK_NEUTRALS = new Set(['Negro', 'Gris']);

// Palabras modificadoras o vacías que nunca deben contar como coincidencia de "tipo de prenda"
const STOP_AND_MODIFIER_WORDS = new Set([
  'para',
  'con',
  'sin',
  'tipo',
  'estilo',
  'color',
  'prenda',
  'articulo',
  'ropa',
  'uso',
  'manga',
  'mangas',
  'larga',
  'largo',
  'corta',
  'corto',
  'tres',
  'cuartos',
  'basica',
  'basico',
  'elegante',
  'casual',
  'formal',
  'deportivo',
  'deportiva',
  'minimalista',
  'juvenil',
  'creativo',
  'creativa',
  'holgado',
  'holgada',
  'regular',
  'entallado',
  'entallada',
  'blanco',
  'blanca',
  'negro',
  'negra',
  'gris',
  'azul',
  'morado',
  'morada',
  'beige',
  'denim',
  'rosa',
  'verde',
  'rojo',
  'roja',
  'cafe',
  'amarillo',
  'amarilla',
  'liso',
  'lisa',
  'estampado',
  'superior',
  'superiores',
  'inferior',
  'inferiores',
  'diario',
  'salidas',
  'salida',
  'trabajo',
  'fiesta',
  'deporte',
  'calor',
  'frio',
  'templado',
]);

const DETAIL_PATTERNS: Array<{ id: string; label: string; pattern: RegExp }> = [
  { id: 'botones', label: 'botones', pattern: /\b(botones?|abotonad[oa])\b/ },
  { id: 'cuello_camisero', label: 'cuello camisero', pattern: /\b(cuello\s+camisero|solapa)\b/ },
  { id: 'cuello_v', label: 'cuello en V', pattern: /\b(cuello\s+(?:en\s+)?v|escote\s+v)\b/ },
  { id: 'cuello_alto', label: 'cuello alto', pattern: /\b(cuello\s+alto|tortuga|cisne)\b/ },
  { id: 'cuello_redondo', label: 'cuello redondo', pattern: /\b(cuello\s+redondo|caja)\b/ },
  { id: 'capucha', label: 'capucha', pattern: /\b(capucha|gorro)\b/ },
  { id: 'cierre', label: 'cierre', pattern: /\b(cierre|cremallera|zip)\b/ },
  { id: 'bolsillos', label: 'bolsillos', pattern: /\b(bolsillos?|bolsas)\b/ },
  { id: 'satin', label: 'acabado satinado', pattern: /\b(sat[ií]n|satinad[oa]|seda|brillo)\b/ },
  { id: 'encaje', label: 'encaje o transparencia', pattern: /\b(encaje|gasa|transparencia|bordad[oa])\b/ },
  { id: 'tejido_punto', label: 'tejido de punto', pattern: /\b(tejido|punto|canal[eé]|acanalad[oa])\b/ },
  { id: 'mezclilla', label: 'mezclilla', pattern: /\b(mezclilla|denim)\b/ },
  { id: 'tiro_alto', label: 'tiro alto', pattern: /\b(tiro\s+alto|cintura\s+alta)\b/ },
  { id: 'plisado', label: 'plisado', pattern: /\b(plisad[oa]|pinzas)\b/ },
  { id: 'corte_recto', label: 'corte recto', pattern: /\b(corte\s+recto|rect[oa])\b/ },
  { id: 'corte_amplio', label: 'corte amplio / oversize', pattern: /\b(oversize|amplio|amplia|suelt[oa]|wide)\b/ },
  { id: 'agujetas', label: 'agujetas', pattern: /\b(agujetas|cordones)\b/ },
];

function normalizeText(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokenizeClean(text: string, stripModifiers = false): string[] {
  const tokens = normalizeText(text)
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 3);
  if (!stripModifiers) return Array.from(new Set(tokens));
  return Array.from(new Set(tokens.filter((t) => !STOP_AND_MODIFIER_WORDS.has(t))));
}

function tokenOverlap(a: string[], b: string[]): string[] {
  const setB = new Set(b);
  return a.filter((t) => setB.has(t));
}

function detectSubtype(primaryText: string, secondaryText: string, categoryHint?: GarmentCategory | ''): SubtypeSpec | null {
  const primaryNorm = normalizeText(primaryText);
  const fullNorm = normalizeText(`${primaryText} ${secondaryText}`);

  const searchOrder = categoryHint
    ? [
        ...SUBTYPE_TAXONOMY.filter((s) => s.category === categoryHint),
        ...SUBTYPE_TAXONOMY.filter((s) => s.category !== categoryHint),
      ]
    : SUBTYPE_TAXONOMY;

  for (const spec of searchOrder) {
    if (spec.patterns.some((p) => p.test(primaryNorm))) {
      return spec;
    }
  }
  for (const spec of searchOrder) {
    if (spec.patterns.some((p) => p.test(fullNorm))) {
      return spec;
    }
  }
  return null;
}

function detectSleeve(text: string): SleeveType | null {
  const norm = normalizeText(text);
  if (/\b(sin\s+mangas?|tirantes?|strapless|halter|sisas?)\b/.test(norm)) {
    return 'sin mangas';
  }
  if (/\b(manga\s+(?:3\/4|tres\s+cuartos)|3\/4)\b/.test(norm)) {
    return 'manga tres cuartos';
  }
  if (/\b(manga\s+larga|mangas\s+largas)\b/.test(norm)) {
    return 'manga larga';
  }
  if (/\b(manga\s+corta|mangas\s+cortas)\b/.test(norm)) {
    return 'manga corta';
  }
  return null;
}

function detectLength(text: string): LengthType | null {
  // Retira referencias de manga antes de evaluar largo total de la prenda
  const norm = normalizeText(text).replace(/\bmangas?\s+(?:largas?|cortas?|tres\s+cuartos|3\/4)\b/g, ' ');
  if (/\b(midi|a\s+media\s+pantorrilla)\b/.test(norm)) return 'midi';
  if (/\b(minifalda|mini|crop|cropped|corto|corta|arriba\s+de\s+la\s+rodilla)\b/.test(norm)) {
    return 'corto';
  }
  if (/\b(maxi|largo|larga|hasta\s+el\s+tobillo|tobiller[oa])\b/.test(norm)) {
    return 'largo';
  }
  return null;
}

function detectFit(explicitFit: FitOption | '' | undefined, text: string): FitOption | null {
  if (explicitFit === 'Holgado' || explicitFit === 'Regular' || explicitFit === 'Entallado') {
    return explicitFit;
  }
  const norm = normalizeText(text);
  if (/\b(oversize|holgad[oa]|amplio|amplia|suelt[oa]|boxy|relajad[oa])\b/.test(norm)) {
    return 'Holgado';
  }
  if (/\b(entallad[oa]|ajustad[oa]|cenid[oa]|pegad[oa]|slim|skinny|cuerpo)\b/.test(norm)) {
    return 'Entallado';
  }
  if (/\b(corte\s+recto|rect[oa]|regular|cl[aá]sic[oa])\b/.test(norm)) {
    return 'Regular';
  }
  return null;
}

function detectFormality(
  style: StyleOption | string | undefined,
  occasions: string[],
  text: string,
  subtype: SubtypeSpec | null,
): FormalityType | null {
  const norm = normalizeText(text);

  if (
    style === 'Deportivo' ||
    occasions.includes('Deporte') ||
    subtype?.group === 'bottom_deportivo' ||
    subtype?.group === 'top_abrigo_deportivo' ||
    /\b(deportiv[oa]s?|gym|gimnasio|entrenamiento|running|yoga|correr|ch[aá]ndal|atl[eé]tic[oa])\b/.test(
      norm,
    )
  ) {
    return 'deportivo';
  }

  if (
    style === 'Elegante' ||
    style === 'Clásico' ||
    occasions.includes('Eventos formales') ||
    subtype?.id === 'pantalon_vestir' ||
    subtype?.id === 'blazer' ||
    subtype?.id === 'zapatos_vestir' ||
    subtype?.id === 'tacones' ||
    subtype?.id === 'vestido_fiesta' ||
    /\b(elegante|formal(?:es)?|de\s+vestir|sastre|gala|c[oó]ctel|oficina|ejecutiv[oa]|ceremonia|sat[ií]n|seda)\b/.test(
      norm,
    )
  ) {
    return 'formal';
  }

  if (
    style === 'Juvenil' ||
    style === 'Casual' ||
    style === 'Streetwear' ||
    style === 'Oversize' ||
    subtype?.id === 'camiseta' ||
    subtype?.id === 'jeans' ||
    subtype?.id === 'shorts' ||
    /\b(b[aá]sic[oa]s?|diario|informal|cotidian[oa]|urbano|casual(?:es)?)\b/.test(norm) ||
    (occasions.length === 1 &&
      (occasions[0] === 'Casual' ||
        occasions[0] === 'Actividades cotidianas' ||
        occasions[0] === 'Universidad'))
  ) {
    return 'casual';
  }

  if (occasions.includes('Trabajo') || occasions.includes('Fiesta')) {
    return 'formal';
  }

  return null;
}

function extractDetails(text: string): string[] {
  const norm = normalizeText(text);
  const found: string[] = [];
  for (const item of DETAIL_PATTERNS) {
    if (item.pattern.test(norm)) {
      found.push(item.label);
    }
  }
  return found;
}

function stripSubtypeTokens(tokens: string[], subtype: SubtypeSpec | null): string[] {
  if (!subtype) return tokens;
  return tokens.filter((t) => !subtype.patterns.some((p) => p.test(t)));
}

function extractCandidateProfile(c: PurchaseIdentifiedAttributes): ExtractedProfile {
  const primaryText = `${c.tipoPrenda} ${c.nombreSugerido}`;
  const fullText = `${primaryText} ${c.funcion} ${c.caracteristicasRelevantes.join(' ')} ${c.estilo}`;
  const subtype = detectSubtype(primaryText, `${c.funcion} ${c.caracteristicasRelevantes.join(' ')}`, c.categoria);

  return {
    subtype,
    baseTypeTokens: tokenizeClean(primaryText, true),
    functionTokens: stripSubtypeTokens(
      tokenizeClean(`${c.funcion} ${c.caracteristicasRelevantes.join(' ')}`, true),
      subtype,
    ),
    structuralDetails: extractDetails(fullText),
    sleeve: detectSleeve(fullText),
    length: detectLength(fullText),
    formality: detectFormality(c.estilo, c.ocasiones, fullText, subtype),
    fit: detectFit(c.ajuste, fullText),
  };
}

function extractGarmentProfile(g: Garment): ExtractedProfile {
  const primaryText = `${g.tipoPrenda} ${g.nombre}`;
  const fullText = `${primaryText} ${g.notas} ${g.ajuste} ${g.estilo}`;
  const subtype = detectSubtype(primaryText, g.notas, g.categoria);

  return {
    subtype,
    baseTypeTokens: tokenizeClean(primaryText, true),
    functionTokens: stripSubtypeTokens(
      tokenizeClean(`${g.nombre} ${g.notas} ${g.tipoPrenda}`, true),
      subtype,
    ),
    structuralDetails: extractDetails(fullText),
    sleeve: detectSleeve(fullText),
    length: detectLength(fullText),
    formality: detectFormality(g.estilo, g.ocasiones, fullText, subtype),
    fit: detectFit(g.ajuste, fullText),
  };
}

function areGroupsRelated(g1: string, g2: string): boolean {
  if (g1 === g2) return true;
  return RELATED_SUBTYPE_GROUPS.some(
    ([a, b]) => (a === g1 && b === g2) || (a === g2 && b === g1),
  );
}

function areStylesCompatible(s1: StyleOption | string | '', s2: StyleOption | string | ''): 'same' | 'compatible' | 'incompatible' | 'neutral' {
  if (!s1 || !s2) return 'neutral';
  if (s1.toLowerCase() === s2.toLowerCase()) return 'same';
  if (INCOMPATIBLE_STYLE_PAIRS.some(([a, b]) => (a === s1 && b === s2) || (a === s2 && b === s1))) {
    return 'incompatible';
  }
  if (RELATED_STYLE_PAIRS.some(([a, b]) => (a === s1 && b === s2) || (a === s2 && b === s1))) {
    return 'compatible';
  }
  return 'neutral';
}

function isSameNeutralFamily(c1: string, c2: string): boolean {
  if (!c1 || !c2 || c1 === c2) return false;
  return (
    (LIGHT_NEUTRALS.has(c1) && LIGHT_NEUTRALS.has(c2)) ||
    (DARK_NEUTRALS.has(c1) && DARK_NEUTRALS.has(c2))
  );
}

/**
 * Compara prendas priorizando tipo específico de prenda, función, estilo, corte y
 * características estructurales por encima de la categoría genérica o colores neutros.
 *
 * Distingue estrictamente entre:
 * - 'similar': prendas realmente equivalentes en tipo específico, estilo, corte y rasgos.
 * - 'alternative': alternativas funcionales que cubren la misma necesidad/ocasión sin contradicciones fuertes.
 * No fuerza coincidencias aunque el armario sea reducido.
 */
export function findSimilarGarments(
  candidate: PurchaseIdentifiedAttributes,
  inventory: Garment[],
): SimilarGarmentMatch[] {
  if (!Array.isArray(inventory)) return [];
  const active = inventory.filter((g) => isGarmentActive(g));
  if (active.length === 0) return [];

  const cand = extractCandidateProfile(candidate);
  const candColors = new Set(
    [candidate.colorPrincipal, ...candidate.colores].map((c) => c.toLowerCase()).filter(Boolean),
  );
  const resolvedCandCategory = candidate.categoria || cand.subtype?.category || '';

  const matches: SimilarGarmentMatch[] = [];

  for (const g of active) {
    const gp = extractGarmentProfile(g);
    const resolvedGarmentCategory = g.categoria || gp.subtype?.category || '';

    // Exige compatibilidad de categoría cuando ambas son conocidas
    if (
      resolvedCandCategory &&
      resolvedGarmentCategory &&
      resolvedCandCategory !== resolvedGarmentCategory
    ) {
      continue;
    }

    let score = 0;
    const reasons: string[] = [];

    // 1. TIPO ESPECÍFICO DE PRENDA (factor principal: hasta 0.36)
    let exactSubtypeMatch = false;
    let relatedSubtypeMatch = false;
    let unrelatedSubtype = false;

    if (cand.subtype && gp.subtype) {
      if (cand.subtype.id === gp.subtype.id) {
        exactSubtypeMatch = true;
        score += 0.36;
        reasons.push(`Mismo tipo específico (${gp.subtype.label})`);
      } else if (areGroupsRelated(cand.subtype.group, gp.subtype.group)) {
        relatedSubtypeMatch = true;
        score += 0.18;
        reasons.push(`Tipo afín (${gp.subtype.label})`);
      } else {
        unrelatedSubtype = true;
      }
    } else {
      // Respaldo limpio sin stop-words ni modificadores ("manga", "negra", "basica", etc.)
      const baseHits = tokenOverlap(cand.baseTypeTokens, gp.baseTypeTokens);
      if (baseHits.length > 0 && !cand.subtype && !gp.subtype) {
        exactSubtypeMatch = true;
        score += Math.min(0.32, 0.24 + (baseHits.length - 1) * 0.08);
        reasons.push(`Mismo tipo de prenda (${g.tipoPrenda || baseHits[0]})`);
      } else if (cand.subtype || gp.subtype) {
        // Si uno fue clasificado con certeza (ej. Blusa) y el otro no comparte el término limpio
        unrelatedSubtype = true;
      }
    }

    // 2. FUNCIÓN, FORMALIDAD Y OCASIONES DE USO (peso alto: hasta 0.24)
    const sharedOccasions = candidate.ocasiones.filter((o) => g.ocasiones.includes(o));
    const sharedFunctionTokens = tokenOverlap(cand.functionTokens, gp.functionTokens);
    const hasFunctionalOverlap = sharedOccasions.length > 0 || sharedFunctionTokens.length > 0;

    if (sharedOccasions.length > 0) {
      score += Math.min(0.14, sharedOccasions.length * 0.07);
      reasons.push(`Sirve para ${sharedOccasions.slice(0, 2).join(', ').toLowerCase()}`);
    }
    if (sharedFunctionTokens.length > 0) {
      score += Math.min(0.1, sharedFunctionTokens.length * 0.05);
      if (sharedOccasions.length === 0) {
        reasons.push(`Función compartida (${sharedFunctionTokens.slice(0, 2).join(', ')})`);
      }
    }

    const strictFormalityConflict =
      Boolean(cand.formality && gp.formality && cand.formality !== gp.formality) &&
      ((cand.formality === 'formal' && gp.formality !== 'formal') ||
        (gp.formality === 'formal' && cand.formality !== 'formal'));

    const sportCasualShift =
      Boolean(cand.formality && gp.formality && cand.formality !== gp.formality) &&
      ((cand.formality === 'deportivo' && gp.formality === 'casual') ||
        (cand.formality === 'casual' && gp.formality === 'deportivo'));

    if (cand.formality && gp.formality && cand.formality === gp.formality) {
      score += 0.1;
      if (sharedOccasions.length === 0 && sharedFunctionTokens.length === 0) {
        const regLabel =
          gp.formality === 'formal'
            ? 'Uso formal / vestir'
            : gp.formality === 'deportivo'
              ? 'Uso deportivo'
              : 'Uso casual diario';
        reasons.push(regLabel);
      }
    } else if (strictFormalityConflict) {
      score -= 0.24;
    } else if (sportCasualShift) {
      score -= 0.06;
    }

    // 3. ESTILO (peso: hasta 0.16)
    const styleRel = areStylesCompatible(candidate.estilo, g.estilo);
    const styleConflict = styleRel === 'incompatible';
    if (styleRel === 'same') {
      score += 0.16;
      reasons.push(`Mismo estilo (${g.estilo})`);
    } else if (styleRel === 'compatible' && (exactSubtypeMatch || relatedSubtypeMatch || hasFunctionalOverlap)) {
      score += 0.06;
      reasons.push(`Estilo compatible (${g.estilo})`);
    } else if (styleConflict) {
      score -= 0.14;
    }

    // 4. CORTE / AJUSTE Y CARACTERÍSTICAS ESTRUCTURALES (peso: hasta 0.18)
    let fitConflict = false;
    if (cand.fit && gp.fit) {
      if (cand.fit === gp.fit) {
        score += 0.08;
        reasons.push(`Mismo corte (${gp.fit.toLowerCase()})`);
      } else if (
        (cand.fit === 'Entallado' && gp.fit === 'Holgado') ||
        (cand.fit === 'Holgado' && gp.fit === 'Entallado')
      ) {
        fitConflict = true;
        score -= 0.08;
      }
    }

    let sleeveConflict = false;
    if (cand.sleeve && gp.sleeve) {
      if (cand.sleeve === gp.sleeve) {
        score += 0.07;
        reasons.push(`Mismo largo de manga (${gp.sleeve})`);
      } else {
        sleeveConflict = true;
        score -= 0.14;
      }
    }

    let lengthConflict = false;
    if (cand.length && gp.length) {
      if (cand.length === gp.length) {
        score += 0.05;
        reasons.push(`Mismo largo (${gp.length})`);
      } else if (
        (cand.length === 'largo' && gp.length === 'corto') ||
        (cand.length === 'corto' && gp.length === 'largo')
      ) {
        lengthConflict = true;
        score -= 0.12;
      }
    }

    const sharedDetails = tokenOverlap(cand.structuralDetails, gp.structuralDetails);
    if (sharedDetails.length > 0) {
      score += Math.min(0.08, sharedDetails.length * 0.04);
      reasons.push(`Detalles afines (${sharedDetails.slice(0, 2).join(', ')})`);
    }

    if (
      candidate.estampado &&
      g.estampado &&
      candidate.estampado.toLowerCase() === g.estampado.toLowerCase()
    ) {
      const isPlain = candidate.estampado.toLowerCase() === 'liso';
      score += isPlain ? 0.02 : 0.06;
      if (!isPlain) {
        reasons.push(`Mismo estampado (${g.estampado.toLowerCase()})`);
      }
    }

    // 5. COLOR Y TEMPORADAS (factores complementarios; nunca suficientes por sí solos)
    const gColors = [g.color, ...g.colores].map((c) => c.toLowerCase()).filter(Boolean);
    const matchingColor = gColors.find((c) => candColors.has(c));
    if (matchingColor) {
      score += 0.12;
      reasons.push(`Mismo color (${g.color || matchingColor})`);
    } else if (
      candidate.colorPrincipal &&
      g.color &&
      isSameNeutralFamily(candidate.colorPrincipal, g.color) &&
      (exactSubtypeMatch || relatedSubtypeMatch)
    ) {
      score += 0.02;
    }

    const sharedSeasons = candidate.temporadas.filter((s) => g.temporadas.includes(s));
    if (sharedSeasons.length > 0 && (exactSubtypeMatch || relatedSubtypeMatch || hasFunctionalOverlap)) {
      score += 0.04;
    }

    const normalizedScore = Number(Math.max(0, Math.min(1, score)).toFixed(2));
    const hasMajorConflict =
      sleeveConflict ||
      lengthConflict ||
      strictFormalityConflict ||
      sportCasualShift ||
      styleConflict ||
      fitConflict;

    // Conteo de señales sustantivas no cromáticas (evita falsos positivos por categoría + color)
    const substantiveSignals = [
      exactSubtypeMatch || relatedSubtypeMatch,
      sharedOccasions.length > 0 ||
        sharedFunctionTokens.length > 0 ||
        Boolean(cand.formality && gp.formality && cand.formality === gp.formality),
      styleRel === 'same' || styleRel === 'compatible',
      cand.fit && gp.fit && cand.fit === gp.fit,
      cand.sleeve && gp.sleeve && cand.sleeve === gp.sleeve,
      sharedDetails.length > 0,
    ].filter(Boolean).length;

    const qualifiesAsSimilar =
      exactSubtypeMatch &&
      !hasMajorConflict &&
      substantiveSignals >= 2 &&
      normalizedScore >= 0.58;

    const qualifiesAsAlternative =
      !qualifiesAsSimilar &&
      !strictFormalityConflict &&
      !styleConflict &&
      (!unrelatedSubtype || (hasFunctionalOverlap && (styleRel === 'same' || cand.formality === gp.formality))) &&
      (!sportCasualShift || exactSubtypeMatch || (relatedSubtypeMatch && hasFunctionalOverlap)) &&
      substantiveSignals >= 2 &&
      (exactSubtypeMatch || relatedSubtypeMatch || hasFunctionalOverlap) &&
      normalizedScore >= 0.44;

    if (qualifiesAsSimilar && reasons.length > 0) {
      matches.push({
        garment: g,
        matchType: 'similar',
        score: normalizedScore,
        reasons: reasons.slice(0, 4),
      });
    } else if (qualifiesAsAlternative && reasons.length > 0) {
      matches.push({
        garment: g,
        matchType: 'alternative',
        score: normalizedScore,
        reasons: reasons.slice(0, 4),
      });
    }
  }

  return matches.sort((a, b) => {
    if (a.matchType !== b.matchType) {
      return a.matchType === 'similar' ? -1 : 1;
    }
    return b.score - a.score;
  });
}

export function categorizeSimilarGarments(
  candidate: PurchaseIdentifiedAttributes,
  inventory: Garment[],
): CategorizedSimilarityResult {
  const all = findSimilarGarments(candidate, inventory);
  return {
    similar: all.filter((m) => m.matchType === 'similar'),
    alternatives: all.filter((m) => m.matchType === 'alternative'),
    all,
  };
}

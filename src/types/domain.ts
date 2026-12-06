export const GARMENT_CATEGORIES = [
  'Superiores',
  'Inferiores',
  'Vestidos',
  'Abrigos',
  'Calzado',
  'Accesorios',
] as const;

export type GarmentCategory = (typeof GARMENT_CATEGORIES)[number];

export const STYLES = [
  'Minimalista',
  'Casual',
  'Clásico',
  'Juvenil',
  'Elegante',
  'Deportivo',
  'Creativo',
  'Vintage',
  'Streetwear',
  'Bohemio',
  'Romántico',
  'Oversize',
] as const;

export type StyleOption = (typeof STYLES)[number];

export const OCCASIONS = [
  'Casual',
  'Actividades cotidianas',
  'Universidad',
  'Trabajo',
  'Eventos formales',
  'Fiesta',
  'Salida',
  'Viajes',
  'Deporte',
] as const;

export type OccasionOption = (typeof OCCASIONS)[number];

export const SEASONS = ['Calor', 'Templado', 'Frío'] as const;

export type SeasonOption = (typeof SEASONS)[number];

export const WEATHERS = ['Calor', 'Templado', 'Frío', 'Lluvia'] as const;

export type WeatherOption = (typeof WEATHERS)[number];

export const FIT_OPTIONS = ['Holgado', 'Regular', 'Entallado'] as const;
export type FitOption = (typeof FIT_OPTIONS)[number];

export const COMFORT_OPTIONS = ['Cómodo', 'Equilibrado', 'Arreglado'] as const;
export type ComfortOption = (typeof COMFORT_OPTIONS)[number];

export const DRESSING_PRIORITIES = [
  'Comodidad',
  'Equilibrio entre comodidad y estética',
  'Estética y presentación',
  'Depende de la ocasión',
  'Sin preferencia',
] as const;

export type DressingPriority = (typeof DRESSING_PRIORITIES)[number];

export const CLIMATE_PREFERENCES = [
  'Templado',
  'Calor',
  'Frío',
  'Lluvia',
  'Variable',
] as const;

export type ClimatePreference = (typeof CLIMATE_PREFERENCES)[number];

export const HABITUAL_ACTIVITIES = [
  'Universidad',
  'Trabajo de oficina',
  'Caminatas diarias',
  'Transporte público',
  'Actividades sociales',
  'Trabajo remoto',
  'Viajes frecuentes',
  'Ejercicio ligero',
] as const;

export const PREFERRED_MATERIALS = [
  'Algodón',
  'Lino',
  'Viscosa',
  'Modal',
  'Mezclilla flexible',
  'Tejidos suaves',
  'Punto fino',
  'Lana ligera',
] as const;

export const AVOIDED_MATERIALS = [
  'Telas ásperas',
  'Poliéster rígido',
  'Lana que pica',
  'Acrílico grueso',
  'Sintéticos poco transpirables',
  'Encaje rígido',
] as const;

export const FAVORITE_PRINTS = [
  'Lisos',
  'Rayas finas',
  'Microestampados discretos',
  'Cuadros suaves',
  'Floral sutil',
  'Lunares discretos',
] as const;

export const NECKLINE_PREFERENCES = [
  'Cuello redondo',
  'Cuello en V sutil',
  'Cuello camisero',
  'Cuello alto / tortuga',
  'Escote cuadrado',
  'Cuello barco',
] as const;

export const SLEEVE_PREFERENCES = [
  'Manga corta relajada',
  'Manga larga',
  'Manga 3/4',
  'Sin mangas',
  'Manga amplia',
  'Manga ajustada',
] as const;

export const CUT_SILHOUETTE_OPTIONS = [
  'Tiro alto',
  'Pierna ancha',
  'Corte recto',
  'Corte en A',
  'Oversize',
  'Ligeramente entallado',
  'Chamarras cortas',
  'Largo midi',
] as const;

export const FOOTWEAR_PREFERENCES = [
  'Tenis',
  'Mocasines',
  'Botines',
  'Sandalias planas',
  'Tacón bajo',
  'Plataformas cómodas',
] as const;

export const ACCESSORY_PREFERENCES = [
  'Accesorios minimalistas',
  'Joyería dorada',
  'Joyería plateada',
  'Bolsos tote',
  'Bolsos cruzados',
  'Cinturones delgados',
  'Pañuelos ligeros',
] as const;

export const AESTHETIC_DETAILS_FAVORITE = [
  'Líneas limpias',
  'Tejidos suaves',
  'Acabados minimalistas',
  'Tonos neutros y pasteles',
  'Botones discretos',
  'Capas ligeras',
] as const;

export const AESTHETIC_DETAILS_AVOID = [
  'Logotipos llamativos',
  'Transparencias pronunciadas',
  'Tacones demasiado altos',
  'Telas ásperas',
  'Lentejuelas o brillos intensos',
  'Cortes demasiado ajustados',
] as const;

export const GARMENT_STATUSES = [
  'activa',
  'archivada',
  'vendida',
  'donada',
  'intercambiada',
] as const;

export type GarmentStatus = (typeof GARMENT_STATUSES)[number];

export const COLOR_SWATCHES: Record<string, string> = {
  Blanco: '#EEF0F6',
  Negro: '#2B2B36',
  Gris: '#A3A8BC',
  Azul: '#2F6FE0',
  Morado: '#7B3FD0',
  Beige: '#D8C2A0',
  Denim: '#5B7FB5',
  Rosa: '#E58AB0',
  Verde: '#4FA37A',
  Rojo: '#D64550',
  Café: '#8A624A',
  Amarillo: '#E5B94C',
};

export interface CustomColorItem {
  nombre: string;
  hex: string;
}

export interface WearLogEntry {
  id: string;
  timestamp: number;
  outfitId?: string;
}

export interface GarmentSecondLifeInfo {
  accionObjetivo?: 'reutilizar' | 'reparar' | 'donar' | 'intercambiar' | 'vender' | '';
  estadoConservacion?: string;
  precioSugeridoUsuario?: number | null;
  descripcionPublicacion?: string;
  notasReparacion?: string;
  fechaEstado?: number | null;
}

export interface Garment {
  id: string;
  domainCategory: 'ropa';
  nombre: string;
  categoria: GarmentCategory | '';
  tipoPrenda: string;
  color: string;
  colores: string[];
  estampado: string;
  estilo: StyleOption | string;
  ajuste: FitOption | '';
  temporadas: SeasonOption[];
  ocasiones: OccasionOption[];
  comodidad: 1 | 2 | 3 | null;
  material: string;
  talla: string;
  marca: string;
  precio: number | null;
  fechaAdquisicion: string;
  notas: string;
  img: string | null;
  thumb?: string | null;
  imgHash?: string | null;
  archivada: boolean;
  estado?: GarmentStatus;
  segundaVida?: GarmentSecondLifeInfo;
  creadaEn: number;
  log: number[];
  aiAnalyzed?: boolean;
}

export function getGarmentStatus(g: Pick<Garment, 'archivada' | 'estado'>): GarmentStatus {
  if (g.estado && GARMENT_STATUSES.includes(g.estado)) {
    return g.estado;
  }
  return g.archivada ? 'archivada' : 'activa';
}

export function isGarmentActive(g: Pick<Garment, 'archivada' | 'estado'>): boolean {
  return !g.archivada && (!g.estado || g.estado === 'activa');
}

export interface OutfitGenerationCriteria {
  ocasion: OccasionOption;
  clima: WeatherOption;
  estilo: StyleOption | string;
  comodidad: DressingPriority | ComfortOption;
  incluirPrendaId: string;
  modoRecuperacion: boolean;
}

export interface OutfitVisualization {
  mode: 'ai' | 'enhanced';
  img: string | null;
  nota: string;
  creadoEn: number;
}

export interface Outfit {
  id: string;
  sig: string;
  itemIds: string[];
  explicacion: string[];
  resumenEstilo: string;
  criterios: {
    ocasion: OccasionOption;
    clima: WeatherOption;
    estilo: StyleOption | string;
    comodidad: DressingPriority | ComfortOption | string;
  };
  source: 'gemini' | 'manual';
  creadoEn: number;
  favorito: boolean;
  usadoEn: number[];
  visualizacion?: OutfitVisualization | null;
}

export interface PurchaseIdentifiedAttributes {
  nombreSugerido: string;
  categoria: GarmentCategory | '';
  tipoPrenda: string;
  colorPrincipal: string;
  colores: string[];
  estampado: string;
  estilo: StyleOption | string;
  ajuste?: FitOption | '';
  funcion: string;
  temporadas: SeasonOption[];
  ocasiones: OccasionOption[];
  caracteristicasRelevantes: string[];
}

export interface PurchaseReflectionAnswers {
  necesidad?: 'Lo necesito' | 'Me gustaría' | 'No estoy seguro/a';
  frecuencia?:
    | 'Varias veces por semana'
    | 'Una vez por semana'
    | 'Una vez al mes'
    | 'Solo en ocasiones especiales';
  presupuesto?: 'Cómodo' | 'Ajustado' | 'Fuera de mi presupuesto';
  motivacion?:
    | 'Necesidad'
    | 'Una ocasión'
    | 'Me gusta mucho'
    | 'Oferta o descuento'
    | 'Estado de ánimo'
    | 'Tendencia';
  urgenciaInicial?: 1 | 2 | 3 | 4 | 5;
  urgenciaPosterior?: 1 | 2 | 3 | 4 | 5;
}

export interface PurchaseEvaluation {
  id: string;
  descripcion: string;
  precio: number | null;
  img: string | null;
  atributos: PurchaseIdentifiedAttributes;
  respuestas: PurchaseReflectionAnswers;
  observacionesIA: string[];
  preguntasReflexion: string[];
  similaresIds: string[];
  creadoEn: number;
}

export type WaitlistDecision = 'pendiente' | 'evitado' | 'comprado';

export interface WaitlistItem {
  id: string;
  domainCategory: 'ropa';
  nombre: string;
  categoria: GarmentCategory | '';
  tipoPrenda: string;
  color: string;
  estilo: StyleOption | string;
  funcion: string;
  precio: number | null;
  img: string | null;
  agregadoEn: number;
  fechaRevision: number;
  notasReflexion: string;
  respuestas?: PurchaseReflectionAnswers;
  urgenciaInicial?: 1 | 2 | 3 | 4 | 5 | null;
  urgenciaPosterior?: 1 | 2 | 3 | 4 | 5 | null;
  actividadReflexionIA?: {
    titulo: string;
    pasos: string[];
    outfitsAlternativos: Array<{
      itemIds: string[];
      razon: string;
    }>;
  } | null;
  decision: WaitlistDecision;
  decididoEn: number | null;
}

export interface VisualReferenceImage {
  id: string;
  titulo: string;
  img: string | null;
  thumb: string | null;
  imgHash?: string | null;
  creadaEn: number;
}

export interface VisualStyleSummary {
  patronesEsteticos: string[];
  colores: string[];
  cortesSiluetas: string[];
  accesorios: string[];
  tiposCombinaciones: string[];
  notas: string;
  confirmado: boolean;
  actualizadoEn: number | null;
}

export interface UserProfile {
  nombre: string;
  estatura: string;
  estiloDeVida: string;
  climaPredominante: ClimatePreference | '';
  actividadesHabituales: string[];
  estilos: string[];
  estilosPersonalizados: string[];
  coloresFavoritos: string[];
  coloresEvitar: string[];
  coloresPersonalizados: CustomColorItem[];
  preferenciasPersonalizadas: string[];
  ajustesPreferidos: Array<FitOption | 'Sin preferencia'>;
  prioridadVestir: DressingPriority;
  ocasionesFrecuentes: OccasionOption[];
  materialesPreferidos: string[];
  materialesEvitados: string[];
  estampadosFavoritos: string[];
  escotesPreferidos: string[];
  mangasPreferidas: string[];
  cortesSiluetasPreferidos: string[];
  calzadoPreferido: string[];
  accesoriosPreferidos: string[];
  detallesEsteticosFavoritos: string[];
  detallesEsteticosEvitar: string[];
  descripcionGustos: string;
  proporcionesNotas: string;
  tema: 'auto' | 'light' | 'dark';
  recordatorios: boolean;
}

export interface AIConsentState {
  consented: boolean;
  includeProfileInAI: boolean;
  consentedAt: number | null;
}

export const CIRCULAR_LISTING_TYPES = ['venta', 'intercambio', 'donacion'] as const;
export type CircularListingType = (typeof CIRCULAR_LISTING_TYPES)[number];

export const CIRCULAR_LISTING_CONDITIONS = [
  'Como nueva',
  'Muy buen estado',
  'Buen estado',
  'Con detalles visibles',
] as const;
export type CircularListingCondition = (typeof CIRCULAR_LISTING_CONDITIONS)[number];

export const CIRCULAR_LISTING_STATUSES = [
  'disponible',
  'reservada',
  'vendida',
  'intercambiada',
  'donada',
  'retirada',
] as const;
export type CircularListingStatus = (typeof CIRCULAR_LISTING_STATUSES)[number];

export interface CircularListing {
  id: string;
  isOwnListing: boolean;
  isSimulated: boolean;
  sourceGarmentId: string | null;
  publicadoPor: string;
  ubicacionReferencia?: string;
  tipoPublicacion: CircularListingType;
  estadoPublicacion: CircularListingStatus;
  titulo: string;
  descripcion: string;
  estadoConservacion: string;
  precioMXN: number | null;
  intercambioBusca?: string;
  categoria: GarmentCategory | '';
  tipoPrenda: string;
  color: string;
  colores: string[];
  estampado: string;
  estilo: StyleOption | string;
  ajuste: FitOption | '';
  temporadas: SeasonOption[];
  ocasiones: OccasionOption[];
  material: string;
  talla: string;
  marca: string;
  img: string | null;
  thumb: string | null;
  creadoEn: number;
  actualizadoEn: number;
  reservadaPor?: string;
  notasEstado?: string;
}

export type CircularTransactionAction =
  | 'venta_confirmada'
  | 'intercambio_confirmado'
  | 'donacion_confirmada'
  | 'compra_simulada'
  | 'intercambio_simulado'
  | 'donacion_recibida_simulada'
  | 'reserva_simulada';

export interface CircularTransactionRecord {
  id: string;
  listingId: string;
  tituloPrenda: string;
  accion: CircularTransactionAction;
  montoMXN: number | null;
  contraparte: string;
  offeredGarmentId?: string | null;
  acquiredGarmentId?: string | null;
  addedToWardrobe: boolean;
  simulada: boolean;
  fecha: number;
  notas?: string;
}

export interface ConsumeLessData {
  version: 1;
  mode: 'real' | 'demo';
  profile: UserProfile;
  aiConsent: AIConsentState;
  garments: Garment[];
  outfits: Outfit[];
  evaluations: PurchaseEvaluation[];
  waitlist: WaitlistItem[];
  visualReferences: VisualReferenceImage[];
  visualSummary: VisualStyleSummary;
  circularListings: CircularListing[];
  circularTransactions: CircularTransactionRecord[];
}

export interface GarmentAIAnalysisResult {
  nombreSugerido: string;
  categoria: GarmentCategory | '';
  tipoPrenda: string;
  colorPrincipal: string;
  colores: string[];
  estampado: string;
  estilo: StyleOption | '';
  ajusteAparente: FitOption | '';
  temporadas: SeasonOption[];
  ocasiones: OccasionOption[];
  comodidadEstimada: 1 | 2 | 3 | null;
  observacionesVisuales: string;
}

export interface OutfitAIResult {
  suficiente: boolean;
  limitacion?: string;
  itemIds: string[];
  resumenEstilo: string;
  explicacion: string[];
}

export interface PurchaseReflectionAIResult {
  observaciones: string[];
  preguntasReflexion: string[];
}

export interface WaitlistReflectionAIResult {
  titulo: string;
  pasos: string[];
  outfitsAlternativos: Array<{
    itemIds: string[];
    razon: string;
  }>;
}

export interface VisualReferencesAIResult {
  patronesEsteticos: string[];
  colores: string[];
  cortesSiluetas: string[];
  accesorios: string[];
  tiposCombinaciones: string[];
  notas: string;
}

export interface SecondLifeListingAIResult {
  tituloPublicacion: string;
  descripcionPublicacion: string;
  consejosReutilizacion: string[];
}

export interface OutfitVisualizationAIResult {
  available: boolean;
  imageDataUrl: string | null;
  disclaimer: string;
  fallbackReason?: string;
}

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArchiveRestore,
  Check,
  CheckCircle2,
  Copy,
  Edit3,
  Filter,
  Info,
  Loader2,
  PackageCheck,
  PlusCircle,
  Recycle,
  RefreshCw,
  Repeat,
  Search,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Tag,
  Trash2,
  Wand2,
  Wrench,
  X,
} from 'lucide-react';
import {
  CIRCULAR_LISTING_CONDITIONS,
  GARMENT_CATEGORIES,
  getGarmentStatus,
  isGarmentActive,
  type CircularListing,
  type CircularListingStatus,
  type CircularListingType,
  type CircularTransactionRecord,
  type Garment,
  type GarmentStatus,
  type UserProfile,
  type WaitlistItem,
} from '../../types/domain';
import { loadGarmentImageFromDB, type WorkspaceMode } from '../../db/indexedDb';
import { generateSecondLifeListingWithAI, isAbortError } from '../../services/aiClient';
import {
  DEFAULT_CIRCULAR_FILTERS,
  evaluateCircularListingCompatibility,
  filterCircularListings,
  type CircularCompatibilityAssessment,
  type CircularListingFilters,
  type PublishGarmentInput,
} from '../../services/circularMarketplace';
import { resolveImageAsDataUrl } from '../../utils/image';
import { formatCurrency, formatShortDate } from '../../utils/format';
import { computeForgottenGarments } from '../../utils/stats';
import { GarmentThumbnail } from '../ui/GarmentThumbnail';
import { LoadingBanner } from '../ui/LoadingBanner';
import { ModalShell } from '../ui/ModalShell';
import { CircularListingDetailModal } from './CircularListingDetailModal';

interface SecondLifeViewProps {
  garments: Garment[];
  profile: UserProfile;
  circularListings: CircularListing[];
  circularTransactions: CircularTransactionRecord[];
  workspaceMode?: WorkspaceMode;
  aiAvailable: boolean;
  aiConsented: boolean;
  includeProfileInAI: boolean;
  preselectedGarmentId?: string;
  onRequestConsent: (reason: string, onGranted: () => void) => void;
  onUpdateGarment: (updated: Garment, toastMsg?: string) => void;
  onPublishListing: (input: PublishGarmentInput) => void;
  onUpdateListing: (listing: CircularListing) => void;
  onChangeListingStatus: (listingId: string, status: CircularListingStatus) => void;
  onDeleteListing: (listingId: string) => void;
  onSimulateAcquire: (params: {
    listing: CircularListing;
    addToWardrobe: boolean;
    offeredGarment: Garment | null;
  }) => void;
  onAddToWaitlist: (item: WaitlistItem) => void;
  onGenerateOutfitWithGarment: (garmentId: string) => void;
  onLogWear: (garmentId: string) => void;
  onGoToWardrobe: () => void;
  onGoToProfile: () => void;
  onToast: (msg: string) => void;
}

type MainSectionTab = 'explorar' | 'recomendadas' | 'publicar' | 'mis';
type PublishListFilter = 'pocouso' | 'activas';
type ActionGoal = 'reutilizar' | 'reparar' | 'donar' | 'intercambiar' | 'vender';

const ACTION_OPTIONS: Array<{
  id: ActionGoal;
  label: string;
  desc: string;
  listingType?: CircularListingType;
  targetStatus?: Extract<GarmentStatus, 'donada' | 'intercambiada' | 'vendida'>;
}> = [
  {
    id: 'reutilizar',
    label: 'Volver a usar',
    desc: 'Explora nuevas combinaciones con tu armario actual antes de despedirte de ella.',
  },
  {
    id: 'reparar',
    label: 'Reparar o ajustar',
    desc: 'Anota ajustes pendientes o ideas para rescatar la prenda.',
  },
  {
    id: 'vender',
    label: 'Publicar para venta (MXN)',
    desc: 'Comparte la prenda en el espacio circular con precio en pesos mexicanos y descripción honesta.',
    listingType: 'venta',
    targetStatus: 'vendida',
  },
  {
    id: 'intercambiar',
    label: 'Publicar para intercambio',
    desc: 'Propón un trueque circular indicando qué te interesaría recibir a cambio.',
    listingType: 'intercambio',
    targetStatus: 'intercambiada',
  },
  {
    id: 'donar',
    label: 'Publicar para donación',
    desc: 'Ofrece la prenda sin costo ($0 MXN) para darle un nuevo uso en la comunidad.',
    listingType: 'donacion',
    targetStatus: 'donada',
  },
];

// Corrige el mapeo exacto de ActionGoal a CircularListingType
function actionToListingType(goal: ActionGoal): CircularListingType | null {
  if (goal === 'vender') return 'venta';
  if (goal === 'intercambiar') return 'intercambio';
  if (goal === 'donar') return 'donacion';
  return null;
}

function buildManualTemplate(
  g: Garment,
  goal: ActionGoal,
  userCondition: string,
  userPrice: string,
  swapPrefs: string,
): { title: string; description: string } {
  const goalWord =
    goal === 'donar'
      ? 'Donación'
      : goal === 'intercambiar'
        ? 'Intercambio'
        : goal === 'vender'
          ? 'Segunda mano'
          : 'Prenda disponible';

  const titleParts = [g.tipoPrenda || g.nombre, g.color].filter(Boolean);
  const title = `${titleParts.join(' · ')} (${goalWord})`.slice(0, 75);

  const lines: string[] = [
    `${g.nombre}${g.categoria ? ` · Categoría: ${g.categoria}` : ''}`,
  ];
  if (g.tipoPrenda) lines.push(`Tipo: ${g.tipoPrenda}`);
  if (g.colores.length > 0 || g.color) {
    lines.push(`Color: ${g.colores.length > 0 ? g.colores.join(', ') : g.color}`);
  }
  if (g.estampado) lines.push(`Estampado: ${g.estampado}`);
  if (g.estilo) lines.push(`Estilo: ${g.estilo}`);
  if (g.ajuste) lines.push(`Corte / ajuste: ${g.ajuste}`);
  if (g.talla) lines.push(`Talla registrada: ${g.talla}`);
  if (g.material) lines.push(`Material registrado: ${g.material}`);
  if (g.marca) lines.push(`Marca registrada: ${g.marca}`);
  lines.push(
    `Estado de conservación: ${userCondition.trim() || '[Indica aquí el estado real de la prenda]'}`,
  );
  if (goal === 'vender' && userPrice.trim() && Number.isFinite(Number(userPrice))) {
    lines.push(`Precio sugerido: ${formatCurrency(Number(userPrice))}`);
  }
  if (goal === 'intercambiar' && swapPrefs.trim()) {
    lines.push(`Abierta a intercambiar por: ${swapPrefs.trim()}`);
  }
  if (g.notas.trim()) {
    lines.push(`Notas: ${g.notas.trim()}`);
  }

  return {
    title,
    description: lines.join('\n'),
  };
}

function listingPriceLabel(l: CircularListing): string {
  if (l.tipoPublicacion === 'venta') {
    return l.precioMXN != null ? formatCurrency(l.precioMXN) : 'A convenir';
  }
  if (l.tipoPublicacion === 'intercambio') return 'Intercambio';
  return 'Donación · $0 MXN';
}

function txActionLabel(accion: CircularTransactionRecord['accion']): string {
  switch (accion) {
    case 'compra_simulada':
      return 'Adquisición por compra';
    case 'intercambio_simulado':
      return 'Intercambio circular';
    case 'donacion_recibida_simulada':
      return 'Donación recibida';
    case 'reserva_simulada':
      return 'Reserva';
    case 'venta_confirmada':
      return 'Venta confirmada';
    case 'intercambio_confirmado':
      return 'Intercambio confirmado';
    case 'donacion_confirmada':
      return 'Donación confirmada';
  }
}

export function SecondLifeView({
  garments,
  profile,
  circularListings,
  circularTransactions,
  workspaceMode = 'real',
  aiAvailable,
  aiConsented,
  includeProfileInAI,
  preselectedGarmentId = '',
  onRequestConsent,
  onUpdateGarment,
  onPublishListing,
  onUpdateListing,
  onChangeListingStatus,
  onDeleteListing,
  onSimulateAcquire,
  onAddToWaitlist,
  onGenerateOutfitWithGarment,
  onLogWear,
  onGoToWardrobe,
  onGoToProfile,
  onToast,
}: SecondLifeViewProps) {
  const forgotten = useMemo(() => computeForgottenGarments(garments, 30), [garments]);

  const lowUseGarments = useMemo(
    () => [
      ...forgotten.neverUsed,
      ...forgotten.longAgoUsed.map((entry) => entry.garment),
    ],
    [forgotten],
  );

  const activeGarments = useMemo(
    () => garments.filter((g) => isGarmentActive(g)),
    [garments],
  );

  const closedSecondLifeGarments = useMemo(
    () =>
      garments.filter((g) => {
        const st = getGarmentStatus(g);
        return st === 'vendida' || st === 'donada' || st === 'intercambiada';
      }),
    [garments],
  );

  const [mainTab, setMainTab] = useState<MainSectionTab>(() =>
    preselectedGarmentId ? 'publicar' : 'explorar',
  );

  // Estado para Explorar marketplace
  const [filters, setFilters] = useState<CircularListingFilters>(DEFAULT_CIRCULAR_FILTERS);
  const [showFiltersPanel, setShowFiltersPanel] = useState(false);
  const [sortByCompatibility, setSortByCompatibility] = useState(true);
  const [detailListingId, setDetailListingId] = useState<string | null>(null);

  // Estado para Publicar desde armario
  const [publishFilterTab, setPublishFilterTab] = useState<PublishListFilter>(() =>
    lowUseGarments.length > 0 ? 'pocouso' : 'activas',
  );
  const [selectedGarmentId, setSelectedGarmentId] = useState<string>(
    () => preselectedGarmentId || lowUseGarments[0]?.id || activeGarments[0]?.id || '',
  );

  useEffect(() => {
    if (!preselectedGarmentId) return;
    setMainTab('publicar');
    setSelectedGarmentId(preselectedGarmentId);
    if (lowUseGarments.some((x) => x.id === preselectedGarmentId)) {
      setPublishFilterTab('pocouso');
    } else {
      setPublishFilterTab('activas');
    }
  }, [preselectedGarmentId, lowUseGarments]);

  const listForPublish =
    publishFilterTab === 'pocouso' ? lowUseGarments : activeGarments;

  const selectedGarment =
    activeGarments.find((g) => g.id === selectedGarmentId) || listForPublish[0] || null;

  const [actionGoal, setActionGoal] = useState<ActionGoal>(() =>
    preselectedGarmentId ? 'vender' : 'vender',
  );
  const [userCondition, setUserCondition] = useState<string>('Muy buen estado');
  const [userPrice, setUserPrice] = useState('');
  const [swapBusca, setSwapBusca] = useState('');
  const [repairNotes, setRepairNotes] = useState('');
  const [listingTitle, setListingTitle] = useState('');
  const [listingDescription, setListingDescription] = useState('');
  const [reuseTips, setReuseTips] = useState<string[]>([]);
  const [generatingAI, setGeneratingAI] = useState(false);
  const [aiError, setAiError] = useState('');
  const [confirmExitStatus, setConfirmExitStatus] = useState<
    Extract<GarmentStatus, 'vendida' | 'donada' | 'intercambiada'> | null
  >(null);

  // Estado para editar publicación propia o confirmar cierre de publicación
  const [editingListing, setEditingListing] = useState<CircularListing | null>(null);
  const [pendingStatusChange, setPendingStatusChange] = useState<{
    listing: CircularListing;
    newStatus: CircularListingStatus;
  } | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      abortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    if (!selectedGarment) return;
    const sl = selectedGarment.segundaVida;
    setActionGoal(sl?.accionObjetivo || 'vender');
    setUserCondition(sl?.estadoConservacion || 'Muy buen estado');
    setUserPrice(sl?.precioSugeridoUsuario != null ? String(sl.precioSugeridoUsuario) : '');
    setSwapBusca('');
    setRepairNotes(sl?.notasReparacion || '');
    setListingDescription(sl?.descripcionPublicacion || '');
    setListingTitle(selectedGarment.nombre);
    setReuseTips([]);
    setAiError('');
  }, [selectedGarment?.id]);

  // Evaluación de compatibilidad precomputada por cada publicación
  const assessmentsByListingId = useMemo(() => {
    const map = new Map<string, CircularCompatibilityAssessment>();
    for (const listing of circularListings) {
      map.set(
        listing.id,
        evaluateCircularListingCompatibility(listing, profile, garments),
      );
    }
    return map;
  }, [circularListings, profile, garments]);

  // Opciones dinámicas reales presentes en las publicaciones del marketplace
  const dynamicFilterOptions = useMemo(() => {
    const styles = new Set<string>();
    const colors = new Set<string>();
    const sizes = new Set<string>();
    const conditions = new Set<string>(CIRCULAR_LISTING_CONDITIONS);
    for (const item of circularListings) {
      if (item.estilo) styles.add(item.estilo);
      if (item.color) colors.add(item.color);
      for (const c of item.colores) {
        if (c) colors.add(c);
      }
      if (item.talla) sizes.add(item.talla);
      if (item.estadoConservacion) conditions.add(item.estadoConservacion);
    }
    return {
      styles: Array.from(styles).sort(),
      colors: Array.from(colors).sort(),
      sizes: Array.from(sizes).sort(),
      conditions: Array.from(conditions),
    };
  }, [circularListings]);

  const filteredMarketListings = useMemo(() => {
    const base = filterCircularListings(circularListings, filters);
    if (!sortByCompatibility) {
      return [...base].sort((a, b) => b.creadoEn - a.creadoEn);
    }
    return [...base].sort((a, b) => {
      if (a.isOwnListing !== b.isOwnListing) return a.isOwnListing ? 1 : -1;
      const sa = assessmentsByListingId.get(a.id)?.score ?? 0;
      const sb = assessmentsByListingId.get(b.id)?.score ?? 0;
      return sb - sa || b.creadoEn - a.creadoEn;
    });
  }, [circularListings, filters, sortByCompatibility, assessmentsByListingId]);

  const recommendedEntries = useMemo(() => {
    const communityAvailable = circularListings.filter(
      (l) => !l.isOwnListing && l.estadoPublicacion === 'disponible',
    );
    const assessed = communityAvailable
      .map((listing) => ({
        listing,
        assessment: assessmentsByListingId.get(listing.id)!,
      }))
      .sort((a, b) => b.assessment.score - a.assessment.score);

    return {
      aligned: assessed.filter((x) => x.assessment.recomendableExplorar),
      cautionOrRedundant: assessed.filter((x) => !x.assessment.recomendableExplorar),
    };
  }, [circularListings, assessmentsByListingId]);

  const ownListings = useMemo(
    () =>
      circularListings
        .filter((l) => l.isOwnListing)
        .sort((a, b) => b.actualizadoEn - a.actualizadoEn),
    [circularListings],
  );

  const detailListing = useMemo(
    () => circularListings.find((l) => l.id === detailListingId) || null,
    [circularListings, detailListingId],
  );

  async function runListingAI(consentedOverride?: boolean) {
    if (!selectedGarment) return;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setAiError('');
    setGeneratingAI(true);
    try {
      const rawImg =
        selectedGarment.img ||
        (await loadGarmentImageFromDB(selectedGarment.id, workspaceMode)) ||
        selectedGarment.thumb ||
        null;
      const fullImg = await resolveImageAsDataUrl(rawImg);

      if (!mountedRef.current || controller.signal.aborted) return;

      const res = await generateSecondLifeListingWithAI({
        garment: selectedGarment,
        actionGoal,
        userCondition: userCondition.trim(),
        imageDataUrl: fullImg,
        consented: consentedOverride ?? true,
        signal: controller.signal,
      });

      if (!mountedRef.current || controller.signal.aborted) return;

      setListingTitle(res.tituloPublicacion);
      setListingDescription(res.descripcionPublicacion);
      setReuseTips(res.consejosReutilizacion);
      onToast('Descripción honesta generada con atributos confirmados.');
    } catch (err) {
      if (!mountedRef.current) return;
      if (isAbortError(err)) {
        setAiError('Redacción cancelada.');
        return;
      }
      setAiError(
        err instanceof Error ? err.message : 'No se pudo generar la descripción con Gemini.',
      );
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
      if (mountedRef.current) setGeneratingAI(false);
    }
  }

  function handleGenerateDraftClick() {
    if (!selectedGarment) return;
    setAiError('');
    if (!aiAvailable) {
      const tpl = buildManualTemplate(
        selectedGarment,
        actionGoal,
        userCondition,
        userPrice,
        swapBusca,
      );
      setListingTitle(tpl.title);
      setListingDescription(tpl.description);
      onToast('Plantilla manual creada (Gemini no disponible en este entorno).');
      return;
    }
    if (!aiConsented) {
      onRequestConsent('la redacción de descripción honesta en Segunda vida', () => {
        void runListingAI(true);
      });
      return;
    }
    void runListingAI();
  }

  function handleBuildManualDraft() {
    if (!selectedGarment) return;
    const tpl = buildManualTemplate(
      selectedGarment,
      actionGoal,
      userCondition,
      userPrice,
      swapBusca,
    );
    setListingTitle(tpl.title);
    setListingDescription(tpl.description);
    onToast('Plantilla manual creada con atributos confirmados.');
  }

  async function handleCopyListing() {
    const fullText = [listingTitle.trim(), listingDescription.trim()].filter(Boolean).join('\n\n');
    if (!fullText) return;
    try {
      await navigator.clipboard.writeText(fullText);
      onToast('Descripción copiada al portapapeles.');
    } catch {
      onToast('No se pudo copiar automáticamente; selecciona el texto manualmente.');
    }
  }

  function handleSaveSecondLifeDraft() {
    if (!selectedGarment) return;
    const priceNum =
      userPrice.trim() !== '' && Number.isFinite(Number(userPrice)) && Number(userPrice) >= 0
        ? Number(userPrice)
        : null;
    onUpdateGarment(
      {
        ...selectedGarment,
        segundaVida: {
          ...selectedGarment.segundaVida,
          accionObjetivo: actionGoal,
          estadoConservacion: userCondition.trim(),
          precioSugeridoUsuario: priceNum,
          descripcionPublicacion: listingDescription.trim(),
          notasReparacion: repairNotes.trim(),
        },
      },
      'Borrador guardado en la ficha de la prenda.',
    );
  }

  function handlePublishGarmentToMarketplace() {
    if (!selectedGarment) return;
    const listingType = actionToListingType(actionGoal);
    if (!listingType) return;

    const alreadyActiveListing = circularListings.find(
      (l) =>
        l.isOwnListing &&
        l.sourceGarmentId === selectedGarment.id &&
        (l.estadoPublicacion === 'disponible' || l.estadoPublicacion === 'reservada'),
    );
    if (alreadyActiveListing) {
      onToast('Esta prenda ya tiene una publicación activa en «Mis publicaciones».');
      setMainTab('mis');
      return;
    }

    const priceNum =
      listingType === 'venta' && userPrice.trim() !== '' && Number.isFinite(Number(userPrice))
        ? Math.max(0, Math.round(Number(userPrice)))
        : null;

    const fallbackDesc = buildManualTemplate(
      selectedGarment,
      actionGoal,
      userCondition,
      userPrice,
      swapBusca,
    ).description;

    onPublishListing({
      garment: selectedGarment,
      publisherName: profile.nombre.trim() ? `${profile.nombre.trim()} (Tú)` : 'Tú',
      tipoPublicacion: listingType,
      titulo: listingTitle.trim() || selectedGarment.nombre,
      descripcion: listingDescription.trim() || fallbackDesc,
      estadoConservacion: userCondition.trim() || 'Buen estado',
      precioMXN: priceNum,
      intercambioBusca: swapBusca.trim(),
      ubicacionReferencia:
        workspaceMode === 'demo'
          ? 'Publicación local en modo demo (Simulado)'
          : 'Publicación local en tu dispositivo',
      isSimulated: workspaceMode === 'demo',
    });
    setMainTab('mis');
  }

  function handleConfirmDirectGarmentExit(
    newStatus: Extract<GarmentStatus, 'vendida' | 'donada' | 'intercambiada'>,
  ) {
    if (!selectedGarment) return;
    const priceNum =
      userPrice.trim() !== '' && Number.isFinite(Number(userPrice)) && Number(userPrice) >= 0
        ? Number(userPrice)
        : null;
    onUpdateGarment(
      {
        ...selectedGarment,
        archivada: true,
        estado: newStatus,
        segundaVida: {
          ...selectedGarment.segundaVida,
          accionObjetivo: actionGoal,
          estadoConservacion: userCondition.trim(),
          precioSugeridoUsuario: priceNum,
          descripcionPublicacion: listingDescription.trim(),
          notasReparacion: repairNotes.trim(),
          fechaEstado: Date.now(),
        },
      },
      `Prenda marcada como ${newStatus}. Su historial de uso permanece intacto.`,
    );
    setConfirmExitStatus(null);
  }

  function handleRestoreActive(g: Garment) {
    onUpdateGarment(
      {
        ...g,
        archivada: false,
        estado: 'activa',
      },
      'Prenda restaurada al armario activo.',
    );
  }

  const currentGoalOption = ACTION_OPTIONS.find((a) => a.id === actionGoal);
  const currentListingType = actionToListingType(actionGoal);

  const activeFiltersCount = [
    filters.search.trim() !== '',
    filters.tipo !== 'all',
    filters.categoria !== 'all',
    filters.estilo !== 'all',
    filters.color !== 'all',
    filters.talla !== 'all',
    filters.estadoConservacion !== 'all',
    filters.maxPrecioMXN != null,
    !filters.onlyAvailable,
  ].filter(Boolean).length;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-[24px] font-extrabold tracking-tight text-[var(--cl-ink)]">
            Segunda vida · Espacio circular
          </h1>
          <p className="text-[13px] text-[var(--cl-mute)]">
            Publica prendas de tu armario para venta, intercambio o donación, explora opciones de
            segunda mano y evalúa cada pieza frente a lo que ya tienes antes de decidir.
          </p>
        </div>
      </div>

      {/* Aviso transparente de alcance local/simulado y ética no consumista */}
      <div className="flex items-start gap-2.5 rounded-[16px] bg-[var(--cl-soft)] p-3.5 text-[12.5px] text-[var(--cl-ink)]">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-[var(--cl-pur-ink)]" />
        <p>
          {workspaceMode === 'demo' ? (
            <>
              Estás viendo publicaciones comunitarias ficticias en <strong>modo demostración (Simulado)</strong>{' '}
              junto con tus propias publicaciones locales. No se procesan pagos reales ni hay anuncios,
              descuentos artificiales ni presión de compra.
            </>
          ) : (
            <>
              Tu espacio actual funciona en <strong>modo local</strong>: tus publicaciones y reservas
              se guardan en este dispositivo sin procesar pagos ni solicitar datos bancarios. La
              sincronización entre múltiples personas requerirá un servidor compartido en futuras
              versiones.
            </>
          )}
        </p>
      </div>

      {/* Pestañas principales del módulo circular */}
      <div className="flex flex-wrap gap-2">
        {(
          [
            {
              id: 'explorar',
              label: `Explorar (${circularListings.filter((l) => l.estadoPublicacion === 'disponible' || l.estadoPublicacion === 'reservada').length})`,
              icon: ShoppingBag,
            },
            {
              id: 'recomendadas',
              label: `Para ti (${recommendedEntries.aligned.length})`,
              icon: Sparkles,
            },
            {
              id: 'publicar',
              label: 'Publicar prenda',
              icon: PlusCircle,
            },
            {
              id: 'mis',
              label: `Mis publicaciones (${ownListings.length})`,
              icon: PackageCheck,
            },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = mainTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              aria-pressed={active}
              onClick={() => setMainTab(tab.id)}
              className={`flex min-h-[40px] items-center gap-1.5 rounded-full border px-4 py-1.5 text-[12.5px] font-bold transition-colors ${
                active
                  ? 'border-transparent cl-grad text-white'
                  : 'border-[var(--cl-line)] bg-[var(--cl-card)] text-[var(--cl-ink)] hover:border-[var(--cl-blue)]'
              }`}
            >
              <Icon className="h-4 w-4 shrink-0" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* 1. EXPLORAR MARKETPLACE DE SEGUNDA MANO */}
      {mainTab === 'explorar' && (
        <div className="space-y-4">
          <div className="cl-card space-y-3 p-4">
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative min-w-[210px] flex-1">
                <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[var(--cl-mute)]" />
                <input
                  type="search"
                  value={filters.search}
                  onChange={(e) => setFilters((f) => ({ ...f, search: e.target.value }))}
                  placeholder="Buscar por prenda, estilo, material, color o usuaria…"
                  className="w-full rounded-[12px] border border-[var(--cl-line)] bg-[var(--cl-bg)] py-2 pr-3 pl-9 text-[13px]"
                />
              </div>

              <button
                type="button"
                aria-expanded={showFiltersPanel}
                onClick={() => setShowFiltersPanel((v) => !v)}
                className="cl-btn-sec flex min-h-[40px] items-center gap-1.5 rounded-[12px] px-3.5 py-2 text-[12.5px] font-bold"
              >
                <Filter className="h-4 w-4" />
                <span>Filtros{activeFiltersCount > 0 ? ` (${activeFiltersCount})` : ''}</span>
              </button>

              <button
                type="button"
                aria-pressed={sortByCompatibility}
                onClick={() => setSortByCompatibility((v) => !v)}
                className={`min-h-[40px] rounded-[12px] border px-3.5 py-2 text-[12.5px] font-bold ${
                  sortByCompatibility
                    ? 'border-[var(--cl-pur)] bg-[var(--cl-soft)] text-[var(--cl-pur-ink)]'
                    : 'cl-btn-outline'
                }`}
              >
                {sortByCompatibility ? 'Orden: Compatibles con tu perfil' : 'Orden: Más recientes'}
              </button>
            </div>

            {/* Filtros rápidos de modalidad */}
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: 'all', label: 'Todo' },
                  { id: 'venta', label: 'Venta (MXN)' },
                  { id: 'intercambio', label: 'Intercambio' },
                  { id: 'donacion', label: 'Donación' },
                ] as const
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  aria-pressed={filters.tipo === m.id}
                  onClick={() => setFilters((f) => ({ ...f, tipo: m.id }))}
                  className={`min-h-[32px] rounded-full border px-3 py-1 text-[12px] font-semibold ${
                    filters.tipo === m.id
                      ? 'border-[var(--cl-blue)] bg-[var(--cl-blue)] text-white'
                      : 'cl-btn-outline'
                  }`}
                >
                  {m.label}
                </button>
              ))}

              {activeFiltersCount > 0 && (
                <button
                  type="button"
                  onClick={() => setFilters(DEFAULT_CIRCULAR_FILTERS)}
                  className="ml-auto text-[12px] font-bold text-[var(--cl-pur-ink)] hover:underline"
                >
                  Limpiar filtros
                </button>
              )}
            </div>

            {/* Panel expandible de filtros detallados */}
            {showFiltersPanel && (
              <div className="grid grid-cols-1 gap-2.5 border-t border-[var(--cl-line)] pt-3 sm:grid-cols-2 lg:grid-cols-3">
                <div>
                  <label className="mb-1 block text-[11.5px] font-semibold text-[var(--cl-mute)]">
                    Categoría
                  </label>
                  <select
                    value={filters.categoria}
                    onChange={(e) =>
                      setFilters((f) => ({
                        ...f,
                        categoria: e.target.value as CircularListingFilters['categoria'],
                      }))
                    }
                    className="w-full rounded-[10px] border border-[var(--cl-line)] bg-[var(--cl-bg)] px-2.5 py-2 text-[12.5px]"
                  >
                    <option value="all">Todas las categorías</option>
                    {GARMENT_CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="mb-1 block text-[11.5px] font-semibold text-[var(--cl-mute)]">
                    Estilo
                  </label>
                  <select
                    value={filters.estilo}
                    onChange={(e) => setFilters((f) => ({ ...f, estilo: e.target.value }))}
                    className="w-full rounded-[10px] border border-[var(--cl-line)] bg-[var(--cl-bg)] px-2.5 py-2 text-[12.5px]"
                  >
                    <option value="all">Todos los estilos</option>
                    {dynamicFilterOptions.styles.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="mb-1 block text-[11.5px] font-semibold text-[var(--cl-mute)]">
                    Color
                  </label>
                  <select
                    value={filters.color}
                    onChange={(e) => setFilters((f) => ({ ...f, color: e.target.value }))}
                    className="w-full rounded-[10px] border border-[var(--cl-line)] bg-[var(--cl-bg)] px-2.5 py-2 text-[12.5px]"
                  >
                    <option value="all">Todos los colores</option>
                    {dynamicFilterOptions.colors.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="mb-1 block text-[11.5px] font-semibold text-[var(--cl-mute)]">
                    Talla
                  </label>
                  <select
                    value={filters.talla}
                    onChange={(e) => setFilters((f) => ({ ...f, talla: e.target.value }))}
                    className="w-full rounded-[10px] border border-[var(--cl-line)] bg-[var(--cl-bg)] px-2.5 py-2 text-[12.5px]"
                  >
                    <option value="all">Todas las tallas</option>
                    {dynamicFilterOptions.sizes.map((sz) => (
                      <option key={sz} value={sz}>
                        {sz}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="mb-1 block text-[11.5px] font-semibold text-[var(--cl-mute)]">
                    Estado de conservación
                  </label>
                  <select
                    value={filters.estadoConservacion}
                    onChange={(e) =>
                      setFilters((f) => ({ ...f, estadoConservacion: e.target.value }))
                    }
                    className="w-full rounded-[10px] border border-[var(--cl-line)] bg-[var(--cl-bg)] px-2.5 py-2 text-[12.5px]"
                  >
                    <option value="all">Cualquier estado</option>
                    {dynamicFilterOptions.conditions.map((cond) => (
                      <option key={cond} value={cond}>
                        {cond}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="mb-1 block text-[11.5px] font-semibold text-[var(--cl-mute)]">
                    Precio máximo (MXN)
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={filters.maxPrecioMXN ?? ''}
                    onChange={(e) => {
                      const val = e.target.value.trim();
                      setFilters((f) => ({
                        ...f,
                        maxPrecioMXN:
                          val !== '' && Number.isFinite(Number(val)) && Number(val) >= 0
                            ? Number(val)
                            : null,
                      }));
                    }}
                    placeholder="Ej. 600"
                    className="w-full rounded-[10px] border border-[var(--cl-line)] bg-[var(--cl-bg)] px-2.5 py-2 text-[12.5px]"
                  />
                </div>

                <label className="flex cursor-pointer items-center gap-2 pt-1 text-[12px] font-semibold text-[var(--cl-ink)] sm:col-span-2">
                  <input
                    type="checkbox"
                    checked={filters.onlyAvailable}
                    onChange={(e) =>
                      setFilters((f) => ({ ...f, onlyAvailable: e.target.checked }))
                    }
                    className="h-4 w-4 accent-[var(--cl-pur)]"
                  />
                  <span>Mostrar solo prendas disponibles o reservadas</span>
                </label>
              </div>
            )}
          </div>

          {filteredMarketListings.length === 0 ? (
            <div className="cl-card flex flex-col items-center gap-3 p-8 text-center">
              <Recycle className="h-8 w-8 text-[var(--cl-pur-ink)]" />
              <p className="text-[15px] font-bold text-[var(--cl-ink)]">
                {circularListings.length === 0
                  ? 'Aún no hay prendas publicadas en este espacio'
                  : 'Ninguna publicación coincide con tus filtros'}
              </p>
              <p className="max-w-md text-[13px] text-[var(--cl-mute)]">
                {circularListings.length === 0
                  ? 'Puedes publicar alguna prenda de poco uso directamente desde tu armario digital en la pestaña «Publicar prenda».'
                  : 'Prueba ajustando el rango de precio, talla o limpiando los filtros activos.'}
              </p>
              <div className="flex flex-wrap gap-2">
                {circularListings.length === 0 ? (
                  <button
                    type="button"
                    onClick={() => setMainTab('publicar')}
                    className="cl-grad min-h-[42px] rounded-[12px] px-4 py-2 text-[13px] font-bold text-white"
                  >
                    Publicar desde mi armario
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setFilters(DEFAULT_CIRCULAR_FILTERS)}
                    className="cl-btn-sec min-h-[42px] rounded-[12px] px-4 py-2 text-[13px] font-bold"
                  >
                    Restablecer filtros
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {filteredMarketListings.map((item) => {
                const assessment = assessmentsByListingId.get(item.id)!;
                const isClosed =
                  item.estadoPublicacion === 'vendida' ||
                  item.estadoPublicacion === 'intercambiada' ||
                  item.estadoPublicacion === 'donada' ||
                  item.estadoPublicacion === 'retirada';

                return (
                  <article
                    key={item.id}
                    className="cl-card flex flex-col overflow-hidden transition-colors hover:border-[var(--cl-blue)]"
                  >
                    <div className="relative bg-[var(--cl-bg)] p-3">
                      <GarmentThumbnail
                        nombre={item.titulo}
                        categoria={item.categoria}
                        color={item.color}
                        thumb={item.thumb}
                        img={item.img}
                        fit="contain"
                        className="aspect-[4/3] w-full rounded-[12px]"
                      />
                      {item.isSimulated && (
                        <span className="absolute top-5 left-5 rounded-full bg-[var(--cl-navy)]/85 px-2.5 py-0.5 text-[10.5px] font-bold text-white">
                          Simulado
                        </span>
                      )}
                      {item.estadoPublicacion !== 'disponible' && (
                        <span className="absolute top-5 right-5 rounded-full bg-[var(--cl-pur)] px-2.5 py-0.5 text-[10.5px] font-bold uppercase text-white">
                          {item.estadoPublicacion}
                        </span>
                      )}
                    </div>

                    <div className="flex flex-1 flex-col justify-between gap-3 p-4">
                      <div className="space-y-1.5">
                        <div className="flex items-start justify-between gap-2">
                          <h2 className="line-clamp-2 text-[14.5px] font-extrabold text-[var(--cl-ink)]">
                            {item.titulo}
                          </h2>
                          <span className="shrink-0 text-[13.5px] font-extrabold text-[var(--cl-blue-ink)] tabular-nums">
                            {listingPriceLabel(item)}
                          </span>
                        </div>

                        <p className="text-[12px] text-[var(--cl-mute)]">
                          {[
                            item.estadoConservacion,
                            item.talla ? `Talla ${item.talla}` : '',
                            item.estilo,
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </p>

                        <p className="text-[11.5px] text-[var(--cl-mute)]">
                          Por <strong className="text-[var(--cl-ink)]">{item.publicadoPor}</strong>
                        </p>

                        {/* Nota serena de compatibilidad o redundancia */}
                        {!item.isOwnListing && (
                          <p
                            className={`rounded-[10px] px-2.5 py-1.5 text-[11.5px] font-semibold ${
                              assessment.redundancia === 'alta'
                                ? 'bg-[var(--cl-bad)]/10 text-[var(--cl-bad)]'
                                : assessment.coincidenciasPerfil.length > 0
                                  ? 'bg-[var(--cl-soft)] text-[var(--cl-pur-ink)]'
                                  : 'bg-[var(--cl-bg)] text-[var(--cl-mute)]'
                            }`}
                          >
                            {assessment.redundancia === 'alta'
                              ? assessment.alertasPerfil[0] ||
                                'Ya tienes una prenda muy similar en tu armario'
                              : assessment.coincidenciasPerfil[0] ||
                                `Compatibilidad ${assessment.score}% con tu perfil`}
                          </p>
                        )}
                      </div>

                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => setDetailListingId(item.id)}
                          className={`min-h-[40px] flex-1 rounded-[12px] px-3 py-2 text-[12.5px] font-bold ${
                            isClosed ? 'cl-btn-outline' : 'cl-btn-sec'
                          }`}
                        >
                          {item.isOwnListing
                            ? 'Ver publicación'
                            : 'Evaluar y ver detalle'}
                        </button>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* 2. RECOMENDADAS PARA TI (PERFIL + ANTI-REDUNDANCIA) */}
      {mainTab === 'recomendadas' && (
        <div className="space-y-4">
          <div className="cl-card flex flex-wrap items-center justify-between gap-3 p-4">
            <div className="space-y-0.5">
              <h2 className="text-[15.5px] font-extrabold text-[var(--cl-ink)]">
                Selección alineada a tu perfil sin duplicar tu armario
              </h2>
              <p className="text-[12.5px] text-[var(--cl-mute)]">
                Priorizamos prendas compatibles con tus estilos, colores, materiales y cortes
                favoritos que <strong>no repitan</strong> prendas equivalentes que ya posees.
              </p>
            </div>
            <button
              type="button"
              onClick={onGoToProfile}
              className="cl-btn-sec min-h-[38px] rounded-[12px] px-3.5 py-1.5 text-[12px] font-bold"
            >
              Ajustar preferencias
            </button>
          </div>

          {recommendedEntries.aligned.length === 0 ? (
            <div className="cl-card p-6 text-center text-[13px] text-[var(--cl-mute)]">
              No encontramos publicaciones disponibles que aporten variedad real sin repetir tu
              armario actual. Puedes revisar «Explorar» para ver todo el catálogo o completar más
              preferencias en tu perfil.
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {recommendedEntries.aligned.map(({ listing, assessment }) => (
                <article
                  key={listing.id}
                  className="cl-card flex flex-col gap-3 p-4 sm:flex-row"
                >
                  <GarmentThumbnail
                    nombre={listing.titulo}
                    categoria={listing.categoria}
                    color={listing.color}
                    thumb={listing.thumb}
                    img={listing.img}
                    fit="contain"
                    className="h-32 w-full shrink-0 rounded-[12px] bg-[var(--cl-bg)] p-1.5 sm:w-32"
                  />
                  <div className="flex min-w-0 flex-1 flex-col justify-between gap-2">
                    <div className="space-y-1">
                      <div className="flex items-start justify-between gap-2">
                        <h3 className="text-[14.5px] font-extrabold text-[var(--cl-ink)]">
                          {listing.titulo}
                        </h3>
                        <span className="shrink-0 text-[13px] font-extrabold text-[var(--cl-blue-ink)] tabular-nums">
                          {listingPriceLabel(listing)}
                        </span>
                      </div>
                      <p className="text-[12px] text-[var(--cl-mute)]">
                        {listing.estadoConservacion} · {listing.publicadoPor}
                        {listing.isSimulated ? ' (Simulado)' : ''}
                      </p>
                      <div className="space-y-1 pt-1">
                        {assessment.coincidenciasPerfil.slice(0, 2).map((c, idx) => (
                          <p
                            key={idx}
                            className="flex items-start gap-1.5 text-[12px] text-[var(--cl-ink)]"
                          >
                            <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--cl-ok)]" />
                            <span>{c}</span>
                          </p>
                        ))}
                        {assessment.alertasPerfil.length > 0 && (
                          <p className="text-[11.5px] font-semibold text-[var(--cl-blue-ink)]">
                            Nota: {assessment.alertasPerfil[0]}
                          </p>
                        )}
                      </div>
                    </div>
                    <div className="flex justify-end">
                      <button
                        type="button"
                        onClick={() => setDetailListingId(listing.id)}
                        className="cl-btn-sec min-h-[38px] rounded-[12px] px-3.5 py-1.5 text-[12.5px] font-bold"
                      >
                        Evaluar antes de decidir
                      </button>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          )}

          {recommendedEntries.cautionOrRedundant.length > 0 && (
            <div className="space-y-2.5 pt-2">
              <h3 className="text-[13.5px] font-extrabold text-[var(--cl-mute)]">
                Publicaciones con alta similitud a tu armario o fuera de tus preferencias (
                {recommendedEntries.cautionOrRedundant.length})
              </h3>
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                {recommendedEntries.cautionOrRedundant.map(({ listing, assessment }) => (
                  <div
                    key={listing.id}
                    className="cl-card flex items-center gap-3 p-3 opacity-90"
                  >
                    <GarmentThumbnail
                      nombre={listing.titulo}
                      categoria={listing.categoria}
                      color={listing.color}
                      thumb={listing.thumb}
                      img={listing.img}
                      fit="contain"
                      className="h-16 w-16 shrink-0 rounded-[10px] bg-[var(--cl-bg)] p-1"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[13px] font-bold text-[var(--cl-ink)]">
                        {listing.titulo} · {listingPriceLabel(listing)}
                      </p>
                      <p className="text-[11.5px] text-[var(--cl-bad)]">
                        {assessment.alertasPerfil[0] ||
                          `Compatibilidad baja (${assessment.score}%) con tus gustos actuales`}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setDetailListingId(listing.id)}
                      className="cl-btn-outline shrink-0 rounded-[10px] px-3 py-1.5 text-[11.5px] font-bold"
                    >
                      Revisar
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* 3. PUBLICAR PRENDA DESDE EL ARMARIO (+ REUTILIZAR / REPARAR) */}
      {mainTab === 'publicar' && (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-2">
            {(
              [
                { id: 'pocouso', label: `Con poco uso (${lowUseGarments.length})` },
                { id: 'activas', label: `Todas las activas (${activeGarments.length})` },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                aria-pressed={publishFilterTab === t.id}
                onClick={() => setPublishFilterTab(t.id)}
                className={`min-h-[36px] rounded-full border px-3.5 py-1 text-[12px] font-bold ${
                  publishFilterTab === t.id
                    ? 'border-[var(--cl-blue)] bg-[var(--cl-blue)] text-white'
                    : 'border-[var(--cl-line)] bg-[var(--cl-card)] text-[var(--cl-ink)]'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          {activeGarments.length === 0 ? (
            <div className="cl-card flex flex-col items-center gap-3 p-8 text-center">
              <Recycle className="h-8 w-8 text-[var(--cl-pur-ink)]" />
              <p className="text-[15px] font-bold text-[var(--cl-ink)]">
                Tu armario activo está vacío
              </p>
              <p className="max-w-md text-[13px] text-[var(--cl-mute)]">
                Registra prendas en tu armario para volver a combinarlas o publicarlas en Segunda vida.
              </p>
              <button
                type="button"
                onClick={onGoToWardrobe}
                className="cl-grad min-h-[42px] rounded-[12px] px-4 py-2 text-[13px] font-bold text-white"
              >
                Ir al armario
              </button>
            </div>
          ) : listForPublish.length === 0 ? (
            <div className="cl-card p-6 text-center text-[13px] text-[var(--cl-mute)]">
              No tienes prendas sin uso reciente (todas se usaron en los últimos 30 días). Cambia a
              «Todas las activas» para seleccionar cualquier otra prenda.
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
              <div className="space-y-2.5 lg:col-span-5">
                {listForPublish.map((g) => {
                  const selected = selectedGarment?.id === g.id;
                  const lastWear = g.log.length > 0 ? Math.max(...g.log) : null;
                  const hasActiveListing = circularListings.some(
                    (l) =>
                      l.isOwnListing &&
                      l.sourceGarmentId === g.id &&
                      (l.estadoPublicacion === 'disponible' ||
                        l.estadoPublicacion === 'reservada'),
                  );

                  return (
                    <button
                      key={g.id}
                      type="button"
                      onClick={() => setSelectedGarmentId(g.id)}
                      className={`cl-card flex w-full items-center gap-3 p-3 text-left transition-colors ${
                        selected
                          ? 'border-[var(--cl-pur)] ring-2 ring-[var(--cl-pur)]/25'
                          : 'hover:border-[var(--cl-blue)]'
                      }`}
                    >
                      <GarmentThumbnail
                        nombre={g.nombre}
                        categoria={g.categoria}
                        color={g.color}
                        thumb={g.thumb}
                        img={g.img}
                        className="h-16 w-16 shrink-0 rounded-[12px]"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-1.5">
                          <p className="truncate text-[13.5px] font-bold text-[var(--cl-ink)]">
                            {g.nombre}
                          </p>
                          {hasActiveListing && (
                            <span className="shrink-0 rounded-full bg-[var(--cl-soft)] px-2 py-0.5 text-[10px] font-bold text-[var(--cl-pur-ink)]">
                              Publicada
                            </span>
                          )}
                        </div>
                        <p className="truncate text-[12px] text-[var(--cl-mute)]">
                          {[g.categoria || 'Sin categoría', g.color, g.estilo]
                            .filter(Boolean)
                            .join(' · ')}
                        </p>
                        <p className="mt-0.5 text-[11.5px] font-semibold text-[var(--cl-blue-ink)] tabular-nums">
                          {g.log.length === 0
                            ? '0 usos registrados'
                            : `${g.log.length} ${g.log.length === 1 ? 'uso' : 'usos'} · último ${formatShortDate(lastWear!)}`}
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>

              {selectedGarment && (
                <div className="cl-card space-y-4 p-4 lg:col-span-7">
                  <div className="flex flex-wrap items-start gap-3.5 border-b border-[var(--cl-line)] pb-3.5">
                    <GarmentThumbnail
                      nombre={selectedGarment.nombre}
                      categoria={selectedGarment.categoria}
                      color={selectedGarment.color}
                      thumb={selectedGarment.thumb}
                      img={selectedGarment.img}
                      fit="contain"
                      className="h-24 w-24 shrink-0 rounded-[14px] bg-[var(--cl-bg)] p-1"
                    />
                    <div className="min-w-0 flex-1 space-y-1">
                      <h2 className="text-[17px] font-extrabold text-[var(--cl-ink)]">
                        {selectedGarment.nombre}
                      </h2>
                      <p className="text-[12.5px] text-[var(--cl-mute)]">
                        {[
                          selectedGarment.categoria,
                          selectedGarment.tipoPrenda,
                          selectedGarment.color,
                          selectedGarment.estilo,
                          selectedGarment.ajuste,
                        ]
                          .filter(Boolean)
                          .join(' · ') || 'Sin atributos adicionales'}
                      </p>
                      <p className="text-[12px] text-[var(--cl-mute)] tabular-nums">
                        Historial: <strong>{selectedGarment.log.length}</strong>{' '}
                        {selectedGarment.log.length === 1 ? 'uso' : 'usos'}
                        {selectedGarment.talla ? ` · Talla: ${selectedGarment.talla}` : ''}
                        {selectedGarment.material ? ` · Material: ${selectedGarment.material}` : ''}
                        {selectedGarment.marca ? ` · Marca: ${selectedGarment.marca}` : ''}
                      </p>
                    </div>
                  </div>

                  <div>
                    <span className="mb-1.5 block text-[12px] font-semibold text-[var(--cl-mute)]">
                      Elige qué hacer con esta prenda:
                    </span>
                    <div className="flex flex-wrap gap-2">
                      {ACTION_OPTIONS.map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          aria-pressed={actionGoal === opt.id}
                          onClick={() => setActionGoal(opt.id)}
                          className={`min-h-[36px] rounded-full border px-3.5 py-1.5 text-[12px] font-semibold ${
                            actionGoal === opt.id
                              ? 'border-[var(--cl-pur)] bg-[var(--cl-pur)] text-white'
                              : 'cl-btn-outline'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                    {currentGoalOption && (
                      <p className="mt-1.5 text-[12px] text-[var(--cl-mute)]">
                        {currentGoalOption.desc}
                      </p>
                    )}
                  </div>

                  {actionGoal === 'reutilizar' && (
                    <div className="space-y-3 rounded-[14px] bg-[var(--cl-soft)] p-3.5">
                      <p className="text-[13px] font-semibold text-[var(--cl-ink)]">
                        Dale una nueva oportunidad antes de publicarla o donarla:
                      </p>
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => onGenerateOutfitWithGarment(selectedGarment.id)}
                          className="cl-grad flex min-h-[40px] items-center gap-1.5 rounded-[12px] px-4 py-2 text-[12.5px] font-bold text-white"
                        >
                          <Wand2 className="h-4 w-4" />
                          <span>Combinar en un outfit</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => onLogWear(selectedGarment.id)}
                          className="cl-btn-sec flex min-h-[40px] items-center gap-1.5 rounded-[12px] px-4 py-2 text-[12.5px] font-bold"
                        >
                          <Check className="h-4 w-4" />
                          <span>Registrar uso hoy</span>
                        </button>
                      </div>
                    </div>
                  )}

                  {actionGoal === 'reparar' && (
                    <div className="space-y-2.5 rounded-[14px] border border-[var(--cl-line)] bg-[var(--cl-bg)] p-3.5">
                      <div className="flex items-center gap-2 text-[13px] font-bold text-[var(--cl-ink)]">
                        <Wrench className="h-4 w-4 text-[var(--cl-pur-ink)]" />
                        <span>Notas de ajuste o reparación</span>
                      </div>
                      <textarea
                        rows={2}
                        maxLength={300}
                        value={repairNotes}
                        onChange={(e) => setRepairNotes(e.target.value)}
                        placeholder="Ej. Subir bastilla 2 cm, reforzar botón o cambiar cierre."
                        className="w-full rounded-[12px] border border-[var(--cl-line)] bg-[var(--cl-card)] px-3 py-2 text-[13px]"
                      />
                      <button
                        type="button"
                        onClick={handleSaveSecondLifeDraft}
                        className="cl-btn-sec min-h-[38px] rounded-[12px] px-3.5 py-1.5 text-[12.5px] font-bold"
                      >
                        Guardar nota de ajuste
                      </button>
                    </div>
                  )}

                  {(currentListingType !== null || actionGoal === 'reparar') && (
                    <div className="space-y-3 rounded-[14px] border border-[var(--cl-line)] bg-[var(--cl-bg)] p-3.5">
                      <p className="text-[13.5px] font-bold text-[var(--cl-ink)]">
                        {actionGoal === 'reparar'
                          ? 'Borrador de descripción (opcional)'
                          : 'Detalles para tu publicación circular'}
                      </p>

                      {/* Estado de conservación */}
                      <div className="space-y-1.5">
                        <label
                          htmlFor="sl-cond"
                          className="block text-[12px] font-semibold text-[var(--cl-mute)]"
                        >
                          Estado de conservación (confirmado por ti)
                        </label>
                        <div className="flex flex-wrap gap-1.5">
                          {CIRCULAR_LISTING_CONDITIONS.map((cond) => (
                            <button
                              key={cond}
                              type="button"
                              aria-pressed={userCondition === cond}
                              onClick={() => setUserCondition(cond)}
                              className={`min-h-[30px] rounded-full border px-2.5 py-0.5 text-[11.5px] font-semibold ${
                                userCondition === cond
                                  ? 'border-[var(--cl-blue)] bg-[var(--cl-blue)] text-white'
                                  : 'cl-btn-outline'
                              }`}
                            >
                              {cond}
                            </button>
                          ))}
                        </div>
                        <input
                          id="sl-cond"
                          type="text"
                          maxLength={80}
                          value={userCondition}
                          onChange={(e) => setUserCondition(e.target.value)}
                          placeholder="Puedes detallar aquí el estado real de conservación"
                          className="w-full rounded-[12px] border border-[var(--cl-line)] bg-[var(--cl-card)] px-3 py-2 text-[13px]"
                        />
                      </div>

                      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                        {actionGoal === 'vender' && (
                          <div>
                            <label
                              htmlFor="sl-price"
                              className="mb-1 block text-[12px] font-semibold text-[var(--cl-mute)]"
                            >
                              Precio en pesos mexicanos (MXN)
                            </label>
                            <input
                              id="sl-price"
                              type="number"
                              min="0"
                              value={userPrice}
                              onChange={(e) => setUserPrice(e.target.value)}
                              placeholder="Ej. 350"
                              className="w-full rounded-[12px] border border-[var(--cl-line)] bg-[var(--cl-card)] px-3 py-2 text-[13px]"
                            />
                          </div>
                        )}

                        {actionGoal === 'intercambiar' && (
                          <div className="sm:col-span-2">
                            <label
                              htmlFor="sl-swap-busca"
                              className="mb-1 block text-[12px] font-semibold text-[var(--cl-mute)]"
                            >
                              ¿Qué te gustaría recibir a cambio? (opcional)
                            </label>
                            <input
                              id="sl-swap-busca"
                              type="text"
                              maxLength={140}
                              value={swapBusca}
                              onChange={(e) => setSwapBusca(e.target.value)}
                              placeholder="Ej. Blusa de algodón talla M o pantalón recto negro"
                              className="w-full rounded-[12px] border border-[var(--cl-line)] bg-[var(--cl-card)] px-3 py-2 text-[13px]"
                            />
                          </div>
                        )}
                      </div>

                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          disabled={generatingAI}
                          onClick={handleGenerateDraftClick}
                          className="cl-grad flex min-h-[40px] items-center gap-1.5 rounded-[12px] px-4 py-2 text-[12.5px] font-bold text-white disabled:opacity-65"
                        >
                          {generatingAI ? (
                            <Loader2 className="h-4 w-4 animate-spin" />
                          ) : (
                            <Sparkles className="h-4 w-4" />
                          )}
                          <span>
                            {generatingAI
                              ? 'Redactando con Gemini…'
                              : 'Generar descripción honesta con Gemini'}
                          </span>
                        </button>

                        {generatingAI ? (
                          <button
                            type="button"
                            onClick={() => abortRef.current?.abort()}
                            className="flex min-h-[40px] items-center gap-1 rounded-[12px] border border-[var(--cl-bad)]/50 bg-[var(--cl-card)] px-3 py-2 text-[12px] font-bold text-[var(--cl-bad)]"
                          >
                            <X className="h-3.5 w-3.5" />
                            <span>Cancelar</span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={handleBuildManualDraft}
                            className="cl-btn-sec min-h-[40px] rounded-[12px] px-3.5 py-2 text-[12.5px] font-bold"
                          >
                            Usar plantilla manual
                          </button>
                        )}
                      </div>

                      {generatingAI && (
                        <LoadingBanner
                          compact
                          title="Redactando descripción con Gemini…"
                          description="Usando exclusivamente atributos confirmados, estado de conservación y fotografía sin inventar marca, material ni talla."
                        />
                      )}

                      {aiError && (
                        <div className="flex flex-wrap items-center justify-between gap-2 rounded-[12px] border border-[var(--cl-bad)]/40 bg-[var(--cl-bad)]/10 p-3 text-[12px] text-[var(--cl-bad)]">
                          <span>{aiError}</span>
                          <button
                            type="button"
                            onClick={handleGenerateDraftClick}
                            className="cl-btn-sec flex items-center gap-1 rounded-[8px] px-2.5 py-1 font-bold"
                          >
                            <RefreshCw className="h-3 w-3" />
                            <span>Reintentar</span>
                          </button>
                        </div>
                      )}

                      <div className="space-y-2.5 pt-1">
                        <div>
                          <label
                            htmlFor="sl-title"
                            className="mb-1 block text-[12px] font-semibold text-[var(--cl-mute)]"
                          >
                            Título de publicación
                          </label>
                          <input
                            id="sl-title"
                            type="text"
                            maxLength={80}
                            value={listingTitle}
                            onChange={(e) => setListingTitle(e.target.value)}
                            className="w-full rounded-[12px] border border-[var(--cl-line)] bg-[var(--cl-card)] px-3 py-2 text-[13px] font-semibold"
                          />
                        </div>

                        <div>
                          <label
                            htmlFor="sl-desc"
                            className="mb-1 block text-[12px] font-semibold text-[var(--cl-mute)]"
                          >
                            Descripción editable (solo incluye datos confirmados)
                          </label>
                          <textarea
                            id="sl-desc"
                            rows={4}
                            maxLength={800}
                            value={listingDescription}
                            onChange={(e) => setListingDescription(e.target.value)}
                            placeholder="Describe detalles útiles reales (corte, uso aproximado o detalles visibles) o genérala con Gemini / plantilla manual."
                            className="w-full rounded-[12px] border border-[var(--cl-line)] bg-[var(--cl-card)] px-3 py-2 text-[13px]"
                          />
                        </div>

                        <div className="flex flex-wrap gap-2">
                          {currentListingType && (
                            <button
                              type="button"
                              onClick={handlePublishGarmentToMarketplace}
                              className="cl-grad flex min-h-[42px] items-center gap-1.5 rounded-[12px] px-4 py-2 text-[12.5px] font-bold text-white"
                            >
                              <Tag className="h-4 w-4" />
                              <span>Publicar en Segunda vida</span>
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => void handleCopyListing()}
                            className="cl-btn-sec flex min-h-[42px] items-center gap-1.5 rounded-[12px] px-3.5 py-2 text-[12.5px] font-bold"
                          >
                            <Copy className="h-3.5 w-3.5" />
                            <span>Copiar texto</span>
                          </button>

                          <button
                            type="button"
                            onClick={handleSaveSecondLifeDraft}
                            className="cl-btn-outline min-h-[42px] rounded-[12px] px-3.5 py-2 text-[12.5px] font-semibold"
                          >
                            Guardar borrador
                          </button>
                        </div>
                      </div>

                      {reuseTips.length > 0 && (
                        <div className="rounded-[12px] bg-[var(--cl-soft)] p-3 text-[12px]">
                          <p className="font-bold text-[var(--cl-pur-ink)]">
                            Ideas opcionales antes de despedirte de ella
                          </p>
                          <ul className="mt-1 list-disc space-y-1 pl-4 text-[var(--cl-ink)]">
                            {reuseTips.map((tip, i) => (
                              <li key={i}>{tip}</li>
                            ))}
                          </ul>
                        </div>
                      )}
                    </div>
                  )}

                  {currentGoalOption?.targetStatus && (
                    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--cl-line)] pt-3">
                      <p className="text-[12px] text-[var(--cl-mute)]">
                        ¿Ya la entregaste directamente sin publicar? Registra su salida:
                      </p>
                      <button
                        type="button"
                        onClick={() => setConfirmExitStatus(currentGoalOption.targetStatus!)}
                        className="cl-btn-sec min-h-[40px] rounded-[12px] px-3.5 py-2 text-[12px] font-bold"
                      >
                        {currentGoalOption.targetStatus === 'vendida'
                          ? 'Marcar como vendida'
                          : currentGoalOption.targetStatus === 'donada'
                            ? 'Marcar como donada'
                            : 'Marcar como intercambiada'}
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* 4. MIS PUBLICACIONES, GESTIÓN E HISTORIAL */}
      {mainTab === 'mis' && (
        <div className="space-y-6">
          {/* Mis publicaciones activas e históricas */}
          <section className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-[16px] font-extrabold text-[var(--cl-ink)]">
                Mis publicaciones ({ownListings.length})
              </h2>
              <button
                type="button"
                onClick={() => setMainTab('publicar')}
                className="cl-grad flex min-h-[38px] items-center gap-1.5 rounded-[12px] px-3.5 py-1.5 text-[12px] font-bold text-white"
              >
                <PlusCircle className="h-3.5 w-3.5" />
                <span>Nueva publicación</span>
              </button>
            </div>

            {ownListings.length === 0 ? (
              <div className="cl-card p-6 text-center text-[13px] text-[var(--cl-mute)]">
                Aún no has publicado ninguna prenda en Segunda vida. Selecciona una desde tu
                armario en «Publicar prenda».
              </div>
            ) : (
              <div className="space-y-3">
                {ownListings.map((item) => {
                  const isClosed =
                    item.estadoPublicacion === 'vendida' ||
                    item.estadoPublicacion === 'intercambiada' ||
                    item.estadoPublicacion === 'donada' ||
                    item.estadoPublicacion === 'retirada';

                  return (
                    <div key={item.id} className="cl-card space-y-3 p-4">
                      <div className="flex flex-wrap items-start gap-3.5">
                        <GarmentThumbnail
                          nombre={item.titulo}
                          categoria={item.categoria}
                          color={item.color}
                          thumb={item.thumb}
                          img={item.img}
                          fit="contain"
                          className="h-20 w-20 shrink-0 rounded-[12px] bg-[var(--cl-bg)] p-1"
                        />
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <h3 className="text-[15px] font-extrabold text-[var(--cl-ink)]">
                              {item.titulo}
                            </h3>
                            <div className="flex items-center gap-2">
                              <span className="text-[13px] font-extrabold text-[var(--cl-blue-ink)] tabular-nums">
                                {listingPriceLabel(item)}
                              </span>
                              <span className="rounded-full bg-[var(--cl-soft)] px-2.5 py-0.5 text-[11px] font-bold uppercase text-[var(--cl-pur-ink)]">
                                {item.estadoPublicacion}
                              </span>
                            </div>
                          </div>
                          <p className="text-[12px] text-[var(--cl-mute)]">
                            {item.estadoConservacion}
                            {item.talla ? ` · Talla ${item.talla}` : ''}
                            {item.isSimulated ? ' · Publicación de prueba (Simulado)' : ''}
                          </p>
                          {item.descripcion && (
                            <p className="line-clamp-2 text-[12.5px] text-[var(--cl-ink)]">
                              {item.descripcion}
                            </p>
                          )}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--cl-line)] pt-2.5">
                        <div className="flex flex-wrap gap-1.5">
                          <button
                            type="button"
                            onClick={() => setEditingListing(item)}
                            className="cl-btn-sec flex min-h-[34px] items-center gap-1 rounded-[10px] px-3 py-1 text-[12px] font-bold"
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                            <span>Editar</span>
                          </button>

                          {!isClosed && (
                            <>
                              <button
                                type="button"
                                onClick={() =>
                                  onChangeListingStatus(
                                    item.id,
                                    item.estadoPublicacion === 'reservada'
                                      ? 'disponible'
                                      : 'reservada',
                                  )
                                }
                                className="cl-btn-outline min-h-[34px] rounded-[10px] px-3 py-1 text-[12px] font-semibold"
                              >
                                {item.estadoPublicacion === 'reservada'
                                  ? 'Marcar disponible'
                                  : 'Marcar reservada'}
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  setPendingStatusChange({
                                    listing: item,
                                    newStatus:
                                      item.tipoPublicacion === 'venta'
                                        ? 'vendida'
                                        : item.tipoPublicacion === 'intercambio'
                                          ? 'intercambiada'
                                          : 'donada',
                                  })
                                }
                                className="cl-grad min-h-[34px] rounded-[10px] px-3 py-1 text-[12px] font-bold text-white"
                              >
                                {item.tipoPublicacion === 'venta'
                                  ? 'Confirmar vendida'
                                  : item.tipoPublicacion === 'intercambio'
                                    ? 'Confirmar intercambiada'
                                    : 'Confirmar donada'}
                              </button>
                              <button
                                type="button"
                                onClick={() => onChangeListingStatus(item.id, 'retirada')}
                                className="cl-btn-outline min-h-[34px] rounded-[10px] px-3 py-1 text-[12px] font-semibold text-[var(--cl-mute)]"
                              >
                                Retirar
                              </button>
                            </>
                          )}

                          {isClosed && item.estadoPublicacion === 'retirada' && (
                            <button
                              type="button"
                              onClick={() => onChangeListingStatus(item.id, 'disponible')}
                              className="cl-btn-outline min-h-[34px] rounded-[10px] px-3 py-1 text-[12px] font-semibold"
                            >
                              Volver a publicar
                            </button>
                          )}
                        </div>

                        <button
                          type="button"
                          aria-label={`Eliminar publicación ${item.titulo}`}
                          onClick={() => onDeleteListing(item.id)}
                          className="flex min-h-[34px] items-center gap-1 rounded-[10px] border border-[var(--cl-bad)]/40 px-2.5 py-1 text-[11.5px] font-bold text-[var(--cl-bad)]"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          <span>Eliminar</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Historial de operaciones circulares */}
          <section className="space-y-3">
            <h2 className="text-[16px] font-extrabold text-[var(--cl-ink)]">
              Historial circular ({circularTransactions.length})
            </h2>
            {circularTransactions.length === 0 ? (
              <div className="cl-card p-5 text-[13px] text-[var(--cl-mute)]">
                Aquí se registrarán las reservas, intercambios, donaciones o adquisiciones que
                confirmes o simules en Segunda vida.
              </div>
            ) : (
              <div className="space-y-2">
                {circularTransactions.map((tx) => (
                  <div
                    key={tx.id}
                    className="cl-card flex flex-wrap items-center justify-between gap-2 p-3.5 text-[12.5px]"
                  >
                    <div className="space-y-0.5">
                      <p className="font-bold text-[var(--cl-ink)]">
                        {tx.tituloPrenda} ·{' '}
                        <span className="text-[var(--cl-pur-ink)]">
                          {txActionLabel(tx.accion)}
                        </span>
                        {tx.simulada && (
                          <span className="ml-2 rounded-full bg-[var(--cl-soft)] px-2 py-0.5 text-[10.5px] font-bold text-[var(--cl-pur-ink)]">
                            Simulado
                          </span>
                        )}
                      </p>
                      <p className="text-[var(--cl-mute)]">
                        Con {tx.contraparte} · {formatShortDate(tx.fecha)}
                        {tx.montoMXN != null ? ` · ${formatCurrency(tx.montoMXN)}` : ''}
                        {tx.addedToWardrobe ? ' · Agregada a tu armario' : ''}
                        {tx.notas ? ` · ${tx.notas}` : ''}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Prendas cerradas en segunda vida (vendidas/donadas/intercambiadas) */}
          <section className="space-y-3">
            <h2 className="text-[16px] font-extrabold text-[var(--cl-ink)]">
              Prendas entregadas en segunda vida ({closedSecondLifeGarments.length})
            </h2>
            {closedSecondLifeGarments.length === 0 ? (
              <div className="cl-card p-5 text-[13px] text-[var(--cl-mute)]">
                Aún no tienes prendas cerradas como vendidas, donadas o intercambiadas. Cuando
                confirmes una entrega, saldrá de tus outfits pero conservará aquí todo su historial.
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                {closedSecondLifeGarments.map((g) => {
                  const st = getGarmentStatus(g);
                  return (
                    <div key={g.id} className="cl-card flex items-center gap-3 p-3.5">
                      <GarmentThumbnail
                        nombre={g.nombre}
                        categoria={g.categoria}
                        color={g.color}
                        thumb={g.thumb}
                        img={g.img}
                        className="h-16 w-16 shrink-0 rounded-[12px]"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-1.5">
                          <p className="truncate text-[13.5px] font-bold text-[var(--cl-ink)]">
                            {g.nombre}
                          </p>
                          <span className="shrink-0 rounded-full bg-[var(--cl-soft)] px-2 py-0.5 text-[10.5px] font-bold uppercase text-[var(--cl-pur-ink)]">
                            {st}
                          </span>
                        </div>
                        <p className="text-[11.5px] text-[var(--cl-mute)] tabular-nums">
                          Historial conservado: <strong>{g.log.length}</strong>{' '}
                          {g.log.length === 1 ? 'uso' : 'usos'}
                          {g.segundaVida?.fechaEstado
                            ? ` · ${formatShortDate(g.segundaVida.fechaEstado)}`
                            : ''}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleRestoreActive(g)}
                        className="cl-btn-sec flex min-h-[36px] shrink-0 items-center gap-1 rounded-[10px] px-2.5 py-1 text-[11.5px] font-bold"
                      >
                        <ArchiveRestore className="h-3.5 w-3.5" />
                        <span>Restaurar</span>
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      )}

      {/* Modal de detalle + evaluación consciente */}
      {detailListing && (
        <CircularListingDetailModal
          listing={detailListing}
          assessment={assessmentsByListingId.get(detailListing.id)!}
          garments={garments}
          profile={profile}
          workspaceMode={workspaceMode}
          aiAvailable={aiAvailable}
          aiConsented={aiConsented}
          includeProfileInAI={includeProfileInAI}
          onRequestConsent={onRequestConsent}
          onReserveToggle={(l) =>
            onChangeListingStatus(
              l.id,
              l.estadoPublicacion === 'reservada' ? 'disponible' : 'reservada',
            )
          }
          onSimulateAcquire={onSimulateAcquire}
          onAddToWaitlist={onAddToWaitlist}
          onGenerateOutfitWithGarment={onGenerateOutfitWithGarment}
          onClose={() => setDetailListingId(null)}
        />
      )}

      {/* Modal editar publicación propia */}
      {editingListing && (
        <EditOwnListingModal
          listing={editingListing}
          onSave={(updated) => {
            onUpdateListing(updated);
            setEditingListing(null);
          }}
          onClose={() => setEditingListing(null)}
        />
      )}

      {/* Modal confirmar cierre de publicación propia (actualiza prenda origen) */}
      {pendingStatusChange && (
        <ModalShell
          title={`Confirmar publicación como ${pendingStatusChange.newStatus}`}
          onClose={() => setPendingStatusChange(null)}
        >
          <div className="space-y-3 text-[13px]">
            <p className="text-[var(--cl-ink)]">
              ¿Confirmas que «<strong>{pendingStatusChange.listing.titulo}</strong>» fue{' '}
              <strong>{pendingStatusChange.newStatus}</strong>?
            </p>
            <p className="text-[var(--cl-mute)]">
              {pendingStatusChange.listing.sourceGarmentId
                ? 'La prenda asociada saldrá de tu armario activo y del generador de outfits, conservando intacto todo su historial de usos en tus estadísticas.'
                : 'La publicación quedará marcada como cerrada en tu historial.'}
            </p>
            <div className="grid grid-cols-2 gap-2 pt-2">
              <button
                type="button"
                onClick={() => setPendingStatusChange(null)}
                className="cl-btn-sec min-h-[42px] rounded-[12px] font-bold"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => {
                  onChangeListingStatus(
                    pendingStatusChange.listing.id,
                    pendingStatusChange.newStatus,
                  );
                  setPendingStatusChange(null);
                }}
                className="cl-grad min-h-[42px] rounded-[12px] font-bold text-white"
              >
                Confirmar cierre
              </button>
            </div>
          </div>
        </ModalShell>
      )}

      {/* Modal confirmar salida directa sin publicación */}
      {confirmExitStatus && selectedGarment && (
        <ModalShell
          title={`Confirmar prenda como ${confirmExitStatus}`}
          onClose={() => setConfirmExitStatus(null)}
        >
          <div className="space-y-3 text-[13px]">
            <p className="text-[var(--cl-ink)]">
              ¿Confirmas que «<strong>{selectedGarment.nombre}</strong>» fue{' '}
              <strong>{confirmExitStatus}</strong>?
            </p>
            <p className="text-[var(--cl-mute)]">
              Saldrá de tu armario activo y del generador de outfits, pero sus{' '}
              <strong>{selectedGarment.log.length}</strong> usos históricos y tus estadísticas
              pasadas se mantendrán intactos.
            </p>
            <div className="grid grid-cols-2 gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfirmExitStatus(null)}
                className="cl-btn-sec min-h-[44px] rounded-[14px] font-bold"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => handleConfirmDirectGarmentExit(confirmExitStatus)}
                className="cl-grad min-h-[44px] rounded-[14px] font-bold text-white"
              >
                Confirmar estado
              </button>
            </div>
          </div>
        </ModalShell>
      )}
    </div>
  );
}

function EditOwnListingModal({
  listing,
  onSave,
  onClose,
}: {
  listing: CircularListing;
  onSave: (updated: CircularListing) => void;
  onClose: () => void;
}) {
  const [titulo, setTitulo] = useState(listing.titulo);
  const [tipo, setTipo] = useState<CircularListingType>(listing.tipoPublicacion);
  const [precio, setPrecio] = useState(
    listing.precioMXN != null ? String(listing.precioMXN) : '',
  );
  const [condicion, setCondicion] = useState(listing.estadoConservacion);
  const [intercambioBusca, setIntercambioBusca] = useState(listing.intercambioBusca || '');
  const [descripcion, setDescripcion] = useState(listing.descripcion);

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const priceNum =
      tipo === 'venta' && precio.trim() !== '' && Number.isFinite(Number(precio))
        ? Math.max(0, Math.round(Number(precio)))
        : null;
    onSave({
      ...listing,
      titulo: titulo.trim() || listing.titulo,
      tipoPublicacion: tipo,
      precioMXN: priceNum,
      estadoConservacion: condicion.trim() || 'Buen estado',
      intercambioBusca: tipo === 'intercambio' ? intercambioBusca.trim() : '',
      descripcion: descripcion.trim(),
    });
  }

  return (
    <ModalShell title="Editar publicación" onClose={onClose}>
      <form onSubmit={handleSubmit} className="space-y-3 text-[13px]">
        <div>
          <label className="mb-1 block text-[12px] font-semibold text-[var(--cl-mute)]">
            Título
          </label>
          <input
            type="text"
            maxLength={80}
            required
            value={titulo}
            onChange={(e) => setTitulo(e.target.value)}
            className="w-full rounded-[12px] border border-[var(--cl-line)] bg-[var(--cl-card)] px-3 py-2 font-semibold"
          />
        </div>

        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-[12px] font-semibold text-[var(--cl-mute)]">
              Modalidad
            </label>
            <select
              value={tipo}
              onChange={(e) => setTipo(e.target.value as CircularListingType)}
              className="w-full rounded-[12px] border border-[var(--cl-line)] bg-[var(--cl-card)] px-3 py-2"
            >
              <option value="venta">Venta (MXN)</option>
              <option value="intercambio">Intercambio</option>
              <option value="donacion">Donación</option>
            </select>
          </div>

          <div>
            <label className="mb-1 block text-[12px] font-semibold text-[var(--cl-mute)]">
              Estado de conservación
            </label>
            <input
              type="text"
              maxLength={80}
              value={condicion}
              onChange={(e) => setCondicion(e.target.value)}
              className="w-full rounded-[12px] border border-[var(--cl-line)] bg-[var(--cl-card)] px-3 py-2"
            />
          </div>
        </div>

        {tipo === 'venta' && (
          <div>
            <label className="mb-1 block text-[12px] font-semibold text-[var(--cl-mute)]">
              Precio (MXN)
            </label>
            <input
              type="number"
              min="0"
              value={precio}
              onChange={(e) => setPrecio(e.target.value)}
              placeholder="MXN"
              className="w-full rounded-[12px] border border-[var(--cl-line)] bg-[var(--cl-card)] px-3 py-2"
            />
          </div>
        )}

        {tipo === 'intercambio' && (
          <div>
            <label className="mb-1 block text-[12px] font-semibold text-[var(--cl-mute)]">
              ¿Qué te interesa recibir a cambio?
            </label>
            <input
              type="text"
              maxLength={140}
              value={intercambioBusca}
              onChange={(e) => setIntercambioBusca(e.target.value)}
              className="w-full rounded-[12px] border border-[var(--cl-line)] bg-[var(--cl-card)] px-3 py-2"
            />
          </div>
        )}

        <div>
          <label className="mb-1 block text-[12px] font-semibold text-[var(--cl-mute)]">
            Descripción
          </label>
          <textarea
            rows={4}
            maxLength={800}
            value={descripcion}
            onChange={(e) => setDescripcion(e.target.value)}
            className="w-full rounded-[12px] border border-[var(--cl-line)] bg-[var(--cl-card)] px-3 py-2"
          />
        </div>

        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="cl-btn-sec min-h-[40px] rounded-[12px] px-4 py-2 font-bold"
          >
            Cancelar
          </button>
          <button
            type="submit"
            className="cl-grad min-h-[40px] rounded-[12px] px-4 py-2 font-bold text-white"
          >
            Guardar cambios
          </button>
        </div>
      </form>
    </ModalShell>
  );
}

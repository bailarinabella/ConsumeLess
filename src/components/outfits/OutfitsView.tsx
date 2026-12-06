import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  Check,
  Heart,
  Image as ImageIcon,
  Info,
  Layers,
  LayoutGrid,
  Loader2,
  Plus,
  RefreshCw,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import {
  DRESSING_PRIORITIES,
  OCCASIONS,
  STYLES,
  WEATHERS,
  isGarmentActive,
  type DressingPriority,
  type Garment,
  type OccasionOption,
  type Outfit,
  type OutfitGenerationCriteria,
  type OutfitVisualization,
  type UserProfile,
  type VisualStyleSummary,
  type WeatherOption,
} from '../../types/domain';
import {
  loadGarmentImageFromDB,
  outfitVisStorageKey,
  saveGarmentImageToDB,
  type WorkspaceMode,
} from '../../db/indexedDb';
import {
  generateOutfitWithAI,
  isAbortError,
  visualizeOutfitWithAI,
} from '../../services/aiClient';
import { resolveImageAsDataUrl } from '../../utils/image';
import {
  analyzeOutfitAvailability,
  canBuildAnyOutfit,
  validateOutfitIdsClient,
} from '../../utils/outfitValidation';
import { formatShortDate } from '../../utils/format';
import { getUsesLast30Days } from '../../utils/stats';
import { LoadingBanner } from '../ui/LoadingBanner';
import { OutfitCollage } from '../ui/OutfitCollage';

interface OutfitsViewProps {
  garments: Garment[];
  outfits: Outfit[];
  profile: UserProfile;
  workspaceMode?: WorkspaceMode;
  visualSummary?: VisualStyleSummary;
  aiAvailable: boolean;
  imageGenerationAvailable?: boolean;
  imageGenerationReason?: string;
  onImageGenerationBlocked?: (reason: string) => void;
  aiConsented: boolean;
  includeProfileInAI: boolean;
  preselectedGarmentId?: string;
  onRequestConsent: (reason: string, onGranted: () => void) => void;
  onSaveOutfit: (outfit: Outfit) => void;
  onToggleFavorite: (outfitId: string) => void;
  onLogOutfitWear: (outfit: Outfit, wearTimestamp: number) => void;
  onDeleteOutfit: (outfitId: string) => void;
  onGoToWardrobe: () => void;
  onGoToForgotten: () => void;
  onToast?: (msg: string) => void;
}

type VisualViewMode = 'flatlay' | 'layered' | 'grid' | 'ai';

const VISUALIZATION_DISCLAIMER =
  'Imagen aproximada generada mediante IA — no corresponde a una fotografía real ni simula el ajuste corporal exacto';

const DEFAULT_FREE_IMAGE_NOTE =
  'No hay un modelo gratuito de generación de imágenes disponible en Gemini para este entorno (requiere acceso de pago adicional). ConsumeLess utiliza el tablero estético (flat lay) con tus fotografías originales completas y conserva la compatibilidad con IA gráfica para futuras versiones.';

export function OutfitsView({
  garments,
  outfits,
  profile,
  workspaceMode = 'real',
  visualSummary,
  aiAvailable,
  imageGenerationAvailable = false,
  imageGenerationReason = '',
  onImageGenerationBlocked,
  aiConsented,
  includeProfileInAI,
  preselectedGarmentId = '',
  onRequestConsent,
  onSaveOutfit,
  onToggleFavorite,
  onLogOutfitWear,
  onDeleteOutfit,
  onGoToWardrobe,
  onGoToForgotten,
  onToast,
}: OutfitsViewProps) {
  const activeGarments = useMemo(() => garments.filter((g) => isGarmentActive(g)), [garments]);
  const hasSufficientInventory = useMemo(() => canBuildAnyOutfit(garments), [garments]);

  const styleOptions = useMemo(
    () => Array.from(new Set([...STYLES, ...(profile.estilosPersonalizados || [])])),
    [profile.estilosPersonalizados],
  );

  const [criteria, setCriteria] = useState<OutfitGenerationCriteria>({
    ocasion: profile.ocasionesFrecuentes[0] || 'Casual',
    clima: 'Templado',
    estilo: profile.estilos[0] || 'Minimalista',
    comodidad: profile.prioridadVestir || 'Equilibrio entre comodidad y estética',
    incluirPrendaId: preselectedGarmentId,
    modoRecuperacion: false,
  });

  useEffect(() => {
    if (preselectedGarmentId) {
      setCriteria((prev) => ({
        ...prev,
        incluirPrendaId: preselectedGarmentId,
        modoRecuperacion: false,
      }));
    }
  }, [preselectedGarmentId]);

  const [loading, setLoading] = useState(false);
  const [aiError, setAiError] = useState('');
  const [limitationMessage, setLimitationMessage] = useState('');
  const [limitationKind, setLimitationKind] = useState<'insufficient' | 'exhausted'>('insufficient');
  const [currentOutfit, setCurrentOutfit] = useState<Outfit | null>(null);
  const [seenByCriteria, setSeenByCriteria] = useState<Record<string, string[]>>({});
  const [wearDate, setWearDate] = useState(() => new Date().toISOString().slice(0, 10));

  // Estados de visualización de outfits
  const [viewMode, setViewMode] = useState<VisualViewMode>('flatlay');
  const [visualizing, setVisualizing] = useState(false);
  const [visFallbackNotice, setVisFallbackNotice] = useState('');
  const [visError, setVisError] = useState('');
  const [favVisMap, setFavVisMap] = useState<Record<string, string>>({});
  const [favModeMap, setFavModeMap] = useState<Record<string, VisualViewMode>>({});

  const abortControllerRef = useRef<AbortController | null>(null);
  const visAbortControllerRef = useRef<AbortController | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      abortControllerRef.current?.abort();
      visAbortControllerRef.current?.abort();
    };
  }, []);

  // Constructor manual cuando no se usa IA o como alternativa explícita
  const [manualOpen, setManualOpen] = useState(false);
  const [manualMode, setManualMode] = useState<'separates' | 'dress'>('separates');
  const [mTop, setMTop] = useState('');
  const [mBottom, setMBottom] = useState('');
  const [mDress, setMDress] = useState('');
  const [mShoes, setMShoes] = useState('');
  const [mCoat, setMCoat] = useState('');
  const [mAcc, setMAcc] = useState('');
  const [manualErr, setManualErr] = useState('');

  const byCategory = useMemo(() => {
    return {
      Superiores: activeGarments.filter((g) => g.categoria === 'Superiores'),
      Inferiores: activeGarments.filter((g) => g.categoria === 'Inferiores'),
      Vestidos: activeGarments.filter((g) => g.categoria === 'Vestidos'),
      Calzado: activeGarments.filter((g) => g.categoria === 'Calzado'),
      Abrigos: activeGarments.filter((g) => g.categoria === 'Abrigos'),
      Accesorios: activeGarments.filter((g) => g.categoria === 'Accesorios'),
    };
  }, [activeGarments]);

  const activeMap = useMemo(
    () => new Map(activeGarments.map((g) => [g.id, g])),
    [activeGarments],
  );

  const favoriteOutfits = useMemo(
    () =>
      outfits.filter(
        (o) => o.favorito && o.itemIds.every((id) => activeMap.has(id)),
      ),
    [outfits, activeMap],
  );

  // Cargar visualizaciones guardadas para favoritos desde IndexedDB bajo demanda
  useEffect(() => {
    let active = true;
    const missing = favoriteOutfits.filter(
      (f) => f.visualizacion?.mode === 'ai' && !f.visualizacion.img && !favVisMap[f.id],
    );
    if (missing.length === 0) return;

    Promise.all(
      missing.map(async (f) => ({
        id: f.id,
        img: await loadGarmentImageFromDB(outfitVisStorageKey(f.id), workspaceMode),
      })),
    ).then((loaded) => {
      if (!active) return;
      setFavVisMap((prev) => {
        const next = { ...prev };
        for (const item of loaded) {
          if (item.img) next[item.id] = item.img;
        }
        return next;
      });
    });

    return () => {
      active = false;
    };
  }, [favoriteOutfits, favVisMap, workspaceMode]);

  const criteriaScopeKey = `${criteria.clima}|${
    criteria.incluirPrendaId && criteria.incluirPrendaId !== 'rare'
      ? criteria.incluirPrendaId
      : 'any'
  }`;

  async function runGeminiGeneration(consentedOverride?: boolean) {
    setAiError('');
    setLimitationMessage('');

    if (!hasSufficientInventory) {
      setLimitationKind('insufficient');
      setLimitationMessage(
        'Aún no hay prendas suficientes para formar una combinación completa: necesitas al menos calzado y una prenda superior + inferior (o un vestido) activos con categoría asignada.',
      );
      return;
    }

    const requiredId =
      criteria.incluirPrendaId && criteria.incluirPrendaId !== 'rare'
        ? criteria.incluirPrendaId
        : undefined;
    const seenForKey = seenByCriteria[criteriaScopeKey] ?? [];
    const availability = analyzeOutfitAvailability(
      garments,
      criteria.clima,
      requiredId,
      seenForKey,
    );

    if (!availability.possible) {
      setLimitationKind('insufficient');
      setLimitationMessage(
        availability.reason ||
          'No hay suficientes prendas activas compatibles con los criterios elegidos.',
      );
      return;
    }

    if (!availability.hasUnseen) {
      setLimitationKind('exhausted');
      setLimitationMessage(
        'Ya exploramos todas las combinaciones diferentes posibles con tus prendas actuales y estos criterios. Conservamos la combinación anterior; puedes cambiar el clima, la ocasión o agregar más prendas.',
      );
      return;
    }

    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;

    setLoading(true);
    try {
      const effectiveCriteria: OutfitGenerationCriteria = {
        ...criteria,
        incluirPrendaId: criteria.incluirPrendaId === 'rare' ? '' : criteria.incluirPrendaId,
        modoRecuperacion:
          criteria.modoRecuperacion || criteria.incluirPrendaId === 'rare',
      };

      const aiRes = await generateOutfitWithAI({
        garments: activeGarments,
        profile,
        includeProfile: includeProfileInAI,
        visualSummary,
        criteria: effectiveCriteria,
        previousSignatures: seenForKey,
        consented: consentedOverride ?? true,
        signal: controller.signal,
      });

      if (!mountedRef.current || controller.signal.aborted) return;

      if (!aiRes.suficiente) {
        setLimitationKind(seenForKey.length > 0 ? 'exhausted' : 'insufficient');
        setLimitationMessage(
          aiRes.limitacion ||
            'No hay más combinaciones compatibles disponibles en tu armario para estos criterios.',
        );
        return;
      }

      const check = validateOutfitIdsClient(aiRes.itemIds, garments, requiredId, criteria.clima);
      if (!check.valid) {
        throw new Error(
          check.error || 'La combinación propuesta no superó la validación de inventario.',
        );
      }

      const sig = [...aiRes.itemIds].sort().join('-');
      if (seenForKey.includes(sig) || (currentOutfit && currentOutfit.sig === sig && seenForKey.length > 0)) {
        setLimitationKind('exhausted');
        setLimitationMessage(
          'No hay más combinaciones diferentes disponibles con tus prendas compatibles y estos criterios. Conservamos la combinación actual.',
        );
        return;
      }

      const newOutfit: Outfit = {
        id: `out-${Date.now()}`,
        sig,
        itemIds: aiRes.itemIds,
        explicacion: aiRes.explicacion,
        resumenEstilo: aiRes.resumenEstilo,
        criterios: {
          ocasion: criteria.ocasion,
          clima: criteria.clima,
          estilo: criteria.estilo,
          comodidad: criteria.comodidad,
        },
        source: 'gemini',
        creadoEn: Date.now(),
        favorito: false,
        usadoEn: [],
        visualizacion: null,
      };

      setVisFallbackNotice('');
      setVisError('');
      setViewMode('flatlay');
      setCurrentOutfit(newOutfit);
      setSeenByCriteria((prev) => ({
        ...prev,
        [criteriaScopeKey]: Array.from(new Set([...(prev[criteriaScopeKey] ?? []), sig])).slice(-25),
      }));
    } catch (err) {
      if (!mountedRef.current) return;
      if (isAbortError(err)) {
        setAiError('Generación cancelada. Conservamos la combinación anterior si ya tenías una.');
        return;
      }
      setAiError(
        err instanceof Error
          ? err.message
          : 'No se pudo generar el outfit con Gemini.',
      );
    } finally {
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
      }
      if (mountedRef.current) {
        setLoading(false);
      }
    }
  }

  function handleGenerateClick() {
    setAiError('');
    setLimitationMessage('');
    if (!hasSufficientInventory) {
      setLimitationKind('insufficient');
      setLimitationMessage(
        'Aún no hay prendas suficientes para formar una combinación completa: necesitas al menos calzado y una prenda superior + inferior (o un vestido) activos con categoría asignada.',
      );
      return;
    }
    if (!aiAvailable) {
      setAiError(
        'Gemini no está disponible en el servidor en este momento. Puedes usar el armador manual aquí abajo.',
      );
      setManualOpen(true);
      return;
    }
    if (!aiConsented) {
      onRequestConsent('la generación personalizada de outfits', () => {
        void runGeminiGeneration(true);
      });
      return;
    }
    void runGeminiGeneration();
  }

  function handleBuildManual() {
    setManualErr('');
    const ids =
      manualMode === 'dress'
        ? [mDress, mShoes, mCoat, mAcc].filter(Boolean)
        : [mTop, mBottom, mShoes, mCoat, mAcc].filter(Boolean);

    const check = validateOutfitIdsClient(ids, garments, undefined, criteria.clima);
    if (!check.valid) {
      setManualErr(check.error || 'Selecciona una combinación válida.');
      return;
    }

    const sig = [...ids].sort().join('-');
    const outfit: Outfit = {
      id: `out-${Date.now()}`,
      sig,
      itemIds: ids,
      explicacion: [
        `Combinación armada manualmente para ocasión ${criteria.ocasion.toLowerCase()} y clima ${criteria.clima.toLowerCase()}.`,
      ],
      resumenEstilo: `${criteria.estilo} (Armado manual)`,
      criterios: {
        ocasion: criteria.ocasion,
        clima: criteria.clima,
        estilo: criteria.estilo,
        comodidad: criteria.comodidad,
      },
      source: 'manual',
      creadoEn: Date.now(),
      favorito: false,
      usadoEn: [],
      visualizacion: null,
    };
    setLimitationMessage('');
    setAiError('');
    setVisFallbackNotice('');
    setVisError('');
    setViewMode('flatlay');
    setCurrentOutfit(outfit);
    setManualOpen(false);
  }

  const currentResolvedOutfit = currentOutfit
    ? outfits.find((o) => o.id === currentOutfit.id) || currentOutfit
    : null;

  const currentItems = currentResolvedOutfit
    ? currentResolvedOutfit.itemIds
        .map((id) => activeMap.get(id))
        .filter((g): g is Garment => Boolean(g))
    : [];

  async function runOutfitVisualization(consentedOverride?: boolean) {
    if (!currentResolvedOutfit || currentItems.length < 2) return;
    if (!imageGenerationAvailable) {
      const reason = imageGenerationReason || DEFAULT_FREE_IMAGE_NOTE;
      setVisFallbackNotice(reason);
      setViewMode('flatlay');
      return;
    }

    visAbortControllerRef.current?.abort();
    const controller = new AbortController();
    visAbortControllerRef.current = controller;

    setVisError('');
    setVisFallbackNotice('');
    setVisualizing(true);

    try {
      const payloadItems = await Promise.all(
        currentItems.map(async (item) => {
          const rawImg =
            item.img ||
            (await loadGarmentImageFromDB(item.id, workspaceMode)) ||
            item.thumb ||
            null;
          const fullImg = await resolveImageAsDataUrl(rawImg);
          return {
            nombre: item.nombre,
            categoria: item.categoria,
            tipoPrenda: item.tipoPrenda,
            color: item.color,
            estampado: item.estampado,
            ajuste: item.ajuste,
            imageDataUrl: fullImg,
          };
        }),
      );

      if (!mountedRef.current || controller.signal.aborted) return;

      const res = await visualizeOutfitWithAI({
        items: payloadItems,
        criteria: {
          estilo: currentResolvedOutfit.criterios.estilo,
          ocasion: currentResolvedOutfit.criterios.ocasion,
          clima: currentResolvedOutfit.criterios.clima,
        },
        consented: consentedOverride ?? true,
        signal: controller.signal,
      });

      if (!mountedRef.current || controller.signal.aborted) return;

      if (res.available && res.imageDataUrl) {
        const vis: OutfitVisualization = {
          mode: 'ai',
          img: res.imageDataUrl,
          nota: res.disclaimer || VISUALIZATION_DISCLAIMER,
          creadoEn: Date.now(),
        };
        const updated: Outfit = {
          ...currentResolvedOutfit,
          visualizacion: vis,
        };
        setCurrentOutfit(updated);
        setViewMode('ai');

        // Persistir imagen en IndexedDB si el outfit ya existe o al guardarlo
        await saveGarmentImageToDB(outfitVisStorageKey(updated.id), res.imageDataUrl, workspaceMode);
        if (outfits.some((o) => o.id === updated.id)) {
          onSaveOutfit({
            ...updated,
            visualizacion: { ...vis, img: null },
          });
        }
        onToast?.('Imagen orientativa generada con Gemini');
      } else {
        const reason = res.fallbackReason || DEFAULT_FREE_IMAGE_NOTE;
        onImageGenerationBlocked?.(reason);
        setVisFallbackNotice(reason);
        setViewMode('flatlay');
      }
    } catch (err) {
      if (!mountedRef.current) return;
      if (isAbortError(err)) {
        setVisError('Generación visual cancelada.');
        return;
      }
      setVisError(
        err instanceof Error
          ? err.message
          : 'No se pudo generar la imagen orientativa con IA.',
      );
    } finally {
      if (visAbortControllerRef.current === controller) {
        visAbortControllerRef.current = null;
      }
      if (mountedRef.current) {
        setVisualizing(false);
      }
    }
  }

  function handleVisualizeClick() {
    if (!currentResolvedOutfit) return;
    setVisError('');
    setVisFallbackNotice('');
    if (!aiAvailable || !imageGenerationAvailable) {
      setVisFallbackNotice(imageGenerationReason || DEFAULT_FREE_IMAGE_NOTE);
      setViewMode('flatlay');
      return;
    }
    if (!aiConsented) {
      onRequestConsent('la generación de imagen orientativa de tu outfit con IA', () => {
        void runOutfitVisualization(true);
      });
      return;
    }
    void runOutfitVisualization();
  }

  async function handleSaveVisualizationChoice() {
    if (!currentResolvedOutfit) return;
    const visToSave: OutfitVisualization =
      currentResolvedOutfit.visualizacion?.mode === 'ai' && viewMode === 'ai'
        ? currentResolvedOutfit.visualizacion
        : {
            mode: 'enhanced',
            img: null,
            nota: 'Tablero flat lay guardado con fotografías originales y paleta de colores.',
            creadoEn: Date.now(),
          };
    if (visToSave.mode === 'ai' && visToSave.img) {
      await saveGarmentImageToDB(
        outfitVisStorageKey(currentResolvedOutfit.id),
        visToSave.img,
        workspaceMode,
      );
      setFavVisMap((prev) => ({
        ...prev,
        [currentResolvedOutfit.id]: visToSave.img!,
      }));
    }
    const updated: Outfit = {
      ...currentResolvedOutfit,
      favorito: true,
      visualizacion: visToSave.mode === 'ai' ? { ...visToSave, img: null } : visToSave,
    };
    setCurrentOutfit({ ...currentResolvedOutfit, favorito: true, visualizacion: visToSave });
    onSaveOutfit(updated);
    onToast?.('Tablero y outfit guardados en favoritos');
  }

  async function handleSaveCurrentFavorite() {
    if (!currentResolvedOutfit) return;
    const existing = outfits.find((o) => o.id === currentResolvedOutfit.id);
    if (existing) {
      onToggleFavorite(existing.id);
    } else {
      const visImg = currentResolvedOutfit.visualizacion?.img;
      if (visImg) {
        await saveGarmentImageToDB(
          outfitVisStorageKey(currentResolvedOutfit.id),
          visImg,
          workspaceMode,
        );
        setFavVisMap((prev) => ({ ...prev, [currentResolvedOutfit.id]: visImg }));
      }
      onSaveOutfit({
        ...currentResolvedOutfit,
        favorito: true,
        visualizacion: currentResolvedOutfit.visualizacion
          ? { ...currentResolvedOutfit.visualizacion, img: null }
          : null,
      });
    }
  }

  async function handleWearOutfit(outfit: Outfit) {
    const check = validateOutfitIdsClient(outfit.itemIds, garments);
    if (!check.valid) {
      setAiError(
        check.error || 'Alguna prenda de este outfit ya no está activa o disponible en tu armario.',
      );
      return;
    }
    const ts = new Date(`${wearDate}T12:00:00`).getTime();
    const validTs = Number.isFinite(ts) ? ts : Date.now();
    const existing = outfits.find((o) => o.id === outfit.id);
    if (!existing) {
      if (outfit.visualizacion?.img) {
        await saveGarmentImageToDB(
          outfitVisStorageKey(outfit.id),
          outfit.visualizacion.img,
          workspaceMode,
        );
      }
      onSaveOutfit({
        ...outfit,
        visualizacion: outfit.visualizacion
          ? { ...outfit.visualizacion, img: null }
          : null,
      });
    }
    onLogOutfitWear(outfit, validTs);
  }

  const currentAiVisUrl =
    currentResolvedOutfit?.visualizacion?.mode === 'ai'
      ? currentResolvedOutfit.visualizacion.img || favVisMap[currentResolvedOutfit.id] || null
      : null;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-[24px] font-extrabold tracking-tight text-[var(--cl-ink)]">
            Generador de outfits
          </h1>
          <p className="text-[13px] text-[var(--cl-mute)]">
            Combinaciones creadas únicamente con tus prendas reales registradas.
          </p>
        </div>

        <button
          type="button"
          onClick={onGoToForgotten}
          className="cl-btn-sec min-h-[38px] rounded-[12px] px-3.5 py-2 text-[12.5px] font-bold"
        >
          Ver prendas olvidadas
        </button>
      </div>

      <div className="cl-card space-y-4 p-4">
        <div>
          <span className="mb-1.5 block text-[12px] font-semibold text-[var(--cl-mute)]">
            Ocasión
          </span>
          <div className="flex flex-wrap gap-2">
            {OCCASIONS.map((occ) => (
              <button
                key={occ}
                type="button"
                aria-pressed={criteria.ocasion === occ}
                onClick={() => setCriteria({ ...criteria, ocasion: occ as OccasionOption })}
                className={`min-h-[36px] rounded-full border px-3.5 py-1.5 text-[12.5px] font-semibold ${
                  criteria.ocasion === occ
                    ? 'border-[var(--cl-blue)] bg-[var(--cl-blue)] text-white'
                    : 'cl-btn-outline'
                }`}
              >
                {occ}
              </button>
            ))}
          </div>
        </div>

        <div>
          <span className="mb-1.5 block text-[12px] font-semibold text-[var(--cl-mute)]">
            Clima
          </span>
          <div className="flex flex-wrap gap-2">
            {WEATHERS.map((w) => (
              <button
                key={w}
                type="button"
                aria-pressed={criteria.clima === w}
                onClick={() => setCriteria({ ...criteria, clima: w as WeatherOption })}
                className={`min-h-[36px] rounded-full border px-3.5 py-1.5 text-[12.5px] font-semibold ${
                  criteria.clima === w
                    ? 'border-[var(--cl-blue)] bg-[var(--cl-blue)] text-white'
                    : 'cl-btn-outline'
                }`}
              >
                {w}
              </button>
            ))}
          </div>
        </div>

        <div>
          <span className="mb-1.5 block text-[12px] font-semibold text-[var(--cl-mute)]">
            Estilo que quiero proyectar
          </span>
          <div className="flex flex-wrap gap-2">
            {styleOptions.map((st) => (
              <button
                key={st}
                type="button"
                aria-pressed={criteria.estilo === st}
                onClick={() => setCriteria({ ...criteria, estilo: st })}
                className={`min-h-[36px] rounded-full border px-3.5 py-1.5 text-[12.5px] font-semibold ${
                  criteria.estilo === st
                    ? 'border-[var(--cl-blue)] bg-[var(--cl-blue)] text-white'
                    : 'cl-btn-outline'
                }`}
              >
                {st}
              </button>
            ))}
          </div>
        </div>

        <div>
          <span className="mb-1.5 block text-[12px] font-semibold text-[var(--cl-mute)]">
            ¿Qué priorizas al vestir hoy?
          </span>
          <div className="flex flex-wrap gap-2">
            {DRESSING_PRIORITIES.map((cm) => (
              <button
                key={cm}
                type="button"
                aria-pressed={criteria.comodidad === cm}
                onClick={() => setCriteria({ ...criteria, comodidad: cm as DressingPriority })}
                className={`min-h-[36px] rounded-full border px-3.5 py-1.5 text-[12.5px] font-semibold ${
                  criteria.comodidad === cm
                    ? 'border-[var(--cl-pur)] bg-[var(--cl-pur)] text-white'
                    : 'cl-btn-outline'
                }`}
              >
                {cm}
              </button>
            ))}
          </div>
        </div>

        {visualSummary?.confirmado && includeProfileInAI && (
          <div className="flex items-center gap-2 rounded-[12px] bg-[var(--cl-soft)] px-3 py-2 text-[12px] text-[var(--cl-ink)]">
            <Sparkles className="h-4 w-4 shrink-0 text-[var(--cl-pur-ink)]" />
            <span>
              Tus <strong>referencias visuales confirmadas</strong> están activas para inspirar las
              combinaciones con tus prendas reales.
            </span>
          </div>
        )}

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label
              htmlFor="out-inc"
              className="mb-1 block text-[12px] font-semibold text-[var(--cl-mute)]"
            >
              Incluir prenda específica (opcional)
            </label>
            <select
              id="out-inc"
              value={criteria.incluirPrendaId}
              onChange={(e) =>
                setCriteria({
                  ...criteria,
                  incluirPrendaId: e.target.value,
                  modoRecuperacion: e.target.value === 'rare' || criteria.modoRecuperacion,
                })
              }
              className="w-full rounded-[12px] border border-[var(--cl-line)] bg-[var(--cl-bg)] px-3 py-2.5 text-[13px]"
            >
              <option value="">Sin preferencia</option>
              <option value="rare">Recuperar prenda poco usada</option>
              {activeGarments.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.nombre} ({getUsesLast30Days(g)} usos en 30 d)
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-end">
            <label className="flex min-h-[42px] w-full cursor-pointer items-center gap-2.5 rounded-[12px] border border-[var(--cl-line)] bg-[var(--cl-bg)] px-3 py-2 text-[12.5px] font-semibold text-[var(--cl-ink)]">
              <input
                type="checkbox"
                checked={criteria.modoRecuperacion}
                onChange={(e) =>
                  setCriteria({ ...criteria, modoRecuperacion: e.target.checked })
                }
                className="h-4 w-4 accent-[var(--cl-pur)]"
              />
              <span>Priorizar prendas poco usadas</span>
            </label>
          </div>
        </div>

        <div className="flex flex-col gap-2 sm:flex-row">
          <button
            type="button"
            disabled={loading}
            onClick={handleGenerateClick}
            className="cl-grad flex min-h-[48px] flex-1 items-center justify-center gap-2 rounded-[14px] px-4 py-3 text-[13.5px] font-bold text-white disabled:opacity-60"
          >
            {loading ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : currentResolvedOutfit ? (
              <RefreshCw className="h-4 w-4" />
            ) : (
              <Sparkles className="h-4 w-4" />
            )}
            <span>
              {loading
                ? 'Generando con Gemini…'
                : currentResolvedOutfit
                  ? 'Generar otra alternativa con IA'
                  : 'Generar outfit con IA (Gemini)'}
            </span>
          </button>

          {loading ? (
            <button
              type="button"
              onClick={() => abortControllerRef.current?.abort()}
              className="flex min-h-[48px] items-center justify-center gap-1.5 rounded-[14px] border border-[var(--cl-bad)]/50 bg-[var(--cl-card)] px-4 py-3 text-[13px] font-bold text-[var(--cl-bad)]"
            >
              <X className="h-4 w-4" />
              <span>Cancelar</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setManualOpen((o) => !o)}
              className="cl-btn-sec flex min-h-[48px] items-center justify-center gap-1.5 rounded-[14px] px-4 py-3 text-[13px] font-bold"
            >
              <Plus className="h-4 w-4" />
              <span>Armar manualmente</span>
            </button>
          )}
        </div>
      </div>

      {manualOpen && (
        <div className="cl-card space-y-3 p-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-[15px] font-bold text-[var(--cl-ink)]">
              Armador manual de outfits (sin IA)
            </h2>
            <div className="flex gap-1.5">
              <button
                type="button"
                onClick={() => setManualMode('separates')}
                className={`rounded-lg px-3 py-1 text-[12px] font-semibold ${
                  manualMode === 'separates'
                    ? 'bg-[var(--cl-blue)] text-white'
                    : 'cl-btn-sec'
                }`}
              >
                Dos piezas
              </button>
              <button
                type="button"
                onClick={() => setManualMode('dress')}
                className={`rounded-lg px-3 py-1 text-[12px] font-semibold ${
                  manualMode === 'dress'
                    ? 'bg-[var(--cl-blue)] text-white'
                    : 'cl-btn-sec'
                }`}
              >
                Vestido
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            {manualMode === 'separates' ? (
              <>
                <select
                  value={mTop}
                  onChange={(e) => setMTop(e.target.value)}
                  aria-label="Prenda superior"
                  className="rounded-[12px] border border-[var(--cl-line)] bg-[var(--cl-bg)] px-3 py-2.5 text-[13px]"
                >
                  <option value="">Elegir superior *</option>
                  {byCategory.Superiores.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.nombre}
                    </option>
                  ))}
                </select>
                <select
                  value={mBottom}
                  onChange={(e) => setMBottom(e.target.value)}
                  aria-label="Prenda inferior"
                  className="rounded-[12px] border border-[var(--cl-line)] bg-[var(--cl-bg)] px-3 py-2.5 text-[13px]"
                >
                  <option value="">Elegir inferior *</option>
                  {byCategory.Inferiores.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.nombre}
                    </option>
                  ))}
                </select>
              </>
            ) : (
              <select
                value={mDress}
                onChange={(e) => setMDress(e.target.value)}
                aria-label="Vestido"
                className="rounded-[12px] border border-[var(--cl-line)] bg-[var(--cl-bg)] px-3 py-2.5 text-[13px] sm:col-span-2"
              >
                <option value="">Elegir vestido *</option>
                {byCategory.Vestidos.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.nombre}
                  </option>
                ))}
              </select>
            )}

            <select
              value={mShoes}
              onChange={(e) => setMShoes(e.target.value)}
              aria-label="Calzado"
              className="rounded-[12px] border border-[var(--cl-line)] bg-[var(--cl-bg)] px-3 py-2.5 text-[13px]"
            >
              <option value="">Elegir calzado *</option>
              {byCategory.Calzado.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.nombre}
                </option>
              ))}
            </select>

            <select
              value={mCoat}
              onChange={(e) => setMCoat(e.target.value)}
              aria-label="Abrigo opcional"
              className="rounded-[12px] border border-[var(--cl-line)] bg-[var(--cl-bg)] px-3 py-2.5 text-[13px]"
            >
              <option value="">Abrigo (opcional)</option>
              {byCategory.Abrigos.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.nombre}
                </option>
              ))}
            </select>

            <select
              value={mAcc}
              onChange={(e) => setMAcc(e.target.value)}
              aria-label="Accesorio opcional"
              className="rounded-[12px] border border-[var(--cl-line)] bg-[var(--cl-bg)] px-3 py-2.5 text-[13px]"
            >
              <option value="">Accesorio (opcional)</option>
              {byCategory.Accesorios.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.nombre}
                </option>
              ))}
            </select>
          </div>

          {manualErr && (
            <p className="text-[12px] font-semibold text-[var(--cl-bad)]">{manualErr}</p>
          )}

          <button
            type="button"
            onClick={handleBuildManual}
            className="cl-grad min-h-[44px] w-full rounded-[14px] px-4 py-2.5 text-[13px] font-bold text-white"
          >
            Mostrar combinación manual
          </button>
        </div>
      )}

      {loading && (
        <LoadingBanner
          title={
            currentResolvedOutfit
              ? 'Buscando otra combinación diferente con Gemini…'
              : 'Generando tu combinación personalizada con Gemini…'
          }
          description="Analizando tus prendas activas disponibles según clima, ocasión, estilo y preferencias sin repetir combinaciones recientes."
          onCancel={() => abortControllerRef.current?.abort()}
        />
      )}

      {!loading && aiError && (
        <div
          role="alert"
          className="cl-card space-y-2 border-[var(--cl-bad)]/40 bg-[var(--cl-bad)]/10 p-4"
        >
          <p className="text-[13.5px] font-bold text-[var(--cl-bad)]">
            No se pudo completar la generación con Gemini
          </p>
          <p className="text-[13px] text-[var(--cl-ink)]">{aiError}</p>
          <div className="flex flex-wrap gap-2 pt-1">
            {aiAvailable && (
              <button
                type="button"
                onClick={handleGenerateClick}
                className="cl-btn-sec flex min-h-[36px] items-center gap-1.5 rounded-[10px] px-3 py-1.5 text-[12px] font-bold"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>Reintentar</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setManualOpen(true)}
              className="cl-btn-outline min-h-[36px] rounded-[10px] px-3 py-1.5 text-[12px] font-semibold"
            >
              Armar manualmente
            </button>
          </div>
        </div>
      )}

      {!loading && limitationMessage && (
        <div
          role="status"
          className="cl-card flex flex-wrap items-center justify-between gap-3 border-[var(--cl-line)] bg-[var(--cl-soft)] p-4"
        >
          <div className="flex min-w-0 flex-1 items-start gap-3">
            <div className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-[var(--cl-card)] text-[var(--cl-pur-ink)] shadow-xs">
              <Info className="h-5 w-5" />
            </div>
            <div className="space-y-0.5">
              <p className="text-[13.5px] font-bold text-[var(--cl-ink)]">
                {limitationKind === 'exhausted'
                  ? 'No hay más combinaciones diferentes para estos criterios'
                  : 'Prendas insuficientes para formar esta combinación'}
              </p>
              <p className="text-[12.5px] text-[var(--cl-mute)]">{limitationMessage}</p>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            {limitationKind === 'exhausted' && (
              <button
                type="button"
                onClick={() => {
                  setSeenByCriteria((prev) => ({ ...prev, [criteriaScopeKey]: [] }));
                  setLimitationMessage('');
                }}
                className="cl-btn-outline min-h-[38px] rounded-[12px] px-3.5 py-1.5 text-[12.5px] font-bold"
              >
                Reiniciar sugerencias
              </button>
            )}
            <button
              type="button"
              onClick={onGoToWardrobe}
              className="cl-btn-sec min-h-[38px] rounded-[12px] px-3.5 py-1.5 text-[12.5px] font-bold"
            >
              Ir a mi armario
            </button>
          </div>
        </div>
      )}

      {currentResolvedOutfit && currentItems.length > 0 && (
        <div
          className={`cl-card space-y-4 p-4 transition-opacity ${
            loading ? 'opacity-75' : 'opacity-100'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-[15px] font-bold text-[var(--cl-ink)]">
                {currentResolvedOutfit.resumenEstilo}
              </p>
              <p className="text-[12px] text-[var(--cl-mute)]">
                {loading
                  ? 'Combinación anterior visible mientras se genera una nueva alternativa'
                  : currentResolvedOutfit.source === 'gemini'
                    ? 'Sugerido por Gemini · IDs verificados'
                    : 'Armado manualmente'}
              </p>
            </div>

            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                aria-pressed={viewMode === 'flatlay'}
                onClick={() => setViewMode('flatlay')}
                className={`flex min-h-[36px] items-center gap-1.5 rounded-[10px] px-3 py-1 text-[12px] font-semibold whitespace-nowrap ${
                  viewMode === 'flatlay'
                    ? 'bg-[var(--cl-blue)] text-white'
                    : 'cl-btn-outline'
                }`}
              >
                <LayoutGrid className="h-3.5 w-3.5" />
                <span>Tablero flat lay</span>
              </button>
              <button
                type="button"
                aria-pressed={viewMode === 'layered'}
                onClick={() => setViewMode('layered')}
                className={`flex min-h-[36px] items-center gap-1.5 rounded-[10px] px-3 py-1 text-[12px] font-semibold whitespace-nowrap ${
                  viewMode === 'layered'
                    ? 'bg-[var(--cl-blue)] text-white'
                    : 'cl-btn-outline'
                }`}
              >
                <Layers className="h-3.5 w-3.5" />
                <span>Por capas</span>
              </button>
              <button
                type="button"
                aria-pressed={viewMode === 'grid'}
                onClick={() => setViewMode('grid')}
                className={`flex min-h-[36px] items-center gap-1.5 rounded-[10px] px-3 py-1 text-[12px] font-semibold whitespace-nowrap ${
                  viewMode === 'grid'
                    ? 'bg-[var(--cl-blue)] text-white'
                    : 'cl-btn-outline'
                }`}
              >
                <ImageIcon className="h-3.5 w-3.5" />
                <span>Cuadrícula</span>
              </button>
              {currentAiVisUrl && (
                <button
                  type="button"
                  aria-pressed={viewMode === 'ai'}
                  onClick={() => setViewMode('ai')}
                  className={`flex min-h-[36px] items-center gap-1.5 rounded-[10px] px-3 py-1 text-[12px] font-semibold whitespace-nowrap ${
                    viewMode === 'ai'
                      ? 'bg-[var(--cl-pur)] text-white'
                      : 'cl-btn-outline'
                  }`}
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>Imagen generada (IA)</span>
                </button>
              )}
            </div>
          </div>

          {viewMode === 'ai' && currentAiVisUrl ? (
            <div className="space-y-2 rounded-[16px] border border-[var(--cl-pur)]/35 bg-[var(--cl-soft)]/50 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-[12px] font-bold text-[var(--cl-pur-ink)]">
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>Imagen generada mediante IA (referencia ilustrativa)</span>
                </span>
                <button
                  type="button"
                  onClick={() => setViewMode('flatlay')}
                  className="text-[12px] font-bold text-[var(--cl-blue-ink)] hover:underline"
                >
                  Ver fotografías reales →
                </button>
              </div>
              <div className="cl-pic overflow-hidden rounded-[14px] border border-[var(--cl-line)] p-2">
                <img
                  src={currentAiVisUrl}
                  alt={`Imagen generada por IA: ${currentResolvedOutfit.resumenEstilo}`}
                  className="mx-auto max-h-[420px] w-full object-contain"
                />
              </div>
              <div className="flex items-start gap-2 rounded-[12px] bg-[var(--cl-card)] px-3 py-2 text-[12px] text-[var(--cl-mute)]">
                <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--cl-pur-ink)]" />
                <span>{currentResolvedOutfit.visualizacion?.nota || VISUALIZATION_DISCLAIMER}</span>
              </div>
            </div>
          ) : (
            <OutfitCollage
              items={currentItems}
              mode={viewMode === 'layered' ? 'layered' : viewMode === 'grid' ? 'grid' : 'flatlay'}
              customColors={profile.coloresPersonalizados}
              subtitle={`${currentResolvedOutfit.criterios.ocasion} · ${currentResolvedOutfit.criterios.clima}`}
            />
          )}

          {visualizing && (
            <LoadingBanner
              compact
              title="Generando imagen orientativa con Gemini…"
              description="Combinando las prendas seleccionadas a partir de tus fotografías y atributos reales."
              onCancel={() => visAbortControllerRef.current?.abort()}
            />
          )}

          {visFallbackNotice && (
            <div className="flex items-start gap-2.5 rounded-[12px] border border-[var(--cl-line)] bg-[var(--cl-soft)] p-3 text-[12.5px] text-[var(--cl-ink)]">
              <Info className="mt-0.5 h-4 w-4 shrink-0 text-[var(--cl-pur-ink)]" />
              <span>{visFallbackNotice}</span>
            </div>
          )}

          {visError && (
            <div className="rounded-[12px] border border-[var(--cl-bad)]/40 bg-[var(--cl-bad)]/10 p-3 text-[12.5px] text-[var(--cl-bad)]">
              {visError}
            </div>
          )}

          {!imageGenerationAvailable && (
            <div className="flex items-start gap-2.5 rounded-[14px] border border-[var(--cl-line)] bg-[var(--cl-bg)] p-3 text-[12.5px] text-[var(--cl-ink)]">
              <Camera className="mt-0.5 h-4 w-4 shrink-0 text-[var(--cl-blue-ink)]" />
              <div className="space-y-0.5">
                <p className="font-bold text-[var(--cl-ink)]">
                  Visualización con tus fotografías originales (sin costo adicional)
                </p>
                <p className="text-[12px] leading-relaxed text-[var(--cl-mute)]">
                  {imageGenerationReason || DEFAULT_FREE_IMAGE_NOTE}
                </p>
              </div>
            </div>
          )}

          <div className="flex flex-wrap gap-2">
            {imageGenerationAvailable && (
              <button
                type="button"
                disabled={visualizing || loading}
                onClick={handleVisualizeClick}
                className="cl-btn-sec flex min-h-[40px] items-center gap-1.5 rounded-[12px] px-3.5 py-1.5 text-[12.5px] font-bold disabled:opacity-60"
              >
                {visualizing ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5 text-[var(--cl-pur-ink)]" />
                )}
                <span>
                  {visualizing
                    ? 'Generando imagen IA…'
                    : currentAiVisUrl
                      ? 'Regenerar imagen con IA'
                      : 'Generar imagen orientativa con IA'}
                </span>
              </button>
            )}

            <button
              type="button"
              disabled={loading}
              onClick={() => void handleSaveVisualizationChoice()}
              className="cl-btn-outline flex min-h-[40px] items-center gap-1.5 rounded-[12px] px-3.5 py-1.5 text-[12.5px] font-semibold"
            >
              <Heart className="h-3.5 w-3.5 text-[var(--cl-pur-ink)]" />
              <span>Guardar tablero en favoritos</span>
            </button>
          </div>

          <div>
            <h3 className="mb-1.5 text-[14px] font-bold text-[var(--cl-ink)]">
              Por qué funciona esta combinación
            </h3>
            <ul className="list-disc space-y-1 pl-5 text-[13px] text-[var(--cl-ink)]">
              {currentResolvedOutfit.explicacion.map((line, i) => (
                <li key={i}>{line}</li>
              ))}
            </ul>
          </div>

          <div className="flex flex-wrap items-center gap-2 border-t border-[var(--cl-line)] pt-3">
            <button
              type="button"
              disabled={loading}
              onClick={() => void handleSaveCurrentFavorite()}
              className={`flex min-h-[40px] items-center gap-1.5 rounded-[12px] px-3.5 py-2 text-[12.5px] font-bold disabled:opacity-60 ${
                currentResolvedOutfit.favorito
                  ? 'bg-[var(--cl-pur)] text-white'
                  : 'cl-btn-sec'
              }`}
            >
              <Heart className="h-4 w-4" />
              <span>
                {currentResolvedOutfit.favorito ? 'Guardado en favoritos' : 'Guardar favorito'}
              </span>
            </button>

            <div className="flex flex-wrap items-center gap-2">
              <input
                type="date"
                value={wearDate}
                onChange={(e) => setWearDate(e.target.value)}
                aria-label="Fecha de uso del outfit"
                className="min-h-[40px] rounded-[12px] border border-[var(--cl-line)] bg-[var(--cl-bg)] px-2.5 py-1.5 text-[12.5px]"
              />
              <button
                type="button"
                disabled={loading}
                onClick={() => void handleWearOutfit(currentResolvedOutfit)}
                className="cl-grad flex min-h-[40px] items-center gap-1.5 rounded-[12px] px-3.5 py-2 text-[12.5px] font-bold text-white disabled:opacity-60"
              >
                <Check className="h-4 w-4" />
                <span>Registrar uso</span>
              </button>
            </div>
          </div>
        </div>
      )}

      <section className="space-y-3">
        <h2 className="text-[16px] font-bold text-[var(--cl-ink)]">
          Outfits favoritos ({favoriteOutfits.length})
        </h2>

        {favoriteOutfits.length === 0 ? (
          <div className="cl-card p-5 text-center text-[13px] text-[var(--cl-mute)]">
            Aún no guardas favoritos. Guardar un outfit te permite consultarlo después; solo suma
            usos cuando confirmas «Registrar uso».
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {favoriteOutfits.map((fav) => {
              const items = fav.itemIds
                .map((id) => activeMap.get(id))
                .filter((g): g is Garment => Boolean(g));
              const savedAiImg = fav.visualizacion?.img || favVisMap[fav.id] || null;
              const favMode =
                favModeMap[fav.id] ||
                (savedAiImg ? 'ai' : 'flatlay');

              return (
                <div key={fav.id} className="cl-card space-y-3 p-4">
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        setFavModeMap((prev) => ({ ...prev, [fav.id]: 'flatlay' }))
                      }
                      className={`rounded-[8px] px-2.5 py-1 text-[11.5px] font-semibold ${
                        favMode === 'flatlay'
                          ? 'bg-[var(--cl-blue)] text-white'
                          : 'cl-btn-outline'
                      }`}
                    >
                      Tablero flat lay
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setFavModeMap((prev) => ({ ...prev, [fav.id]: 'layered' }))
                      }
                      className={`rounded-[8px] px-2.5 py-1 text-[11.5px] font-semibold ${
                        favMode === 'layered'
                          ? 'bg-[var(--cl-blue)] text-white'
                          : 'cl-btn-outline'
                      }`}
                    >
                      Por capas
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setFavModeMap((prev) => ({ ...prev, [fav.id]: 'grid' }))
                      }
                      className={`rounded-[8px] px-2.5 py-1 text-[11.5px] font-semibold ${
                        favMode === 'grid'
                          ? 'bg-[var(--cl-blue)] text-white'
                          : 'cl-btn-outline'
                      }`}
                    >
                      Cuadrícula
                    </button>
                    {savedAiImg && (
                      <button
                        type="button"
                        onClick={() =>
                          setFavModeMap((prev) => ({ ...prev, [fav.id]: 'ai' }))
                        }
                        className={`rounded-[8px] px-2.5 py-1 text-[11.5px] font-semibold ${
                          favMode === 'ai'
                            ? 'bg-[var(--cl-pur)] text-white'
                            : 'cl-btn-outline'
                        }`}
                      >
                        Imagen IA
                      </button>
                    )}
                  </div>

                  {favMode === 'ai' && savedAiImg ? (
                    <div className="space-y-1.5 rounded-[14px] border border-[var(--cl-pur)]/35 bg-[var(--cl-soft)]/50 p-2.5">
                      <p className="text-[11.5px] font-bold text-[var(--cl-pur-ink)]">
                        Imagen generada mediante IA (referencia ilustrativa)
                      </p>
                      <div className="cl-pic overflow-hidden rounded-[12px] border border-[var(--cl-line)] p-2">
                        <img
                          src={savedAiImg}
                          alt={fav.resumenEstilo || fav.criterios.ocasion}
                          loading="lazy"
                          className="mx-auto max-h-[300px] w-full object-contain"
                        />
                      </div>
                      <p className="text-[11px] text-[var(--cl-mute)]">
                        {fav.visualizacion?.nota || VISUALIZATION_DISCLAIMER}
                      </p>
                    </div>
                  ) : (
                    <OutfitCollage
                      items={items}
                      mode={favMode === 'layered' ? 'layered' : favMode === 'grid' ? 'grid' : 'flatlay'}
                      compact={favMode === 'flatlay'}
                      customColors={profile.coloresPersonalizados}
                      subtitle={fav.criterios.ocasion}
                    />
                  )}

                  <div>
                    <p className="text-[13.5px] font-bold text-[var(--cl-ink)]">
                      {fav.resumenEstilo || fav.criterios.ocasion}
                    </p>
                    <p className="text-[12px] text-[var(--cl-mute)] tabular-nums">
                      {fav.criterios.ocasion} · {fav.criterios.estilo} · Usado {fav.usadoEn.length}{' '}
                      {fav.usadoEn.length === 1 ? 'vez' : 'veces'}
                      {fav.usadoEn.length > 0
                        ? ` (último: ${formatShortDate(Math.max(...fav.usadoEn))})`
                        : ''}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => onLogOutfitWear(fav, Date.now())}
                      className="cl-grad flex min-h-[38px] items-center gap-1.5 rounded-[12px] px-3.5 py-1.5 text-[12.5px] font-bold text-white"
                    >
                      <Check className="h-3.5 w-3.5" />
                      <span>Lo usé hoy</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteOutfit(fav.id)}
                      className="cl-btn-sec flex min-h-[38px] items-center gap-1 rounded-[12px] px-3 py-1.5 text-[12.5px] font-bold"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>Quitar</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}

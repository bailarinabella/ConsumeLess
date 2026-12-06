import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import {
  Archive,
  ArchiveRestore,
  Camera,
  Check,
  Edit3,
  ImagePlus,
  Info,
  Loader2,
  RefreshCw,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import {
  COLOR_SWATCHES,
  FIT_OPTIONS,
  GARMENT_CATEGORIES,
  OCCASIONS,
  SEASONS,
  STYLES,
  getGarmentStatus,
  type CustomColorItem,
  type FitOption,
  type Garment,
  type GarmentCategory,
  type OccasionOption,
  type SeasonOption,
} from '../../types/domain';
import { loadGarmentImageFromDB, type WorkspaceMode } from '../../db/indexedDb';
import { analyzeGarmentPhotoWithAI, isAbortError } from '../../services/aiClient';
import {
  prepareGarmentPhoto,
  resolveImageAsDataUrl,
  type PreparedGarmentPhoto,
} from '../../utils/image';
import { formatShortDate } from '../../utils/format';
import { CameraCaptureModal } from '../ui/CameraCaptureModal';
import { GarmentThumbnail } from '../ui/GarmentThumbnail';
import { LoadingBanner } from '../ui/LoadingBanner';
import { ModalShell } from '../ui/ModalShell';

interface GarmentFormModalProps {
  existing: Garment | null;
  workspaceMode?: WorkspaceMode;
  customStyles?: string[];
  customColors?: CustomColorItem[];
  aiAvailable: boolean;
  aiConsented: boolean;
  onRequestConsent: (reason: string, onGranted: () => void) => void;
  onSave: (garment: Garment, isEdit: boolean) => void;
  onDelete: (id: string) => void;
  onLogWear: (id: string) => void;
  onUndoLastWear: (id: string) => void;
  onClose: () => void;
  onToast: (msg: string) => void;
}

const COLOR_LIST = Object.keys(COLOR_SWATCHES);

function createEmptyDraft(): Garment {
  return {
    id: `g-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    domainCategory: 'ropa',
    nombre: '',
    categoria: '',
    tipoPrenda: '',
    color: '',
    colores: [],
    estampado: '',
    estilo: '',
    ajuste: '',
    temporadas: [],
    ocasiones: [],
    comodidad: null,
    material: '',
    talla: '',
    marca: '',
    precio: null,
    fechaAdquisicion: '',
    notas: '',
    img: null,
    thumb: null,
    imgHash: null,
    archivada: false,
    creadaEn: Date.now(),
    log: [],
    aiAnalyzed: false,
  };
}

export function GarmentFormModal({
  existing,
  workspaceMode = 'real',
  customStyles = [],
  customColors = [],
  aiAvailable,
  aiConsented,
  onRequestConsent,
  onSave,
  onDelete,
  onLogWear,
  onUndoLastWear,
  onClose,
  onToast,
}: GarmentFormModalProps) {
  const isEdit = Boolean(existing);
  const [step, setStep] = useState<'pick' | 'analyzing' | 'review'>(existing ? 'review' : 'pick');
  const [draft, setDraft] = useState<Garment>(() =>
    existing
      ? {
          ...existing,
          colores: [...existing.colores],
          temporadas: [...existing.temporadas],
          ocasiones: [...existing.ocasiones],
          log: [...existing.log],
        }
      : createEmptyDraft(),
  );
  const [precioInput, setPrecioInput] = useState<string>(
    existing?.precio != null ? String(existing.precio) : '',
  );
  const [optimizingPhoto, setOptimizingPhoto] = useState(false);
  const [loadingStoredPhoto, setLoadingStoredPhoto] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [aiObservation, setAiObservation] = useState<string>('');
  const [aiError, setAiError] = useState<string>('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [cameraOpen, setCameraOpen] = useState(false);

  const abortControllerRef = useRef<AbortController | null>(null);
  const analyzedHashRef = useRef<string | null>(
    existing?.aiAnalyzed ? (existing.imgHash ?? null) : null,
  );
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      abortControllerRef.current?.abort();
      abortControllerRef.current = null;
    };
  }, []);

  // Cargar imagen completa bajo demanda únicamente mientras el modal está abierto
  useEffect(() => {
    if (!existing?.id || existing.img) return;
    let active = true;
    setLoadingStoredPhoto(true);
    loadGarmentImageFromDB(existing.id, workspaceMode)
      .then((fullImg) => {
        if (active && fullImg) {
          setDraft((prev) => (prev.img ? prev : { ...prev, img: fullImg }));
        }
      })
      .finally(() => {
        if (active) setLoadingStoredPhoto(false);
      });
    return () => {
      active = false;
    };
  }, [existing?.id, existing?.img, workspaceMode]);

  // Contador visual no bloqueante durante el análisis con Gemini
  useEffect(() => {
    if (step !== 'analyzing') {
      setElapsedSec(0);
      return;
    }
    const id = window.setInterval(() => {
      setElapsedSec((s) => s + 1);
    }, 1000);
    return () => window.clearInterval(id);
  }, [step]);

  function handleSafeClose() {
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    onClose();
  }

  function handleCancelAnalysisToManual() {
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    setAiError('');
    setStep('review');
    onToast('Análisis cancelado. Conservamos tu fotografía para completar manualmente.');
  }

  async function runImageAnalysis(
    cleanDataUrl: string,
    imageHash?: string | null,
    consentedOverride?: boolean,
    forceRefresh = false,
  ) {
    if (
      !forceRefresh &&
      imageHash &&
      analyzedHashRef.current === imageHash &&
      draft.aiAnalyzed
    ) {
      setAiError('');
      setStep('review');
      return;
    }

    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;

    setAiError('');
    setStep('analyzing');

    try {
      const resolvedDataUrl = await resolveImageAsDataUrl(cleanDataUrl);
      if (!resolvedDataUrl) {
        throw new Error('No se pudo preparar la imagen seleccionada para enviarla a Gemini.');
      }
      const { result, fromCache, hash } = await analyzeGarmentPhotoWithAI(
        resolvedDataUrl,
        consentedOverride ?? true,
        {
          signal: controller.signal,
          imageHash,
          forceRefresh,
        },
      );
      if (!mountedRef.current || controller.signal.aborted) return;

      analyzedHashRef.current = hash;
      setDraft((prev) => ({
        ...prev,
        img: resolvedDataUrl,
        imgHash: hash,
        nombre: result.nombreSugerido || prev.nombre,
        categoria: result.categoria,
        tipoPrenda: result.tipoPrenda,
        color: result.colorPrincipal,
        colores: result.colores,
        estampado: result.estampado,
        estilo: result.estilo,
        ajuste: result.ajusteAparente,
        temporadas: result.temporadas,
        ocasiones: result.ocasiones,
        comodidad: result.comodidadEstimada,
        aiAnalyzed: true,
      }));
      setAiObservation(
        fromCache
          ? `${result.observacionesVisuales} (Resultado recuperado sin repetir consulta a la API).`
          : result.observacionesVisuales,
      );
      setStep('review');
    } catch (err) {
      if (!mountedRef.current) return;
      if (isAbortError(err)) {
        setStep('review');
        return;
      }
      const message =
        err instanceof Error
          ? err.message
          : 'No fue posible analizar la imagen con Gemini.';
      setAiError(message);
      setStep('review');
    } finally {
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
      }
    }
  }

  async function processPreparedPhoto(prepared: PreparedGarmentPhoto, skipAI = false) {
    const isSameHash = Boolean(prepared.hash && draft.imgHash === prepared.hash);
    setDraft((prev) => ({
      ...prev,
      img: prepared.dataUrl,
      thumb: prepared.thumbDataUrl,
      imgHash: prepared.hash,
      aiAnalyzed: isSameHash ? prev.aiAnalyzed : false,
    }));

    if (skipAI || !aiAvailable) {
      if (!aiAvailable && !skipAI) {
        setAiError(
          'La IA (Gemini) no está disponible en el servidor en este momento. Conservamos tu foto para que completes la ficha manualmente.',
        );
      }
      setStep('review');
      return;
    }

    if (isSameHash && draft.aiAnalyzed) {
      setAiError('');
      setStep('review');
      return;
    }

    if (!aiConsented) {
      onRequestConsent('el análisis visual de tu prenda', () => {
        void runImageAnalysis(prepared.dataUrl, prepared.hash, true);
      });
      setStep('review');
      return;
    }

    await runImageAnalysis(prepared.dataUrl, prepared.hash);
  }

  async function handleFileChange(e: ChangeEvent<HTMLInputElement>, skipAI = false) {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrors({});
    setAiError('');
    setOptimizingPhoto(true);
    try {
      const prepared = await prepareGarmentPhoto(file);
      if (!mountedRef.current) return;
      await processPreparedPhoto(prepared, skipAI);
    } catch (err) {
      if (!mountedRef.current) return;
      setErrors({
        photo: err instanceof Error ? err.message : 'No se pudo procesar la imagen.',
      });
    } finally {
      if (mountedRef.current) {
        setOptimizingPhoto(false);
      }
      e.target.value = '';
    }
  }

  function toggleSeason(season: SeasonOption) {
    setDraft((prev) => {
      const exists = prev.temporadas.includes(season);
      return {
        ...prev,
        temporadas: exists
          ? prev.temporadas.filter((s) => s !== season)
          : [...prev.temporadas, season],
      };
    });
  }

  function toggleOccasion(occ: OccasionOption) {
    setDraft((prev) => {
      const exists = prev.ocasiones.includes(occ);
      return {
        ...prev,
        ocasiones: exists
          ? prev.ocasiones.filter((o) => o !== occ)
          : [...prev.ocasiones, occ],
      };
    });
  }

  function handleSaveSubmit() {
    const nextErrors: Record<string, string> = {};
    const nombre = draft.nombre.trim();
    if (!nombre) {
      nextErrors.nombre = 'Escribe un nombre para identificar la prenda.';
    }

    let precioNum: number | null = null;
    if (precioInput.trim() !== '') {
      const n = Number(precioInput);
      if (!Number.isFinite(n) || n < 0) {
        nextErrors.precio = 'El precio debe ser un número igual o mayor a 0, o déjalo vacío.';
      } else {
        precioNum = n;
      }
    }

    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      return;
    }

    const colorMain = draft.color;
    const colores = colorMain
      ? draft.colores.includes(colorMain)
        ? draft.colores
        : [colorMain, ...draft.colores]
      : draft.colores.filter(Boolean);

    onSave(
      {
        ...draft,
        nombre,
        tipoPrenda: draft.tipoPrenda.trim(),
        estampado: draft.estampado.trim(),
        material: draft.material.trim(),
        talla: draft.talla.trim(),
        marca: draft.marca.trim(),
        notas: draft.notas.trim(),
        color: colorMain,
        colores,
        precio: precioNum,
        log: existing ? [...existing.log] : [...draft.log],
      },
      isEdit,
    );
  }

  if (cameraOpen) {
    return (
      <CameraCaptureModal
        onCapture={(prepared) => {
          setCameraOpen(false);
          void processPreparedPhoto(prepared, step === 'review');
        }}
        onClose={() => setCameraOpen(false)}
      />
    );
  }

  const activePhotoForAI = draft.img || draft.thumb || null;

  return (
    <ModalShell
      title={
        step === 'pick'
          ? 'Agregar prenda'
          : step === 'analyzing'
            ? 'Analizando fotografía'
            : isEdit
              ? 'Editar prenda'
              : 'Confirmar ficha de prenda'
      }
      onClose={handleSafeClose}
    >
      {step === 'pick' && (
        <div className="space-y-3">
          <p className="text-[13px] text-[var(--cl-mute)]">
            Sube una fotografía para identificar sus atributos observables con IA (Gemini), o
            regístrala manualmente.
          </p>

          {!aiAvailable && (
            <div className="flex items-start gap-2.5 rounded-[14px] bg-[var(--cl-soft)] p-3 text-[12.5px] text-[var(--cl-ink)]">
              <Info className="mt-0.5 h-4 w-4 shrink-0 text-[var(--cl-pur-ink)]" />
              <span>
                El reconocimiento automático con Gemini no está disponible en este entorno. Puedes
                subir fotografías y completar los datos manualmente.
              </span>
            </div>
          )}

          {optimizingPhoto && (
            <LoadingBanner
              compact
              title="Optimizando fotografía…"
              description="Ajustando resolución y eliminando metadatos EXIF antes de analizar."
            />
          )}

          <label
            className={`cl-grad flex min-h-[48px] w-full cursor-pointer items-center justify-center gap-2 rounded-[14px] px-4 py-3 text-[13.5px] font-bold text-white transition-opacity ${
              optimizingPhoto ? 'pointer-events-none opacity-75' : 'hover:opacity-95'
            }`}
          >
            {optimizingPhoto ? (
              <Loader2 className="h-5 w-5 animate-spin" />
            ) : (
              <ImagePlus className="h-5 w-5" />
            )}
            <span>
              {optimizingPhoto
                ? 'Optimizando imagen…'
                : aiAvailable
                  ? 'Subir foto y analizar con IA'
                  : 'Subir fotografía'}
            </span>
            <input
              type="file"
              accept="image/*"
              disabled={optimizingPhoto}
              className="hidden"
              onChange={(e) => void handleFileChange(e, false)}
            />
          </label>

          <button
            type="button"
            disabled={optimizingPhoto}
            onClick={() => setCameraOpen(true)}
            className="cl-btn-outline flex min-h-[44px] w-full items-center justify-center gap-2 rounded-[14px] px-4 py-2.5 text-[13.5px] font-bold disabled:opacity-60"
          >
            <Camera className="h-5 w-5 text-[var(--cl-blue-ink)]" />
            <span>Tomar foto con cámara</span>
          </button>

          <button
            type="button"
            disabled={optimizingPhoto}
            onClick={() => setStep('review')}
            className="cl-btn-sec flex min-h-[44px] w-full items-center justify-center gap-2 rounded-[14px] px-4 py-2.5 text-[13.5px] font-bold disabled:opacity-60"
          >
            <Edit3 className="h-4 w-4" />
            <span>Registro manual</span>
          </button>

          {errors.photo && <p className="text-[12px] font-semibold text-[var(--cl-bad)]">{errors.photo}</p>}
        </div>
      )}

      {step === 'analyzing' && (
        <div className="flex flex-col items-center gap-3.5 py-8 text-center">
          {(draft.thumb || draft.img) && (
            <GarmentThumbnail
              nombre={draft.nombre || 'Prenda seleccionada'}
              categoria={draft.categoria}
              color={draft.color}
              thumb={draft.thumb}
              img={draft.img}
              fit="contain"
              className="h-28 w-28 rounded-[16px] shadow-sm"
            />
          )}
          <div className="cl-grad grid h-11 w-11 place-items-center rounded-full text-white shadow-sm">
            <Loader2 className="h-5 w-5 animate-spin" />
          </div>
          <p className="text-[14px] font-semibold text-[var(--cl-ink)]">
            Analizando fotografía con Gemini…{' '}
            {elapsedSec > 0 && (
              <span className="text-[12.5px] font-normal text-[var(--cl-mute)] tabular-nums">
                ({elapsedSec} s)
              </span>
            )}
          </p>
          <p className="max-w-xs text-[12.5px] text-[var(--cl-mute)]">
            Identificando categoría, tipo, colores, estampado, estilo y ocasiones visibles sin
            inventar datos faltantes.
          </p>
          <div className="flex flex-wrap justify-center gap-2 pt-2">
            <button
              type="button"
              onClick={handleCancelAnalysisToManual}
              className="cl-btn-sec flex min-h-[42px] items-center gap-1.5 rounded-[12px] px-4 py-2 text-[12.5px] font-bold"
            >
              <X className="h-4 w-4" />
              <span>Cancelar y completar manualmente</span>
            </button>
          </div>
        </div>
      )}

      {step === 'review' && (
        <div className="space-y-3.5">
          {draft.aiAnalyzed && !aiError && (
            <div className="flex items-start gap-2.5 rounded-[14px] bg-[var(--cl-soft)] p-3 text-[12.5px] text-[var(--cl-ink)]">
              <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-[var(--cl-pur-ink)]" />
              <div>
                <p className="font-semibold">
                  Atributos sugeridos por Gemini. Revísalos antes de guardar.
                </p>
                {aiObservation && <p className="mt-0.5 text-[var(--cl-mute)]">{aiObservation}</p>}
              </div>
            </div>
          )}

          {(optimizingPhoto || loadingStoredPhoto) && (
            <LoadingBanner
              compact
              title={
                optimizingPhoto
                  ? 'Optimizando fotografía seleccionada…'
                  : 'Recuperando fotografía original…'
              }
              description={
                optimizingPhoto
                  ? 'Preparando miniatura y copia optimizada para tu armario.'
                  : 'Cargando imagen completa desde el almacenamiento local.'
              }
            />
          )}

          {aiError && (
            <div className="space-y-2 rounded-[14px] border border-[var(--cl-bad)]/40 bg-[var(--cl-bad)]/10 p-3 text-[12.5px] text-[var(--cl-ink)]">
              <p className="font-semibold text-[var(--cl-bad)]">No se pudo completar el análisis con IA</p>
              <p className="text-[var(--cl-mute)]">{aiError}</p>
              <div className="flex flex-wrap gap-2 pt-1">
                {activePhotoForAI && aiAvailable && (
                  <button
                    type="button"
                    disabled={loadingStoredPhoto}
                    onClick={() => {
                      const imgToUse = draft.img || draft.thumb;
                      if (!imgToUse) return;
                      if (!aiConsented) {
                        onRequestConsent('el análisis visual de tu prenda', () => {
                          void runImageAnalysis(imgToUse, draft.imgHash, true, true);
                        });
                      } else {
                        void runImageAnalysis(imgToUse, draft.imgHash, undefined, true);
                      }
                    }}
                    className="cl-btn-sec flex min-h-[36px] items-center gap-1.5 rounded-[10px] px-3 py-1.5 text-[12px] font-bold disabled:opacity-60"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    <span>Reintentar con IA</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setAiError('')}
                  className="cl-btn-outline min-h-[36px] rounded-[10px] px-3 py-1.5 text-[12px] font-semibold"
                >
                  Seguir llenado manual
                </button>
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-3">
            <GarmentThumbnail
              nombre={draft.nombre || draft.tipoPrenda}
              categoria={draft.categoria}
              color={draft.color}
              thumb={draft.thumb}
              img={draft.img}
              fit="contain"
              className="h-[88px] w-[88px] shrink-0 rounded-[14px]"
            />
            <div className="flex flex-wrap gap-2">
              <label
                className={`cl-btn-sec flex min-h-[40px] cursor-pointer items-center gap-1.5 rounded-[12px] px-3 py-2 text-[12.5px] font-bold ${
                  optimizingPhoto ? 'pointer-events-none opacity-70' : ''
                }`}
              >
                {optimizingPhoto ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <ImagePlus className="h-4 w-4" />
                )}
                <span>
                  {optimizingPhoto
                    ? 'Optimizando…'
                    : draft.thumb || draft.img
                      ? 'Cambiar foto'
                      : 'Agregar foto'}
                </span>
                <input
                  type="file"
                  accept="image/*"
                  disabled={optimizingPhoto}
                  className="hidden"
                  onChange={(e) => void handleFileChange(e, Boolean(draft.thumb || draft.img))}
                />
              </label>
              {activePhotoForAI && aiAvailable && (
                <button
                  type="button"
                  disabled={loadingStoredPhoto || optimizingPhoto}
                  onClick={() => {
                    const imgToUse = draft.img || draft.thumb;
                    if (!imgToUse) return;
                    const force = Boolean(draft.aiAnalyzed);
                    if (!aiConsented) {
                      onRequestConsent('el análisis visual de tu prenda', () => {
                        void runImageAnalysis(imgToUse, draft.imgHash, true, force);
                      });
                    } else {
                      void runImageAnalysis(imgToUse, draft.imgHash, undefined, force);
                    }
                  }}
                  className="cl-btn-outline flex min-h-[40px] items-center gap-1.5 rounded-[12px] px-3 py-2 text-[12.5px] font-semibold disabled:opacity-60"
                >
                  {loadingStoredPhoto ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--cl-pur-ink)]" />
                  ) : (
                    <Sparkles className="h-3.5 w-3.5 text-[var(--cl-pur-ink)]" />
                  )}
                  <span>
                    {loadingStoredPhoto
                      ? 'Cargando foto…'
                      : draft.aiAnalyzed
                        ? 'Volver a analizar con IA'
                        : 'Analizar con IA'}
                  </span>
                </button>
              )}
            </div>
          </div>
          {errors.photo && <p className="text-[12px] font-semibold text-[var(--cl-bad)]">{errors.photo}</p>}

          <div>
            <label htmlFor="g-nombre" className="mb-1 block text-[12px] font-semibold text-[var(--cl-mute)]">
              Nombre *
            </label>
            <input
              id="g-nombre"
              type="text"
              maxLength={60}
              value={draft.nombre}
              onChange={(e) => setDraft({ ...draft, nombre: e.target.value })}
              placeholder="Ej. Camisa azul de lino"
              className="w-full rounded-[12px] border border-[var(--cl-line)] bg-[var(--cl-card)] px-3 py-2.5 text-[13.5px]"
            />
            {errors.nombre && (
              <p className="mt-1 text-[12px] font-semibold text-[var(--cl-bad)]">{errors.nombre}</p>
            )}
          </div>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <div>
              <label htmlFor="g-cat" className="mb-1 block text-[12px] font-semibold text-[var(--cl-mute)]">
                Categoría
              </label>
              <select
                id="g-cat"
                value={draft.categoria}
                onChange={(e) =>
                  setDraft({ ...draft, categoria: e.target.value as GarmentCategory | '' })
                }
                className="w-full rounded-[12px] border border-[var(--cl-line)] bg-[var(--cl-card)] px-3 py-2.5 text-[13.5px]"
              >
                <option value="">Desconocida / Sin identificar</option>
                {GARMENT_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
              {draft.categoria === '' && (
                <p className="mt-1 text-[11px] text-[var(--cl-mute)]">
                  Puedes guardarla así; elige una categoría si deseas incluirla en outfits automáticos.
                </p>
              )}
            </div>

            <div>
              <label htmlFor="g-tipo" className="mb-1 block text-[12px] font-semibold text-[var(--cl-mute)]">
                Tipo de prenda
              </label>
              <input
                id="g-tipo"
                type="text"
                maxLength={45}
                value={draft.tipoPrenda}
                onChange={(e) => setDraft({ ...draft, tipoPrenda: e.target.value })}
                placeholder="Ej. Playera, Jeans, Blazer"
                className="w-full rounded-[12px] border border-[var(--cl-line)] bg-[var(--cl-card)] px-3 py-2.5 text-[13.5px]"
              />
            </div>

            <div>
              <label htmlFor="g-col" className="mb-1 block text-[12px] font-semibold text-[var(--cl-mute)]">
                Color principal
              </label>
              <select
                id="g-col"
                value={draft.color}
                onChange={(e) => {
                  const col = e.target.value;
                  setDraft({
                    ...draft,
                    color: col,
                    colores: col
                      ? [col, ...draft.colores.filter((c) => c !== col)]
                      : draft.colores.filter(Boolean),
                  });
                }}
                className="w-full rounded-[12px] border border-[var(--cl-line)] bg-[var(--cl-card)] px-3 py-2.5 text-[13.5px]"
              >
                <option value="">Desconocido / Sin identificar</option>
                {Array.from(
                  new Set([
                    ...COLOR_LIST,
                    ...customColors.map((c) => c.nombre),
                    ...(draft.color ? [draft.color] : []),
                  ]),
                ).map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="g-est" className="mb-1 block text-[12px] font-semibold text-[var(--cl-mute)]">
                Estampado (opcional)
              </label>
              <input
                id="g-est"
                type="text"
                maxLength={35}
                value={draft.estampado}
                onChange={(e) => setDraft({ ...draft, estampado: e.target.value })}
                placeholder="Liso, Rayas, Floral…"
                className="w-full rounded-[12px] border border-[var(--cl-line)] bg-[var(--cl-card)] px-3 py-2.5 text-[13.5px]"
              />
            </div>

            <div>
              <label htmlFor="g-style" className="mb-1 block text-[12px] font-semibold text-[var(--cl-mute)]">
                Estilo
              </label>
              <select
                id="g-style"
                value={draft.estilo}
                onChange={(e) => setDraft({ ...draft, estilo: e.target.value })}
                className="w-full rounded-[12px] border border-[var(--cl-line)] bg-[var(--cl-card)] px-3 py-2.5 text-[13.5px]"
              >
                <option value="">Sin especificar</option>
                {Array.from(
                  new Set([
                    ...STYLES,
                    ...customStyles,
                    ...(draft.estilo ? [draft.estilo] : []),
                  ]),
                ).map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="g-fit" className="mb-1 block text-[12px] font-semibold text-[var(--cl-mute)]">
                Ajuste aparente
              </label>
              <select
                id="g-fit"
                value={draft.ajuste}
                onChange={(e) =>
                  setDraft({ ...draft, ajuste: e.target.value as FitOption | '' })
                }
                className="w-full rounded-[12px] border border-[var(--cl-line)] bg-[var(--cl-card)] px-3 py-2.5 text-[13.5px]"
              >
                <option value="">Sin especificar</option>
                {FIT_OPTIONS.map((f) => (
                  <option key={f} value={f}>
                    {f}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <span className="mb-1.5 block text-[12px] font-semibold text-[var(--cl-mute)]">
              Temporadas (opcional)
            </span>
            <div className="flex flex-wrap gap-2">
              {SEASONS.map((s) => {
                const active = draft.temporadas.includes(s);
                return (
                  <button
                    key={s}
                    type="button"
                    aria-pressed={active}
                    onClick={() => toggleSeason(s)}
                    className={`min-h-[36px] rounded-full border px-3.5 py-1.5 text-[12.5px] font-semibold transition-colors ${
                      active
                        ? 'border-[var(--cl-blue)] bg-[var(--cl-blue)] text-white'
                        : 'border-[var(--cl-line)] bg-[var(--cl-card)] text-[var(--cl-ink)]'
                    }`}
                  >
                    {s}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <span className="mb-1.5 block text-[12px] font-semibold text-[var(--cl-mute)]">
              Ocasiones de uso (opcional)
            </span>
            <div className="flex flex-wrap gap-2">
              {OCCASIONS.map((o) => {
                const active = draft.ocasiones.includes(o);
                return (
                  <button
                    key={o}
                    type="button"
                    aria-pressed={active}
                    onClick={() => toggleOccasion(o)}
                    className={`min-h-[36px] rounded-full border px-3.5 py-1.5 text-[12.5px] font-semibold transition-colors ${
                      active
                        ? 'border-[var(--cl-blue)] bg-[var(--cl-blue)] text-white'
                        : 'border-[var(--cl-line)] bg-[var(--cl-card)] text-[var(--cl-ink)]'
                    }`}
                  >
                    {o}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <span className="mb-1.5 block text-[12px] font-semibold text-[var(--cl-mute)]">
              Comodidad percibida (opcional)
            </span>
            <div className="flex flex-wrap gap-2">
              {(
                [
                  { val: null, label: 'Desconocida' },
                  { val: 3 as const, label: 'Muy cómodo' },
                  { val: 2 as const, label: 'Equilibrado' },
                  { val: 1 as const, label: 'Más formal / rígido' },
                ] as const
              ).map((opt) => (
                <button
                  key={String(opt.val)}
                  type="button"
                  aria-pressed={draft.comodidad === opt.val}
                  onClick={() => setDraft({ ...draft, comodidad: opt.val })}
                  className={`min-h-[36px] rounded-full border px-3 py-1.5 text-[12px] font-semibold ${
                    draft.comodidad === opt.val
                      ? 'border-[var(--cl-pur)] bg-[var(--cl-pur)] text-white'
                      : 'border-[var(--cl-line)] bg-[var(--cl-card)] text-[var(--cl-ink)]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <details className="rounded-[14px] border border-[var(--cl-line)] bg-[var(--cl-card)] p-3">
            <summary className="cursor-pointer text-[12.5px] font-bold text-[var(--cl-ink)]">
              Datos opcionales (material, talla, marca, precio y fecha)
            </summary>
            <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <div>
                <label htmlFor="g-mat" className="mb-1 block text-[12px] font-semibold text-[var(--cl-mute)]">
                  Material (opcional)
                </label>
                <input
                  id="g-mat"
                  type="text"
                  maxLength={50}
                  value={draft.material}
                  onChange={(e) => setDraft({ ...draft, material: e.target.value })}
                  placeholder="Ej. Algodón, Lino"
                  className="w-full rounded-[12px] border border-[var(--cl-line)] bg-[var(--cl-bg)] px-3 py-2 text-[13px]"
                />
              </div>
              <div>
                <label htmlFor="g-talla" className="mb-1 block text-[12px] font-semibold text-[var(--cl-mute)]">
                  Talla (opcional)
                </label>
                <input
                  id="g-talla"
                  type="text"
                  maxLength={20}
                  value={draft.talla}
                  onChange={(e) => setDraft({ ...draft, talla: e.target.value })}
                  placeholder="Ej. M, 28, 25.5"
                  className="w-full rounded-[12px] border border-[var(--cl-line)] bg-[var(--cl-bg)] px-3 py-2 text-[13px]"
                />
              </div>
              <div>
                <label htmlFor="g-marca" className="mb-1 block text-[12px] font-semibold text-[var(--cl-mute)]">
                  Marca (opcional)
                </label>
                <input
                  id="g-marca"
                  type="text"
                  maxLength={40}
                  value={draft.marca}
                  onChange={(e) => setDraft({ ...draft, marca: e.target.value })}
                  placeholder="Déjalo vacío si desconoces"
                  className="w-full rounded-[12px] border border-[var(--cl-line)] bg-[var(--cl-bg)] px-3 py-2 text-[13px]"
                />
              </div>
              <div>
                <label htmlFor="g-precio" className="mb-1 block text-[12px] font-semibold text-[var(--cl-mute)]">
                  Precio aproximado (opcional)
                </label>
                <input
                  id="g-precio"
                  type="number"
                  min="0"
                  step="1"
                  value={precioInput}
                  onChange={(e) => setPrecioInput(e.target.value)}
                  placeholder="MXN"
                  className="w-full rounded-[12px] border border-[var(--cl-line)] bg-[var(--cl-bg)] px-3 py-2 text-[13px]"
                />
                {errors.precio && (
                  <p className="mt-1 text-[11.5px] font-semibold text-[var(--cl-bad)]">
                    {errors.precio}
                  </p>
                )}
              </div>
              <div>
                <label htmlFor="g-fecha" className="mb-1 block text-[12px] font-semibold text-[var(--cl-mute)]">
                  Fecha de adquisición (opcional)
                </label>
                <input
                  id="g-fecha"
                  type="date"
                  value={draft.fechaAdquisicion}
                  onChange={(e) => setDraft({ ...draft, fechaAdquisicion: e.target.value })}
                  className="w-full rounded-[12px] border border-[var(--cl-line)] bg-[var(--cl-bg)] px-3 py-2 text-[13px]"
                />
              </div>
              <div className="sm:col-span-2">
                <label htmlFor="g-notas" className="mb-1 block text-[12px] font-semibold text-[var(--cl-mute)]">
                  Notas personales (opcional)
                </label>
                <textarea
                  id="g-notas"
                  maxLength={250}
                  value={draft.notas}
                  onChange={(e) => setDraft({ ...draft, notas: e.target.value })}
                  rows={2}
                  className="w-full rounded-[12px] border border-[var(--cl-line)] bg-[var(--cl-bg)] px-3 py-2 text-[13px]"
                />
              </div>
            </div>
          </details>

          {isEdit && existing && (
            <div className="rounded-[14px] border border-[var(--cl-line)] bg-[var(--cl-card)] p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-[12.5px]">
                  <p className="font-bold text-[var(--cl-ink)]">
                    Historial de uso: <span className="tabular-nums">{existing.log.length}</span>{' '}
                    {existing.log.length === 1 ? 'vez' : 'veces'}
                  </p>
                  <p className="text-[var(--cl-mute)]">
                    {existing.log.length > 0
                      ? `Último uso: ${formatShortDate(Math.max(...existing.log))}`
                      : 'Aún no registras un uso para esta prenda'}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => onLogWear(existing.id)}
                    className="cl-btn-sec min-h-[38px] rounded-[12px] px-3 py-1.5 text-[12.5px] font-bold"
                  >
                    + Registrar uso hoy
                  </button>
                  {existing.log.length > 0 && (
                    <button
                      type="button"
                      onClick={() => onUndoLastWear(existing.id)}
                      className="cl-btn-outline min-h-[38px] rounded-[12px] px-3 py-1.5 text-[12px] font-semibold"
                    >
                      Deshacer último
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}

          <div className="space-y-2 pt-2">
            <button
              type="button"
              onClick={handleSaveSubmit}
              className="cl-grad flex min-h-[48px] w-full items-center justify-center gap-2 rounded-[14px] px-4 py-3 text-[14px] font-bold text-white"
            >
              <Check className="h-5 w-5" />
              <span>{isEdit ? 'Guardar cambios' : 'Confirmar y guardar prenda'}</span>
            </button>

            {isEdit && existing && (
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <button
                  type="button"
                  onClick={() => {
                    const currentStatus = getGarmentStatus(draft);
                    const willRestore = currentStatus !== 'activa';
                    const updated: Garment = {
                      ...draft,
                      log: [...existing.log],
                      archivada: !willRestore,
                      estado: willRestore ? 'activa' : 'archivada',
                    };
                    onSave(updated, true);
                    onToast(
                      updated.archivada
                        ? 'Prenda archivada (se conserva su historial)'
                        : 'Prenda restaurada al armario activo',
                    );
                  }}
                  className="cl-btn-sec flex min-h-[44px] items-center justify-center gap-1.5 rounded-[14px] px-3 py-2 text-[13px] font-bold"
                >
                  {getGarmentStatus(draft) !== 'activa' ? (
                    <>
                      <ArchiveRestore className="h-4 w-4" />
                      <span>
                        {getGarmentStatus(draft) === 'archivada'
                          ? 'Restaurar del archivo'
                          : 'Volver al armario activo'}
                      </span>
                    </>
                  ) : (
                    <>
                      <Archive className="h-4 w-4" />
                      <span>Archivar prenda</span>
                    </>
                  )}
                </button>

                {!confirmDelete ? (
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(true)}
                    className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-[14px] border border-[var(--cl-bad)] px-3 py-2 text-[13px] font-bold text-[var(--cl-bad)]"
                  >
                    <Trash2 className="h-4 w-4" />
                    <span>Eliminar prenda</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => onDelete(existing.id)}
                    className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-[14px] bg-[var(--cl-bad)] px-3 py-2 text-[13px] font-bold text-white"
                  >
                    <Trash2 className="h-4 w-4" />
                    <span>Confirmar eliminación</span>
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </ModalShell>
  );
}

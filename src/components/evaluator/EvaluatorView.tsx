import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import { Camera, Clock, ImagePlus, Info, Loader2, RefreshCw, Sparkles, X } from 'lucide-react';
import {
  COLOR_SWATCHES,
  FIT_OPTIONS,
  GARMENT_CATEGORIES,
  STYLES,
  type FitOption,
  type Garment,
  type GarmentCategory,
  type PurchaseEvaluation,
  type PurchaseIdentifiedAttributes,
  type PurchaseReflectionAnswers,
  type UserProfile,
  type WaitlistItem,
} from '../../types/domain';
import {
  identifyPurchaseWithAI,
  isAbortError,
  reflectPurchaseWithAI,
} from '../../services/aiClient';
import { formatCurrency } from '../../utils/format';
import { prepareGarmentPhoto } from '../../utils/image';
import { categorizeSimilarGarments, type SimilarGarmentMatch } from '../../utils/similarity';
import { getUsesLast30Days } from '../../utils/stats';
import { CameraCaptureModal } from '../ui/CameraCaptureModal';
import { GarmentThumbnail } from '../ui/GarmentThumbnail';
import { LoadingBanner } from '../ui/LoadingBanner';

interface EvaluatorViewProps {
  garments: Garment[];
  profile: UserProfile;
  aiAvailable: boolean;
  aiConsented: boolean;
  includeProfileInAI: boolean;
  onRequestConsent: (reason: string, onGranted: () => void) => void;
  onGenerateWithGarment: (garmentId: string) => void;
  onSaveEvaluation: (evaluation: PurchaseEvaluation) => void;
  onAddToWaitlist: (item: WaitlistItem) => void;
}

const QUESTIONS = {
  necesidad: {
    label: '¿Qué tanto lo necesitas?',
    options: ['Lo necesito', 'Me gustaría', 'No estoy seguro/a'] as const,
  },
  frecuencia: {
    label: '¿Con qué frecuencia estimas usarlo?',
    options: [
      'Varias veces por semana',
      'Una vez por semana',
      'Una vez al mes',
      'Solo en ocasiones especiales',
    ] as const,
  },
  presupuesto: {
    label: '¿Cómo encaja en tu presupuesto actual?',
    options: ['Cómodo', 'Ajustado', 'Fuera de mi presupuesto'] as const,
  },
  motivacion: {
    label: '¿Qué motiva tu interés en este artículo?',
    options: [
      'Necesidad',
      'Una ocasión',
      'Me gusta mucho',
      'Oferta o descuento',
      'Estado de ánimo',
      'Tendencia',
    ] as const,
  },
};

const EXPECTED_USES_6M: Record<string, number> = {
  'Varias veces por semana': 52,
  'Una vez por semana': 26,
  'Una vez al mes': 6,
  'Solo en ocasiones especiales': 3,
};

export function EvaluatorView({
  garments,
  profile,
  aiAvailable,
  aiConsented,
  includeProfileInAI,
  onRequestConsent,
  onGenerateWithGarment,
  onSaveEvaluation,
  onAddToWaitlist,
}: EvaluatorViewProps) {
  const [description, setDescription] = useState('');
  const [priceInput, setPriceInput] = useState('');
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [thumbUrl, setThumbUrl] = useState<string | null>(null);
  const [imageHash, setImageHash] = useState<string | null>(null);
  const [optimizingPhoto, setOptimizingPhoto] = useState(false);
  const [cameraOpen, setCameraOpen] = useState(false);

  const [manualCategory, setManualCategory] = useState<GarmentCategory | ''>('');
  const [manualType, setManualType] = useState('');
  const [manualColor, setManualColor] = useState('');
  const [manualStyle, setManualStyle] = useState<string>('');
  const [manualFit, setManualFit] = useState<FitOption | ''>('');

  const [identifying, setIdentifying] = useState(false);
  const [reflecting, setReflecting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [identifyErrorMsg, setIdentifyErrorMsg] = useState('');
  const [reflectErrorMsg, setReflectErrorMsg] = useState('');

  const [identified, setIdentified] = useState<PurchaseIdentifiedAttributes | null>(null);
  const [answers, setAnswers] = useState<PurchaseReflectionAnswers>({});
  const [aiObservations, setAiObservations] = useState<string[]>([]);
  const [aiQuestions, setAiQuestions] = useState<string[]>([]);
  const [waitDays, setWaitDays] = useState(14);

  const identifyAbortRef = useRef<AbortController | null>(null);
  const reflectAbortRef = useRef<AbortController | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      identifyAbortRef.current?.abort();
      reflectAbortRef.current?.abort();
    };
  }, []);

  const parsedPrice = useMemo(() => {
    if (!priceInput.trim()) return null;
    const n = Number(priceInput);
    return Number.isFinite(n) && n >= 0 ? n : NaN;
  }, [priceInput]);

  const similarityResult = useMemo(() => {
    if (!identified) {
      return { similar: [], alternatives: [], all: [] };
    }
    return categorizeSimilarGarments(identified, garments);
  }, [identified, garments]);
  const similarMatches = similarityResult.all;

  async function handleFileSelect(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg('');
    setOptimizingPhoto(true);
    try {
      const prepared = await prepareGarmentPhoto(file);
      if (!mountedRef.current) return;
      setImageUrl(prepared.dataUrl);
      setThumbUrl(prepared.thumbDataUrl);
      setImageHash(prepared.hash);
    } catch (err) {
      if (!mountedRef.current) return;
      setErrorMsg(err instanceof Error ? err.message : 'No se pudo leer la imagen.');
    } finally {
      if (mountedRef.current) setOptimizingPhoto(false);
      e.target.value = '';
    }
  }

  async function runIdentifyWithAI(consentedOverride?: boolean, forceRefresh = false) {
    identifyAbortRef.current?.abort();
    const controller = new AbortController();
    identifyAbortRef.current = controller;

    setErrorMsg('');
    setIdentifyErrorMsg('');
    setIdentifying(true);

    try {
      const { result: attrs } = await identifyPurchaseWithAI({
        description: description.trim(),
        imageDataUrl: imageUrl,
        imageHash,
        consented: consentedOverride ?? true,
        signal: controller.signal,
        forceRefresh,
      });
      if (!mountedRef.current || controller.signal.aborted) return;
      setIdentified(attrs);
      setManualCategory(attrs.categoria);
      setManualType(attrs.tipoPrenda);
      setManualColor(attrs.colorPrincipal);
      setManualStyle(attrs.estilo);
      setManualFit(attrs.ajuste || '');
      setAiObservations([]);
      setAiQuestions([]);
      setReflectErrorMsg('');
    } catch (err) {
      if (!mountedRef.current) return;
      if (isAbortError(err)) {
        setIdentifyErrorMsg(
          'Análisis cancelado. Conservamos tu fotografía e información previa.',
        );
        return;
      }
      setIdentifyErrorMsg(
        err instanceof Error ? err.message : 'Error al identificar el artículo con Gemini.',
      );
    } finally {
      if (identifyAbortRef.current === controller) {
        identifyAbortRef.current = null;
      }
      if (mountedRef.current) {
        setIdentifying(false);
      }
    }
  }

  function handleAnalyzeArticle() {
    setErrorMsg('');
    setIdentifyErrorMsg('');

    if (!description.trim() && !imageUrl && !manualCategory) {
      setErrorMsg('Describe el artículo, sube una foto o elige la categoría.');
      return;
    }
    if (Number.isNaN(parsedPrice)) {
      setErrorMsg('El precio debe ser un número válido mayor o igual a 0, o déjalo vacío.');
      return;
    }

    if (aiAvailable && (description.trim() || imageUrl)) {
      if (!aiConsented) {
        onRequestConsent('el análisis del artículo candidato a compra', () => {
          void runIdentifyWithAI(true);
        });
        return;
      }
      void runIdentifyWithAI();
      return;
    }

    handleManualIdentify();
  }

  function handleManualIdentify() {
    setErrorMsg('');
    setIdentifyErrorMsg('');
    if (!manualCategory && !manualType.trim() && !manualColor && !description.trim()) {
      setErrorMsg('Describe el artículo o elige al menos una categoría, tipo o color.');
      return;
    }
    if (Number.isNaN(parsedPrice)) {
      setErrorMsg('El precio debe ser un número válido mayor o igual a 0, o déjalo vacío.');
      return;
    }

    const attrs: PurchaseIdentifiedAttributes = {
      nombreSugerido:
        description.trim().slice(0, 45) || manualType.trim() || manualCategory || 'Artículo evaluado',
      categoria: manualCategory,
      tipoPrenda: manualType.trim() || description.trim().slice(0, 45),
      colorPrincipal: manualColor,
      colores: manualColor ? [manualColor] : [],
      estampado: '',
      estilo: manualStyle,
      ajuste: manualFit,
      funcion: description.trim(),
      temporadas: [],
      ocasiones: [],
      caracteristicasRelevantes: [],
    };
    setIdentified(attrs);
    setAiObservations([]);
    setAiQuestions([]);
    setReflectErrorMsg('');
  }

  async function runReflectWithAI(consentedOverride?: boolean) {
    if (!identified) return;
    reflectAbortRef.current?.abort();
    const controller = new AbortController();
    reflectAbortRef.current = controller;

    setReflectErrorMsg('');
    setReflecting(true);
    try {
      const res = await reflectPurchaseWithAI({
        candidate: identified,
        price: parsedPrice != null && !Number.isNaN(parsedPrice) ? parsedPrice : null,
        similarGarments: similarMatches.slice(0, 6),
        answers,
        profile,
        includeProfile: includeProfileInAI,
        consented: consentedOverride ?? true,
        signal: controller.signal,
      });
      if (!mountedRef.current || controller.signal.aborted) return;
      setAiObservations(res.observaciones);
      setAiQuestions(res.preguntasReflexion);

      onSaveEvaluation({
        id: `eval-${Date.now()}`,
        descripcion: description.trim() || identified.nombreSugerido,
        precio: parsedPrice != null && !Number.isNaN(parsedPrice) ? parsedPrice : null,
        img: thumbUrl || imageUrl,
        atributos: identified,
        respuestas: answers,
        observacionesIA: res.observaciones,
        preguntasReflexion: res.preguntasReflexion,
        similaresIds: similarMatches.map((m) => m.garment.id),
        creadoEn: Date.now(),
      });
    } catch (err) {
      if (!mountedRef.current) return;
      if (isAbortError(err)) {
        setReflectErrorMsg(
          'Generación de observaciones cancelada. Tu evaluación y respuestas siguen intactas.',
        );
        return;
      }
      setReflectErrorMsg(
        err instanceof Error ? err.message : 'No fue posible generar observaciones con Gemini.',
      );
    } finally {
      if (reflectAbortRef.current === controller) {
        reflectAbortRef.current = null;
      }
      if (mountedRef.current) {
        setReflecting(false);
      }
    }
  }

  function handleGenerateObservations() {
    if (!identified) return;
    setReflectErrorMsg('');
    if (!aiAvailable) {
      setReflectErrorMsg(
        'Gemini no está disponible en el servidor. Puedes revisar tus alternativas y usar la lista de espera manualmente.',
      );
      return;
    }
    if (!aiConsented) {
      onRequestConsent('las observaciones personalizadas de compra', () => {
        void runReflectWithAI(true);
      });
      return;
    }
    void runReflectWithAI();
  }

  function handleSendToWaitlist() {
    if (!identified) return;
    const days = Math.max(1, Math.min(365, Math.round(Number(waitDays) || 14)));
    const now = Date.now();
    const waitItem: WaitlistItem = {
      id: `wait-${now}`,
      domainCategory: 'ropa',
      nombre:
        identified.nombreSugerido ||
        description.trim().slice(0, 45) ||
        identified.categoria ||
        'Artículo en espera',
      categoria: identified.categoria,
      tipoPrenda: identified.tipoPrenda,
      color: identified.colorPrincipal,
      estilo: identified.estilo,
      funcion: identified.funcion,
      precio: parsedPrice != null && !Number.isNaN(parsedPrice) ? parsedPrice : null,
      img: thumbUrl || imageUrl,
      agregadoEn: now,
      fechaRevision: now + days * 86_400_000,
      notasReflexion: '',
      respuestas: answers,
      urgenciaInicial: answers.urgenciaInicial ?? null,
      urgenciaPosterior: answers.urgenciaPosterior ?? null,
      actividadReflexionIA: null,
      decision: 'pendiente',
      decididoEn: null,
    };

    onSaveEvaluation({
      id: `eval-${now}`,
      descripcion: description.trim() || waitItem.nombre,
      precio: waitItem.precio,
      img: thumbUrl || imageUrl,
      atributos: identified,
      respuestas: answers,
      observacionesIA: aiObservations,
      preguntasReflexion: aiQuestions,
      similaresIds: similarMatches.map((m) => m.garment.id),
      creadoEn: now,
    });

    onAddToWaitlist(waitItem);
    resetEvaluator();
  }

  function resetEvaluator() {
    identifyAbortRef.current?.abort();
    reflectAbortRef.current?.abort();
    setDescription('');
    setPriceInput('');
    setImageUrl(null);
    setThumbUrl(null);
    setImageHash(null);
    setManualCategory('');
    setManualType('');
    setManualColor('');
    setManualStyle('');
    setManualFit('');
    setIdentified(null);
    setAnswers({});
    setAiObservations([]);
    setAiQuestions([]);
    setErrorMsg('');
    setIdentifyErrorMsg('');
    setReflectErrorMsg('');
  }

  if (cameraOpen) {
    return (
      <CameraCaptureModal
        onCapture={(prepared) => {
          setCameraOpen(false);
          setImageUrl(prepared.dataUrl);
          setThumbUrl(prepared.thumbDataUrl);
          setImageHash(prepared.hash);
        }}
        onClose={() => setCameraOpen(false)}
      />
    );
  }

  const estimatedCostPerUse =
    parsedPrice != null &&
    !Number.isNaN(parsedPrice) &&
    parsedPrice > 0 &&
    answers.frecuencia &&
    EXPECTED_USES_6M[answers.frecuencia]
      ? parsedPrice / EXPECTED_USES_6M[answers.frecuencia]
      : null;

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-[24px] font-extrabold tracking-tight text-[var(--cl-ink)]">
          Evaluador de compras
        </h1>
        <p className="text-[13px] text-[var(--cl-mute)]">
          Compara con lo que ya tienes y reflexiona con calma, sin veredictos ni presiones.
        </p>
      </div>

      <div className="cl-card space-y-3.5 p-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="cl-pic grid h-[80px] w-[80px] shrink-0 place-items-center overflow-hidden rounded-[14px]">
            {thumbUrl || imageUrl ? (
              <img
                src={thumbUrl || imageUrl || ''}
                alt="Artículo a evaluar"
                loading="lazy"
                decoding="async"
                className="h-full w-full object-contain object-center p-1"
              />
            ) : (
              <Camera className="h-6 w-6 text-[var(--cl-mute)]" />
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            <label
              className={`cl-btn-sec flex min-h-[40px] cursor-pointer items-center gap-1.5 rounded-[12px] px-3.5 py-2 text-[12.5px] font-bold ${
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
                  ? 'Optimizando foto…'
                  : thumbUrl || imageUrl
                    ? 'Cambiar foto'
                    : 'Subir foto'}
              </span>
              <input
                type="file"
                accept="image/*"
                disabled={optimizingPhoto}
                hidden
                onChange={handleFileSelect}
              />
            </label>
            <button
              type="button"
              disabled={optimizingPhoto}
              onClick={() => setCameraOpen(true)}
              className="cl-btn-outline flex min-h-[40px] items-center gap-1.5 rounded-[12px] px-3.5 py-2 text-[12.5px] font-semibold disabled:opacity-60"
            >
              <Camera className="h-4 w-4 text-[var(--cl-blue-ink)]" />
              <span>Cámara</span>
            </button>
          </div>
        </div>

        {optimizingPhoto && (
          <LoadingBanner
            compact
            title="Optimizando fotografía…"
            description="Ajustando tamaño y generando vista previa sin metadatos antes de evaluar."
          />
        )}

        <div>
          <label
            htmlFor="ev-desc"
            className="mb-1 block text-[12px] font-semibold text-[var(--cl-mute)]"
          >
            Descripción del artículo que consideras comprar
          </label>
          <input
            id="ev-desc"
            type="text"
            maxLength={120}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Ej. Chamarra negra tipo bomber para salidas"
            className="w-full rounded-[12px] border border-[var(--cl-line)] bg-[var(--cl-bg)] px-3 py-2.5 text-[13.5px]"
          />
        </div>

        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
          <div>
            <label
              htmlFor="ev-price"
              className="mb-1 block text-[12px] font-semibold text-[var(--cl-mute)]"
            >
              Precio (opcional)
            </label>
            <input
              id="ev-price"
              type="number"
              min="0"
              value={priceInput}
              onChange={(e) => setPriceInput(e.target.value)}
              placeholder="MXN"
              className="w-full rounded-[12px] border border-[var(--cl-line)] bg-[var(--cl-bg)] px-3 py-2 text-[13px]"
            />
          </div>

          <div>
            <label
              htmlFor="ev-cat"
              className="mb-1 block text-[12px] font-semibold text-[var(--cl-mute)]"
            >
              Categoría (manual / ajuste)
            </label>
            <select
              id="ev-cat"
              value={manualCategory}
              onChange={(e) => setManualCategory(e.target.value as GarmentCategory | '')}
              className="w-full rounded-[12px] border border-[var(--cl-line)] bg-[var(--cl-bg)] px-3 py-2 text-[13px]"
            >
              <option value="">Detectar o elegir</option>
              {GARMENT_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="ev-type"
              className="mb-1 block text-[12px] font-semibold text-[var(--cl-mute)]"
            >
              Tipo específico (opcional)
            </label>
            <input
              id="ev-type"
              type="text"
              maxLength={55}
              value={manualType}
              onChange={(e) => setManualType(e.target.value)}
              placeholder="Ej. Blusa manga larga, Camiseta"
              className="w-full rounded-[12px] border border-[var(--cl-line)] bg-[var(--cl-bg)] px-3 py-2 text-[13px]"
            />
          </div>

          <div>
            <label
              htmlFor="ev-col"
              className="mb-1 block text-[12px] font-semibold text-[var(--cl-mute)]"
            >
              Color (opcional)
            </label>
              <select
                id="ev-col"
                value={manualColor}
                onChange={(e) => setManualColor(e.target.value)}
                className="w-full rounded-[12px] border border-[var(--cl-line)] bg-[var(--cl-bg)] px-3 py-2 text-[13px]"
              >
                <option value="">Sin especificar</option>
                {Array.from(
                  new Set([
                    ...Object.keys(COLOR_SWATCHES),
                    ...(profile.coloresPersonalizados || []).map((c) => c.nombre),
                  ]),
                ).map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="ev-style"
                className="mb-1 block text-[12px] font-semibold text-[var(--cl-mute)]"
              >
                Estilo (opcional)
              </label>
              <select
                id="ev-style"
                value={manualStyle}
                onChange={(e) => setManualStyle(e.target.value)}
                className="w-full rounded-[12px] border border-[var(--cl-line)] bg-[var(--cl-bg)] px-3 py-2 text-[13px]"
              >
                <option value="">Sin especificar</option>
                {Array.from(
                  new Set([...STYLES, ...(profile.estilosPersonalizados || [])]),
                ).map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>

          <div>
            <label
              htmlFor="ev-fit"
              className="mb-1 block text-[12px] font-semibold text-[var(--cl-mute)]"
            >
              Corte / ajuste (opcional)
            </label>
            <select
              id="ev-fit"
              value={manualFit}
              onChange={(e) => setManualFit(e.target.value as FitOption | '')}
              className="w-full rounded-[12px] border border-[var(--cl-line)] bg-[var(--cl-bg)] px-3 py-2 text-[13px]"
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

        {errorMsg && (
          <p className="text-[12.5px] font-semibold text-[var(--cl-bad)]">{errorMsg}</p>
        )}

        <div className="flex flex-col gap-2 sm:flex-row">
          <button
            type="button"
            disabled={identifying || optimizingPhoto}
            onClick={handleAnalyzeArticle}
            className="cl-grad flex min-h-[48px] flex-1 items-center justify-center gap-2 rounded-[14px] px-4 py-3 text-[13.5px] font-bold text-white disabled:opacity-60"
          >
            {identifying ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Sparkles className="h-4 w-4" />
            )}
            <span>
              {identifying
                ? 'Identificando con Gemini…'
                : aiAvailable
                  ? 'Analizar artículo con IA (Gemini)'
                  : 'Comparar manualmente'}
            </span>
          </button>

          {identifying ? (
            <button
              type="button"
              onClick={() => identifyAbortRef.current?.abort()}
              className="flex min-h-[48px] items-center justify-center gap-1.5 rounded-[14px] border border-[var(--cl-bad)]/50 bg-[var(--cl-card)] px-4 py-3 text-[13px] font-bold text-[var(--cl-bad)]"
            >
              <X className="h-4 w-4" />
              <span>Cancelar</span>
            </button>
          ) : (
            aiAvailable && (
              <button
                type="button"
                onClick={handleManualIdentify}
                className="cl-btn-sec min-h-[48px] rounded-[14px] px-4 py-3 text-[13px] font-bold"
              >
                Comparar sin IA
              </button>
            )
          )}
        </div>
      </div>

      {identifying && (
        <LoadingBanner
          title="Analizando el artículo con Gemini…"
          description="Identificando categoría, tipo de prenda, colores, estilo y función para buscar equivalentes en tu armario."
          onCancel={() => identifyAbortRef.current?.abort()}
        />
      )}

      {identifyErrorMsg && (
        <div
          role="alert"
          className="cl-card space-y-2 border-[var(--cl-bad)]/40 bg-[var(--cl-bad)]/10 p-4"
        >
          <p className="text-[13px] font-bold text-[var(--cl-bad)]">
            No se pudo completar la identificación con IA
          </p>
          <p className="text-[12.5px] text-[var(--cl-ink)]">{identifyErrorMsg}</p>
          <div className="flex flex-wrap gap-2 pt-1">
            <button
              type="button"
              onClick={() => void runIdentifyWithAI(aiConsented, true)}
              className="cl-btn-sec flex min-h-[36px] items-center gap-1.5 rounded-[10px] px-3 py-1.5 text-[12px] font-bold"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>Reintentar</span>
            </button>
            {!identified && (
              <button
                type="button"
                onClick={handleManualIdentify}
                className="cl-btn-outline min-h-[36px] rounded-[10px] px-3 py-1.5 text-[12px] font-semibold"
              >
                Continuar manualmente
              </button>
            )}
          </div>
        </div>
      )}

      {identified && (
        <div className="space-y-5">
          <section className="cl-card space-y-2 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-[15px] font-bold text-[var(--cl-ink)]">
                Características identificadas: {identified.nombreSugerido}
              </h2>
            </div>
            <p className="text-[12.5px] text-[var(--cl-mute)]">
              {[
                identified.categoria || 'Categoría no identificada',
                identified.tipoPrenda,
                identified.colorPrincipal,
                identified.estilo,
                identified.ajuste,
                identified.estampado,
              ]
                .filter(Boolean)
                .join(' · ')}
            </p>
            {identified.funcion && (
              <p className="text-[12.5px] text-[var(--cl-ink)]">Función: {identified.funcion}</p>
            )}
            {identified.caracteristicasRelevantes.length > 0 && (
              <p className="text-[12px] text-[var(--cl-mute)]">
                Rasgos: {identified.caracteristicasRelevantes.join(' · ')}
              </p>
            )}
          </section>

          <section className="space-y-4">
            <div>
              <h2 className="text-[16px] font-bold text-[var(--cl-ink)]">
                Comparación con tu armario ({similarMatches.length})
              </h2>
              <p className="text-[12.5px] text-[var(--cl-mute)]">
                Priorizamos el tipo específico de prenda, función, estilo, corte y rasgos reales sin
                forzar coincidencias por categoría o colores neutros.
              </p>
            </div>

            {similarMatches.length === 0 ? (
              <div className="cl-card space-y-1 p-5">
                <p className="text-[13.5px] font-bold text-[var(--cl-ink)]">
                  No encontramos prendas suficientemente similares en tu armario
                </p>
                <p className="text-[12.5px] text-[var(--cl-mute)]">
                  Ninguna prenda activa cumple el umbral mínimo de equivalencia en tipo específico,
                  función, estilo o corte.
                </p>
              </div>
            ) : (
              <div className="space-y-4">
                {similarityResult.similar.length > 0 && (
                  <div className="space-y-2.5">
                    <div>
                      <h3 className="text-[14px] font-bold text-[var(--cl-ink)]">
                        Prendas realmente similares ({similarityResult.similar.length})
                      </h3>
                      <p className="text-[12px] text-[var(--cl-mute)]">
                        Coinciden en tipo específico de prenda, estilo, corte y atributos principales.
                      </p>
                    </div>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      {similarityResult.similar.slice(0, 4).map((match) => (
                        <SimilarityMatchCard
                          key={match.garment.id}
                          match={match}
                          onGenerateWithGarment={onGenerateWithGarment}
                        />
                      ))}
                    </div>
                  </div>
                )}

                {similarityResult.alternatives.length > 0 && (
                  <div className="space-y-2.5">
                    <div>
                      <h3 className="text-[14px] font-bold text-[var(--cl-ink)]">
                        Alternativas funcionales ({similarityResult.alternatives.length})
                      </h3>
                      <p className="text-[12px] text-[var(--cl-mute)]">
                        Cubren una función u ocasión compatible aunque cambien en subtipo, color o corte.
                      </p>
                    </div>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      {similarityResult.alternatives.slice(0, 4).map((match) => (
                        <SimilarityMatchCard
                          key={match.garment.id}
                          match={match}
                          onGenerateWithGarment={onGenerateWithGarment}
                        />
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </section>

          <section className="cl-card space-y-4 p-4">
            <div>
              <h2 className="text-[16px] font-bold text-[var(--cl-ink)]">
                Preguntas voluntarias de reflexión
              </h2>
              <p className="text-[12.5px] text-[var(--cl-mute)]">
                Responde solo lo que quieras para enriquecer las observaciones (todas son opcionales).
              </p>
            </div>

            {Object.entries(QUESTIONS).map(([key, q]) => {
              const currentVal = answers[key as keyof typeof QUESTIONS];
              return (
                <div key={key}>
                  <span className="mb-1.5 block text-[12.5px] font-semibold text-[var(--cl-ink)]">
                    {q.label}
                  </span>
                  <div className="flex flex-wrap gap-2">
                    {q.options.map((opt) => {
                      const active = currentVal === opt;
                      return (
                        <button
                          key={opt}
                          type="button"
                          aria-pressed={active}
                          onClick={() =>
                            setAnswers((prev) => ({
                              ...prev,
                              [key]: active ? undefined : opt,
                            }))
                          }
                          className={`min-h-[34px] rounded-full border px-3 py-1 text-[12px] font-semibold ${
                            active
                              ? 'border-[var(--cl-blue)] bg-[var(--cl-blue)] text-white'
                              : 'cl-btn-outline'
                          }`}
                        >
                          {opt}
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}

            <div>
              <span className="mb-1.5 block text-[12.5px] font-semibold text-[var(--cl-ink)]">
                ¿Qué tan urgente sientes esta compra ahora? (1 = nada urgente, 5 = muy urgente)
              </span>
              <div className="flex flex-wrap gap-2">
                {([1, 2, 3, 4, 5] as const).map((level) => (
                  <button
                    key={level}
                    type="button"
                    aria-pressed={answers.urgenciaInicial === level}
                    onClick={() =>
                      setAnswers((prev) => ({
                        ...prev,
                        urgenciaInicial: prev.urgenciaInicial === level ? undefined : level,
                      }))
                    }
                    className={`min-h-[38px] min-w-[44px] rounded-[12px] border px-3 py-1.5 text-[13px] font-bold tabular-nums ${
                      answers.urgenciaInicial === level
                        ? 'border-[var(--cl-pur)] bg-[var(--cl-pur)] text-white'
                        : 'cl-btn-outline'
                    }`}
                  >
                    {level}
                  </button>
                ))}
              </div>
            </div>

            {estimatedCostPerUse != null && (
              <div className="flex items-center gap-2 rounded-[12px] bg-[var(--cl-soft)] p-3 text-[12.5px] text-[var(--cl-ink)]">
                <Info className="h-4 w-4 shrink-0 text-[var(--cl-blue-ink)]" />
                <span>
                  Referencia matemática: con frecuencia «{answers.frecuencia?.toLowerCase()}», en 6
                  meses equivaldría aproximadamente a{' '}
                  <strong className="tabular-nums">{formatCurrency(estimatedCostPerUse)}</strong>{' '}
                  por uso.
                </span>
              </div>
            )}

            <div className="flex flex-col gap-2 sm:flex-row">
              <button
                type="button"
                disabled={reflecting}
                onClick={handleGenerateObservations}
                className="cl-grad flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-[14px] px-4 py-2.5 text-[13px] font-bold text-white disabled:opacity-60"
              >
                {reflecting ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Sparkles className="h-4 w-4" />
                )}
                <span>
                  {reflecting
                    ? 'Generando observaciones con Gemini…'
                    : aiObservations.length > 0
                      ? 'Actualizar observaciones con IA'
                      : 'Generar observaciones personalizadas con IA'}
                </span>
              </button>
              {reflecting && (
                <button
                  type="button"
                  onClick={() => reflectAbortRef.current?.abort()}
                  className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-[14px] border border-[var(--cl-bad)]/50 bg-[var(--cl-card)] px-4 py-2.5 text-[13px] font-bold text-[var(--cl-bad)]"
                >
                  <X className="h-4 w-4" />
                  <span>Cancelar</span>
                </button>
              )}
            </div>

            {reflecting && (
              <LoadingBanner
                compact
                title="Generando observaciones personalizadas con Gemini…"
                description="Considerando el artículo identificado, tus alternativas reales en el armario y las respuestas que elegiste compartir."
              />
            )}

            {reflectErrorMsg && (
              <div
                role="alert"
                className="space-y-2 rounded-[14px] border border-[var(--cl-bad)]/40 bg-[var(--cl-bad)]/10 p-3.5"
              >
                <p className="text-[13px] font-bold text-[var(--cl-bad)]">
                  No se pudieron generar las observaciones
                </p>
                <p className="text-[12.5px] text-[var(--cl-ink)]">{reflectErrorMsg}</p>
                <div className="flex flex-wrap gap-2 pt-0.5">
                  <button
                    type="button"
                    disabled={reflecting}
                    onClick={() => void runReflectWithAI(aiConsented)}
                    className="cl-btn-sec flex min-h-[36px] items-center gap-1.5 rounded-[10px] px-3 py-1.5 text-[12px] font-bold"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    <span>Reintentar observaciones</span>
                  </button>
                </div>
              </div>
            )}
          </section>

          {aiObservations.length > 0 && (
            <section className="cl-card space-y-3 p-4">
              <h2 className="text-[15px] font-bold text-[var(--cl-ink)]">
                Observaciones para tu reflexión
              </h2>
              <ul className="list-disc space-y-1.5 pl-5 text-[13px] text-[var(--cl-ink)]">
                {aiObservations.map((obs, idx) => (
                  <li key={idx}>{obs}</li>
                ))}
              </ul>
              {aiQuestions.length > 0 && (
                <div className="rounded-[14px] bg-[var(--cl-soft)] p-3">
                  <p className="text-[12px] font-bold text-[var(--cl-pur-ink)]">
                    Preguntas abiertas para considerar
                  </p>
                  <ul className="mt-1 list-disc space-y-1 pl-4 text-[12.5px] text-[var(--cl-ink)]">
                    {aiQuestions.map((q, idx) => (
                      <li key={idx}>{q}</li>
                    ))}
                  </ul>
                </div>
              )}

              <div>
                <span className="mb-1.5 block text-[12px] font-semibold text-[var(--cl-mute)]">
                  Después de leer estas observaciones, ¿cómo cambió tu urgencia? (opcional)
                </span>
                <div className="flex flex-wrap gap-2">
                  {([1, 2, 3, 4, 5] as const).map((level) => (
                    <button
                      key={level}
                      type="button"
                      aria-pressed={answers.urgenciaPosterior === level}
                      onClick={() =>
                        setAnswers((prev) => ({
                          ...prev,
                          urgenciaPosterior:
                            prev.urgenciaPosterior === level ? undefined : level,
                        }))
                      }
                      className={`min-h-[36px] min-w-[42px] rounded-[12px] border px-3 py-1 text-[12.5px] font-bold tabular-nums ${
                        answers.urgenciaPosterior === level
                          ? 'border-[var(--cl-blue)] bg-[var(--cl-blue)] text-white'
                          : 'cl-btn-outline'
                      }`}
                    >
                      {level}
                    </button>
                  ))}
                </div>
              </div>
            </section>
          )}

          <section className="cl-card space-y-3 p-4">
            <p className="text-[13px] text-[var(--cl-mute)]">
              La decisión es completamente tuya: puedes dejar pasar la compra, llevarla a tu lista
              de espera consciente o cerrar esta evaluación.
            </p>
            <div>
              <label
                htmlFor="ev-waitdays"
                className="mb-1 block text-[12px] font-semibold text-[var(--cl-mute)]"
              >
                Periodo libre de reflexión en lista de espera (días)
              </label>
              <input
                id="ev-waitdays"
                type="number"
                min="1"
                max="365"
                value={waitDays}
                onChange={(e) => setWaitDays(Number(e.target.value))}
                className="w-full rounded-[12px] border border-[var(--cl-line)] bg-[var(--cl-bg)] px-3 py-2 text-[13.5px]"
              />
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <button
                type="button"
                onClick={resetEvaluator}
                className="cl-btn-sec min-h-[44px] rounded-[14px] px-4 py-2.5 text-[13px] font-bold"
              >
                Cerrar sin guardar
              </button>
              <button
                type="button"
                onClick={handleSendToWaitlist}
                className="cl-grad flex min-h-[44px] items-center justify-center gap-1.5 rounded-[14px] px-4 py-2.5 text-[13px] font-bold text-white"
              >
                <Clock className="h-4 w-4" />
                <span>Guardar en lista de espera</span>
              </button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}

function SimilarityMatchCard({
  match,
  onGenerateWithGarment,
}: {
  match: SimilarGarmentMatch;
  onGenerateWithGarment: (garmentId: string) => void;
}) {
  const { garment, matchType, score, reasons } = match;
  const pct = Math.round(score * 100);

  return (
    <div className="cl-card flex gap-3 p-3.5">
      <GarmentThumbnail
        nombre={garment.nombre}
        categoria={garment.categoria}
        color={garment.color}
        thumb={garment.thumb}
        img={garment.img}
        fit="contain"
        className="h-[82px] w-[82px] shrink-0 rounded-[14px]"
      />
      <div className="flex min-w-0 flex-1 flex-col justify-between gap-1.5">
        <div className="space-y-0.5">
          <div className="flex items-center justify-between gap-2">
            <p className="truncate text-[13.5px] font-bold text-[var(--cl-ink)]">
              {garment.nombre}
            </p>
            <span
              className={`shrink-0 rounded-[8px] px-2 py-0.5 text-[10.5px] font-bold tabular-nums ${
                matchType === 'similar'
                  ? 'bg-[var(--cl-blue)]/15 text-[var(--cl-blue-ink)]'
                  : 'bg-[var(--cl-pur)]/15 text-[var(--cl-pur-ink)]'
              }`}
            >
              {matchType === 'similar' ? `Similar · ${pct}%` : `Alternativa · ${pct}%`}
            </span>
          </div>
          <p className="text-[12px] text-[var(--cl-mute)]">{reasons.join(' · ')}</p>
          <p className="text-[11.5px] font-semibold text-[var(--cl-blue-ink)] tabular-nums">
            {getUsesLast30Days(garment)} usos en 30 d · {garment.log.length} total
          </p>
        </div>
        <button
          type="button"
          onClick={() => onGenerateWithGarment(garment.id)}
          className="cl-btn-sec self-start rounded-[10px] px-3 py-1.5 text-[12px] font-bold"
        >
          Generar outfit con esta prenda
        </button>
      </div>
    </div>
  );
}

import { useCallback, useEffect, useRef, useState, type ChangeEvent, type ReactNode } from 'react';
import {
  BookOpen,
  Camera,
  Check,
  ChevronDown,
  Download,
  FlaskConical,
  ImagePlus,
  Loader2,
  Palette,
  Plus,
  RefreshCw,
  RotateCcw,
  Scissors,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  UserCheck,
  X,
} from 'lucide-react';
import {
  deleteGarmentImageFromDB,
  exportFullWorkspaceFromDB,
  loadGarmentImageFromDB,
  refImageStorageKey,
  saveGarmentImageToDB,
  validateAndSanitizeWorkspace,
} from '../../db/indexedDb';
import {
  ACCESSORY_PREFERENCES,
  AESTHETIC_DETAILS_AVOID,
  AESTHETIC_DETAILS_FAVORITE,
  AVOIDED_MATERIALS,
  CLIMATE_PREFERENCES,
  COLOR_SWATCHES,
  CUT_SILHOUETTE_OPTIONS,
  DRESSING_PRIORITIES,
  FAVORITE_PRINTS,
  FIT_OPTIONS,
  FOOTWEAR_PREFERENCES,
  HABITUAL_ACTIVITIES,
  NECKLINE_PREFERENCES,
  OCCASIONS,
  PREFERRED_MATERIALS,
  SLEEVE_PREFERENCES,
  STYLES,
  type AIConsentState,
  type ConsumeLessData,
  type CustomColorItem,
  type FitOption,
  type UserProfile,
  type VisualReferenceImage,
  type VisualStyleSummary,
} from '../../types/domain';
import { analyzeVisualReferencesWithAI, isAbortError } from '../../services/aiClient';
import {
  prepareGarmentPhoto,
  resolveImageAsDataUrl,
  type PreparedGarmentPhoto,
} from '../../utils/image';
import { CameraCaptureModal } from '../ui/CameraCaptureModal';
import { LoadingBanner } from '../ui/LoadingBanner';
import { ModalShell } from '../ui/ModalShell';

interface ProfileViewProps {
  data: ConsumeLessData;
  aiAvailable: boolean;
  onRequestConsent: (reason: string, onGranted: () => void) => void;
  onUpdateProfile: (profile: UserProfile) => void;
  onUpdateConsent: (consent: AIConsentState) => void;
  onUpdateVisualReferences: (refs: VisualReferenceImage[]) => void;
  onUpdateVisualSummary: (summary: VisualStyleSummary) => void;
  onImportData: (newData: ConsumeLessData) => Promise<void> | void;
  onSwitchToDemo: () => void;
  onResetDemo: () => void;
  onDeleteDemo: () => void;
  onDeleteAll: () => void;
  onToast: (msg: string) => void;
}

interface PromptDocEntry {
  id: string;
  nombre: string;
  tecnicas: string[];
  proposito: string;
}

type VisualSummaryListField =
  | 'patronesEsteticos'
  | 'colores'
  | 'cortesSiluetas'
  | 'accesorios'
  | 'tiposCombinaciones';

const VISUAL_SUMMARY_GROUPS: Array<{
  field: VisualSummaryListField;
  label: string;
  placeholder: string;
}> = [
  {
    field: 'patronesEsteticos',
    label: 'Patrones estéticos',
    placeholder: 'Ej. Minimalista relajado, Capas urbanas',
  },
  {
    field: 'colores',
    label: 'Paleta y colores predominantes',
    placeholder: 'Ej. Neutros cálidos, Azul marino',
  },
  {
    field: 'cortesSiluetas',
    label: 'Cortes y siluetas',
    placeholder: 'Ej. Tiro alto, Pantalón recto amplio',
  },
  {
    field: 'accesorios',
    label: 'Accesorios frecuentes',
    placeholder: 'Ej. Cinturón delgado, Bolso cruzado',
  },
  {
    field: 'tiposCombinaciones',
    label: 'Tipos de combinaciones',
    placeholder: 'Ej. Básico neutro con abrigo amplio',
  },
];

interface SectionAccordionProps {
  icon: ReactNode;
  title: string;
  subtitle: string;
  badge?: string;
  defaultOpen?: boolean;
  children: ReactNode;
}

function SectionAccordion({
  icon,
  title,
  subtitle,
  badge,
  defaultOpen = false,
  children,
}: SectionAccordionProps) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <section className="cl-card overflow-hidden">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="flex w-full items-center justify-between gap-3 p-4 text-left transition-colors hover:bg-[var(--cl-soft)]/50"
      >
        <div className="flex min-w-0 items-start gap-3">
          <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-[12px] bg-[var(--cl-soft)] text-[var(--cl-pur-ink)]">
            {icon}
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-[15.5px] font-bold text-[var(--cl-ink)]">{title}</h2>
              {badge && (
                <span className="rounded-full bg-[var(--cl-soft)] px-2.5 py-0.5 text-[11px] font-bold text-[var(--cl-pur-ink)]">
                  {badge}
                </span>
              )}
            </div>
            <p className="text-[12px] text-[var(--cl-mute)]">{subtitle}</p>
          </div>
        </div>
        <ChevronDown
          className={`h-5 w-5 shrink-0 text-[var(--cl-mute)] transition-transform ${
            open ? 'rotate-180' : ''
          }`}
        />
      </button>
      {open && (
        <div className="space-y-4 border-t border-[var(--cl-line)] p-4">{children}</div>
      )}
    </section>
  );
}

interface ChipMultiEditorProps {
  label: string;
  helper?: string;
  presets: readonly string[];
  selected: string[];
  placeholder: string;
  tone?: 'blue' | 'pur' | 'bad';
  onChange: (next: string[]) => void;
}

function ChipMultiEditor({
  label,
  helper,
  presets,
  selected,
  placeholder,
  tone = 'blue',
  onChange,
}: ChipMultiEditorProps) {
  const [customVal, setCustomVal] = useState('');
  const presetLower = new Set(presets.map((p) => p.toLowerCase()));
  const customSelected = selected.filter((s) => !presetLower.has(s.toLowerCase()));

  function toggleItem(item: string) {
    const exists = selected.some((s) => s.toLowerCase() === item.toLowerCase());
    if (exists) {
      onChange(selected.filter((s) => s.toLowerCase() !== item.toLowerCase()));
    } else {
      onChange([...selected, item].slice(0, 16));
    }
  }

  function handleAdd() {
    const clean = customVal.trim().slice(0, 45);
    if (!clean) return;
    if (!selected.some((s) => s.toLowerCase() === clean.toLowerCase())) {
      onChange([...selected, clean].slice(0, 16));
    }
    setCustomVal('');
  }

  const activeCls =
    tone === 'bad'
      ? 'border-[var(--cl-bad)] bg-[var(--cl-bad)] text-white'
      : tone === 'pur'
        ? 'border-[var(--cl-pur)] bg-[var(--cl-pur)] text-white'
        : 'border-[var(--cl-blue)] bg-[var(--cl-blue)] text-white';

  return (
    <div className="space-y-1.5">
      <div>
        <span className="block text-[12px] font-semibold text-[var(--cl-mute)]">{label}</span>
        {helper && <p className="text-[11.5px] text-[var(--cl-mute)]/90">{helper}</p>}
      </div>
      <div className="flex flex-wrap gap-1.5">
        {presets.map((item) => {
          const active = selected.some((s) => s.toLowerCase() === item.toLowerCase());
          return (
            <button
              key={item}
              type="button"
              aria-pressed={active}
              onClick={() => toggleItem(item)}
              className={`min-h-[34px] rounded-full border px-3 py-1 text-[12px] font-semibold transition-colors ${
                active
                  ? activeCls
                  : 'border-[var(--cl-line)] bg-[var(--cl-bg)] text-[var(--cl-ink)]'
              }`}
            >
              {item}
            </button>
          );
        })}
        {customSelected.map((item) => (
          <div key={item} className="inline-flex items-center">
            <button
              type="button"
              aria-pressed={true}
              onClick={() => toggleItem(item)}
              className={`min-h-[34px] rounded-l-full border border-r-0 px-3 py-1 text-[12px] font-semibold ${activeCls}`}
            >
              {item}
            </button>
            <button
              type="button"
              aria-label={`Quitar ${item}`}
              onClick={() => toggleItem(item)}
              className={`min-h-[34px] rounded-r-full border px-2 py-1 text-[12px] opacity-90 ${activeCls}`}
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        ))}
      </div>
      <div className="flex flex-wrap gap-2 pt-0.5">
        <input
          type="text"
          maxLength={45}
          value={customVal}
          onChange={(e) => setCustomVal(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              handleAdd();
            }
          }}
          placeholder={placeholder}
          aria-label={`Agregar opción personalizada en ${label}`}
          className="min-w-[180px] flex-1 rounded-[12px] border border-[var(--cl-line)] bg-[var(--cl-bg)] px-3 py-1.5 text-[12.5px]"
        />
        <button
          type="button"
          onClick={handleAdd}
          className="cl-btn-sec flex min-h-[36px] items-center gap-1 rounded-[12px] px-3 py-1 text-[12px] font-bold"
        >
          <Plus className="h-3.5 w-3.5" />
          <span>Agregar</span>
        </button>
      </div>
    </div>
  );
}

export function ProfileView({
  data,
  aiAvailable,
  onRequestConsent,
  onUpdateProfile,
  onUpdateConsent,
  onUpdateVisualReferences,
  onUpdateVisualSummary,
  onImportData,
  onSwitchToDemo,
  onResetDemo,
  onDeleteDemo,
  onDeleteAll,
  onToast,
}: ProfileViewProps) {
  const P = data.profile;
  const visualRefs = data.visualReferences || [];
  const visualSummary = data.visualSummary;

  const [importText, setImportText] = useState('');
  const [pendingBackup, setPendingBackup] = useState<ConsumeLessData | null>(null);
  const [confirmClearModal, setConfirmClearModal] = useState(false);
  const [confirmDemoModal, setConfirmDemoModal] = useState(false);
  const [confirmResetDemoModal, setConfirmResetDemoModal] = useState(false);
  const [confirmDeleteDemoModal, setConfirmDeleteDemoModal] = useState(false);
  const [docsOpen, setDocsOpen] = useState(false);
  const [promptDocs, setPromptDocs] = useState<PromptDocEntry[]>([]);
  const [loadingDocs, setLoadingDocs] = useState(false);
  const [docsError, setDocsError] = useState('');
  const [exporting, setExporting] = useState(false);
  const [importing, setImporting] = useState(false);

  // Inputs para estilos, colores y preferencias personalizados
  const [newStyleInput, setNewStyleInput] = useState('');
  const [newColorName, setNewColorName] = useState('');
  const [newColorHex, setNewColorHex] = useState('#5B6EF5');
  const [newPrefInput, setNewPrefInput] = useState('');

  // Estados de referencias visuales e IA
  const [uploadingRefs, setUploadingRefs] = useState(false);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [analyzingRefs, setAnalyzingRefs] = useState(false);
  const [refsError, setRefsError] = useState('');
  const [summaryDraftInputs, setSummaryDraftInputs] = useState<Record<string, string>>({});

  const refsAbortRef = useRef<AbortController | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      refsAbortRef.current?.abort();
    };
  }, []);

  const loadPromptDocs = useCallback(async () => {
    setLoadingDocs(true);
    setDocsError('');
    try {
      const res = await fetch('/api/prompts-doc');
      if (!res.ok) {
        throw new Error('No se pudo cargar la documentación desde el servidor.');
      }
      const json = await res.json();
      if (Array.isArray(json?.prompts)) {
        setPromptDocs(json.prompts);
      } else {
        throw new Error('Formato inesperado al consultar la documentación.');
      }
    } catch (err) {
      setDocsError(
        err instanceof Error
          ? err.message
          : 'No se pudo cargar la documentación interna.',
      );
    } finally {
      setLoadingDocs(false);
    }
  }, []);

  useEffect(() => {
    if (!docsOpen || promptDocs.length > 0 || loadingDocs) return;
    void loadPromptDocs();
  }, [docsOpen, promptDocs.length, loadingDocs, loadPromptDocs]);

  function toggleList<T extends string>(arr: T[], item: T): T[] {
    return arr.includes(item) ? arr.filter((x) => x !== item) : [...arr, item];
  }

  function toggleLikedColor(color: string) {
    const liked = toggleList(P.coloresFavoritos, color);
    const avoided = P.coloresEvitar.filter((c) => c !== color);
    onUpdateProfile({ ...P, coloresFavoritos: liked, coloresEvitar: avoided });
  }

  function toggleAvoidedColor(color: string) {
    const avoided = toggleList(P.coloresEvitar, color);
    const liked = P.coloresFavoritos.filter((c) => c !== color);
    onUpdateProfile({ ...P, coloresFavoritos: liked, coloresEvitar: avoided });
  }

  function handleAddCustomStyle() {
    const clean = newStyleInput.trim().slice(0, 32);
    if (!clean) return;
    const allKnown = [...STYLES, ...(P.estilosPersonalizados || [])];
    const existing = allKnown.find((s) => s.toLowerCase() === clean.toLowerCase());
    if (existing) {
      if (!P.estilos.includes(existing)) {
        onUpdateProfile({ ...P, estilos: [...P.estilos, existing] });
      }
      setNewStyleInput('');
      return;
    }
    onUpdateProfile({
      ...P,
      estilosPersonalizados: [...(P.estilosPersonalizados || []), clean],
      estilos: [...P.estilos, clean],
    });
    setNewStyleInput('');
  }

  function handleRemoveCustomStyle(styleName: string) {
    onUpdateProfile({
      ...P,
      estilosPersonalizados: (P.estilosPersonalizados || []).filter((s) => s !== styleName),
      estilos: P.estilos.filter((s) => s !== styleName),
    });
  }

  function handleAddCustomColor() {
    const clean = newColorName.trim().slice(0, 28);
    if (!clean) return;
    const existsStd = Object.keys(COLOR_SWATCHES).some(
      (c) => c.toLowerCase() === clean.toLowerCase(),
    );
    const existsCustom = (P.coloresPersonalizados || []).some(
      (c) => c.nombre.toLowerCase() === clean.toLowerCase(),
    );
    if (existsStd || existsCustom) {
      onToast('Ese color ya existe en tu paleta.');
      return;
    }
    const nextColor: CustomColorItem = {
      nombre: clean,
      hex: /^#[0-9A-Fa-f]{6}$/.test(newColorHex) ? newColorHex : '#5B6EF5',
    };
    onUpdateProfile({
      ...P,
      coloresPersonalizados: [...(P.coloresPersonalizados || []), nextColor],
      coloresFavoritos: P.coloresFavoritos.includes(clean)
        ? P.coloresFavoritos
        : [...P.coloresFavoritos, clean],
    });
    setNewColorName('');
  }

  function handleRemoveCustomColor(colorName: string) {
    onUpdateProfile({
      ...P,
      coloresPersonalizados: (P.coloresPersonalizados || []).filter(
        (c) => c.nombre !== colorName,
      ),
      coloresFavoritos: P.coloresFavoritos.filter((c) => c !== colorName),
      coloresEvitar: P.coloresEvitar.filter((c) => c !== colorName),
    });
  }

  function handleAddCustomPreference() {
    const clean = newPrefInput.trim().slice(0, 60);
    if (!clean) return;
    const current = P.preferenciasPersonalizadas || [];
    if (current.some((p) => p.toLowerCase() === clean.toLowerCase())) {
      setNewPrefInput('');
      return;
    }
    onUpdateProfile({
      ...P,
      preferenciasPersonalizadas: [...current, clean].slice(0, 16),
    });
    setNewPrefInput('');
  }

  function handleRemoveCustomPreference(pref: string) {
    onUpdateProfile({
      ...P,
      preferenciasPersonalizadas: (P.preferenciasPersonalizadas || []).filter(
        (p) => p !== pref,
      ),
    });
  }

  function handleToggleFitOption(opt: FitOption | 'Sin preferencia') {
    if (opt === 'Sin preferencia') {
      onUpdateProfile({ ...P, ajustesPreferidos: ['Sin preferencia'] });
      return;
    }
    const withoutNoPref = (P.ajustesPreferidos || []).filter(
      (f): f is FitOption => f !== 'Sin preferencia',
    );
    const exists = withoutNoPref.includes(opt);
    const next = exists
      ? withoutNoPref.filter((f) => f !== opt)
      : [...withoutNoPref, opt];
    onUpdateProfile({
      ...P,
      ajustesPreferidos: next.length > 0 ? next : ['Sin preferencia'],
    });
  }

  async function addPreparedVisualReference(prepared: PreparedGarmentPhoto) {
    if (visualRefs.length >= 10) {
      onToast('Puedes guardar hasta 10 fotografías de referencia visual.');
      return;
    }
    const id = `vr-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    await saveGarmentImageToDB(refImageStorageKey(id), prepared.dataUrl, data.mode);
    const item: VisualReferenceImage = {
      id,
      titulo: `Inspiración ${visualRefs.length + 1}`,
      img: null,
      thumb: prepared.thumbDataUrl,
      imgHash: prepared.hash,
      creadaEn: Date.now(),
    };
    onUpdateVisualReferences([...visualRefs, item]);
  }

  async function handleVisualRefsUpload(e: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;
    setRefsError('');
    setUploadingRefs(true);
    try {
      const availableSlots = Math.max(0, 10 - visualRefs.length);
      if (availableSlots === 0) {
        onToast('Límite de 10 fotografías de referencia alcanzado.');
        return;
      }
      const nextRefs: VisualReferenceImage[] = [...visualRefs];
      for (const file of files.slice(0, availableSlots)) {
        const prepared = await prepareGarmentPhoto(file);
        if (!mountedRef.current) return;
        const id = `vr-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
        await saveGarmentImageToDB(refImageStorageKey(id), prepared.dataUrl, data.mode);
        nextRefs.push({
          id,
          titulo: `Inspiración ${nextRefs.length + 1}`,
          img: null,
          thumb: prepared.thumbDataUrl,
          imgHash: prepared.hash,
          creadaEn: Date.now(),
        });
      }
      onUpdateVisualReferences(nextRefs);
      onToast('Referencias visuales agregadas (excluidas de tu armario y estadísticas).');
    } catch (err) {
      if (mountedRef.current) {
        setRefsError(
          err instanceof Error ? err.message : 'No se pudieron procesar las imágenes.',
        );
      }
    } finally {
      if (mountedRef.current) setUploadingRefs(false);
      e.target.value = '';
    }
  }

  async function handleDeleteVisualReference(id: string) {
    await deleteGarmentImageFromDB(refImageStorageKey(id), data.mode);
    onUpdateVisualReferences(visualRefs.filter((r) => r.id !== id));
  }

  async function runAnalyzeVisualRefs(consentedOverride?: boolean) {
    if (visualRefs.length === 0) return;
    refsAbortRef.current?.abort();
    const controller = new AbortController();
    refsAbortRef.current = controller;

    setRefsError('');
    setAnalyzingRefs(true);
    try {
      const loadedImages: string[] = [];
      for (const ref of visualRefs.slice(0, 5)) {
        const raw =
          (await loadGarmentImageFromDB(refImageStorageKey(ref.id), data.mode)) ||
          ref.img ||
          ref.thumb;
        const resolved = await resolveImageAsDataUrl(raw);
        if (resolved) loadedImages.push(resolved);
      }
      if (loadedImages.length === 0) {
        throw new Error('No se encontraron imágenes válidas para analizar.');
      }

      const result = await analyzeVisualReferencesWithAI({
        images: loadedImages,
        notes: [P.descripcionGustos, P.proporcionesNotas].filter(Boolean).join(' · '),
        consented: consentedOverride ?? true,
        signal: controller.signal,
      });

      if (!mountedRef.current || controller.signal.aborted) return;

      onUpdateVisualSummary({
        ...result,
        confirmado: false,
        actualizadoEn: Date.now(),
      });
      onToast('Análisis completado. Revisa, edita y confirma tu resumen de estilo.');
    } catch (err) {
      if (!mountedRef.current) return;
      if (isAbortError(err)) {
        setRefsError('Análisis de referencias cancelado.');
        return;
      }
      setRefsError(
        err instanceof Error
          ? err.message
          : 'No fue posible analizar tus referencias visuales con Gemini.',
      );
    } finally {
      if (refsAbortRef.current === controller) {
        refsAbortRef.current = null;
      }
      if (mountedRef.current) {
        setAnalyzingRefs(false);
      }
    }
  }

  function handleAnalyzeVisualRefsClick() {
    if (visualRefs.length === 0) {
      setRefsError('Sube al menos una imagen de inspiración antes de analizar.');
      return;
    }
    if (!aiAvailable) {
      setRefsError(
        'Gemini no está disponible en el servidor. Puedes añadir o editar manualmente tus patrones de estilo abajo.',
      );
      return;
    }
    if (!data.aiConsent.consented) {
      onRequestConsent('el análisis de tus referencias visuales de estilo', () => {
        void runAnalyzeVisualRefs(true);
      });
      return;
    }
    void runAnalyzeVisualRefs();
  }

  function handleAddSummaryChip(field: VisualSummaryListField) {
    const val = (summaryDraftInputs[field] || '').trim().slice(0, 70);
    if (!val) return;
    const current = visualSummary[field] || [];
    if (current.some((x) => x.toLowerCase() === val.toLowerCase())) {
      setSummaryDraftInputs((prev) => ({ ...prev, [field]: '' }));
      return;
    }
    onUpdateVisualSummary({
      ...visualSummary,
      [field]: [...current, val].slice(0, 12),
      actualizadoEn: Date.now(),
    });
    setSummaryDraftInputs((prev) => ({ ...prev, [field]: '' }));
  }

  function handleRemoveSummaryChip(field: VisualSummaryListField, value: string) {
    onUpdateVisualSummary({
      ...visualSummary,
      [field]: (visualSummary[field] || []).filter((x) => x !== value),
      actualizadoEn: Date.now(),
    });
  }

  async function handleExportFile() {
    setExporting(true);
    try {
      const fullBackup = await exportFullWorkspaceFromDB(data);
      const json = JSON.stringify(fullBackup, null, 2);
      const blob = new Blob([json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const dateSlug = new Date().toISOString().slice(0, 10);
      a.href = url;
      a.download = `consumeless-respaldo-${dateSlug}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      onToast('Archivo de respaldo descargado');
    } catch {
      onToast('No se pudo generar el archivo de respaldo.');
    } finally {
      setExporting(false);
    }
  }

  function tryParseBackup(rawJson: string) {
    try {
      const parsed = JSON.parse(rawJson);
      const check = validateAndSanitizeWorkspace(parsed, { resetConsent: true });
      if (!check.ok) {
        onToast(check.error);
        return;
      }
      setPendingBackup(check.data);
    } catch {
      onToast('El archivo o texto no tiene un formato JSON válido.');
    }
  }

  async function handleFileImport(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setImporting(true);
    try {
      const text = await file.text();
      tryParseBackup(text);
    } catch {
      onToast('No se pudo leer el archivo seleccionado.');
    } finally {
      setImporting(false);
      e.target.value = '';
    }
  }

  if (cameraOpen) {
    return (
      <CameraCaptureModal
        onCapture={(prepared) => {
          setCameraOpen(false);
          void addPreparedVisualReference(prepared);
        }}
        onClose={() => setCameraOpen(false)}
      />
    );
  }

  const allColors: Array<{ nombre: string; hex: string; custom: boolean }> = [
    ...Object.entries(COLOR_SWATCHES).map(([nombre, hex]) => ({
      nombre,
      hex,
      custom: false,
    })),
    ...(P.coloresPersonalizados || []).map((c) => ({
      nombre: c.nombre,
      hex: c.hex,
      custom: true,
    })),
  ];

  const hasSummaryContent =
    visualSummary.patronesEsteticos.length > 0 ||
    visualSummary.colores.length > 0 ||
    visualSummary.cortesSiluetas.length > 0 ||
    visualSummary.accesorios.length > 0 ||
    visualSummary.tiposCombinaciones.length > 0 ||
    Boolean(visualSummary.notas.trim());

  const countContextFilled = [
    P.nombre,
    P.estatura,
    P.estiloDeVida,
    P.climaPredominante,
    (P.actividadesHabituales || []).length > 0 ? 'x' : '',
  ].filter(Boolean).length;

  const countPaletteFilled =
    P.estilos.length +
    P.coloresFavoritos.length +
    (P.estampadosFavoritos || []).length;

  const countStructureFilled =
    (P.ajustesPreferidos || []).length +
    (P.cortesSiluetasPreferidos || []).length +
    (P.escotesPreferidos || []).length +
    (P.mangasPreferidas || []).length +
    (P.materialesPreferidos || []).length +
    (P.materialesEvitados || []).length;

  const countDetailsFilled =
    (P.calzadoPreferido || []).length +
    (P.accesoriosPreferidos || []).length +
    (P.detallesEsteticosFavoritos || []).length +
    (P.detallesEsteticosEvitar || []).length +
    P.ocasionesFrecuentes.length +
    (P.preferenciasPersonalizadas || []).length;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3.5">
          <div className="cl-grad grid h-16 w-16 shrink-0 place-items-center rounded-full text-[24px] font-extrabold text-white">
            {(P.nombre || 'C')[0].toUpperCase()}
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-[24px] font-extrabold tracking-tight text-[var(--cl-ink)]">
                Perfil y configuración
              </h1>
              {data.mode === 'demo' && (
                <span className="inline-flex items-center gap-1 rounded-full bg-[var(--cl-pur)]/15 px-2.5 py-0.5 text-[11px] font-bold text-[var(--cl-pur-ink)]">
                  <FlaskConical className="h-3 w-3" />
                  <span>Modo demostración</span>
                </span>
              )}
            </div>
            <p className="text-[13px] text-[var(--cl-mute)]">
              Todos los campos son 100% opcionales. Personaliza por secciones y guarda lo que te sea útil.
            </p>
          </div>
        </div>
      </div>

      {/* Sección 1: Contexto personal opcional */}
      <SectionAccordion
        icon={<UserCheck className="h-4 w-4" />}
        title="Contexto personal y rutina (opcional)"
        subtitle="Nombre, estatura, estilo de vida, clima predominante y actividades habituales."
        badge={countContextFilled > 0 ? `${countContextFilled} configurados` : undefined}
        defaultOpen={true}
      >
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label
              htmlFor="prof-name"
              className="mb-1 block text-[12px] font-semibold text-[var(--cl-mute)]"
            >
              Nombre o apodo (opcional)
            </label>
            <input
              id="prof-name"
              type="text"
              maxLength={40}
              value={P.nombre}
              onChange={(e) => onUpdateProfile({ ...P, nombre: e.target.value })}
              placeholder="¿Cómo prefieres que te saludemos?"
              className="w-full rounded-[12px] border border-[var(--cl-line)] bg-[var(--cl-bg)] px-3 py-2 text-[13.5px]"
            />
          </div>

          <div>
            <label
              htmlFor="prof-height"
              className="mb-1 block text-[12px] font-semibold text-[var(--cl-mute)]"
            >
              Estatura aproximada (opcional)
            </label>
            <input
              id="prof-height"
              type="text"
              maxLength={25}
              value={P.estatura || ''}
              onChange={(e) => onUpdateProfile({ ...P, estatura: e.target.value })}
              placeholder="Ej. 1.65 m (déjalo vacío si prefieres)"
              className="w-full rounded-[12px] border border-[var(--cl-line)] bg-[var(--cl-bg)] px-3 py-2 text-[13.5px]"
            />
          </div>

          <div className="sm:col-span-2">
            <label
              htmlFor="prof-lifestyle"
              className="mb-1 block text-[12px] font-semibold text-[var(--cl-mute)]"
            >
              Estilo de vida o rutina diaria (opcional)
            </label>
            <input
              id="prof-lifestyle"
              type="text"
              maxLength={120}
              value={P.estiloDeVida || ''}
              onChange={(e) => onUpdateProfile({ ...P, estiloDeVida: e.target.value })}
              placeholder="Ej. Estudiante universitaria, trabajo híbrido, caminatas y transporte público"
              className="w-full rounded-[12px] border border-[var(--cl-line)] bg-[var(--cl-bg)] px-3 py-2 text-[13.5px]"
            />
          </div>
        </div>

        <div>
          <span className="mb-1.5 block text-[12px] font-semibold text-[var(--cl-mute)]">
            Clima predominante donde vives (opcional)
          </span>
          <div className="flex flex-wrap gap-1.5">
            {CLIMATE_PREFERENCES.map((cl) => {
              const active = P.climaPredominante === cl;
              return (
                <button
                  key={cl}
                  type="button"
                  aria-pressed={active}
                  onClick={() =>
                    onUpdateProfile({
                      ...P,
                      climaPredominante: active ? '' : cl,
                    })
                  }
                  className={`min-h-[34px] rounded-full border px-3.5 py-1 text-[12.5px] font-semibold ${
                    active
                      ? 'border-[var(--cl-blue)] bg-[var(--cl-blue)] text-white'
                      : 'border-[var(--cl-line)] bg-[var(--cl-bg)] text-[var(--cl-ink)]'
                  }`}
                >
                  {cl}
                </button>
              );
            })}
          </div>
        </div>

        <ChipMultiEditor
          label="Actividades habituales (opcional)"
          presets={HABITUAL_ACTIVITIES}
          selected={P.actividadesHabituales || []}
          placeholder="Ej. Talleres de diseño, bicicleta, eventos culturales"
          onChange={(next) => onUpdateProfile({ ...P, actividadesHabituales: next })}
        />

        <p className="text-[11.5px] text-[var(--cl-mute)]">
          Ningún dato corporal es obligatorio ni se solicita peso. Esta información es completamente
          opcional para contextualizar recomendaciones si lo autorizas.
        </p>
      </SectionAccordion>

      {/* Sección 2: Estilos, paleta y estampados */}
      <SectionAccordion
        icon={<Palette className="h-4 w-4" />}
        title="Estilos, colores y estampados"
        subtitle="Estética personal, colores favoritos o a evitar y estampados preferidos."
        badge={countPaletteFilled > 0 ? `${countPaletteFilled} seleccionados` : undefined}
        defaultOpen={true}
      >
        <div>
          <span className="mb-1.5 block text-[12px] font-semibold text-[var(--cl-mute)]">
            Estilos con los que te identificas
          </span>
          <div className="flex flex-wrap gap-2">
            {STYLES.map((st) => {
              const active = P.estilos.includes(st);
              return (
                <button
                  key={st}
                  type="button"
                  aria-pressed={active}
                  onClick={() => onUpdateProfile({ ...P, estilos: toggleList(P.estilos, st) })}
                  className={`min-h-[34px] rounded-full border px-3.5 py-1 text-[12.5px] font-semibold ${
                    active
                      ? 'border-[var(--cl-blue)] bg-[var(--cl-blue)] text-white'
                      : 'border-[var(--cl-line)] bg-[var(--cl-bg)] text-[var(--cl-ink)]'
                  }`}
                >
                  {st}
                </button>
              );
            })}
            {(P.estilosPersonalizados || []).map((st) => {
              const active = P.estilos.includes(st);
              return (
                <div key={st} className="inline-flex items-center">
                  <button
                    type="button"
                    aria-pressed={active}
                    onClick={() => onUpdateProfile({ ...P, estilos: toggleList(P.estilos, st) })}
                    className={`min-h-[34px] rounded-l-full border border-r-0 px-3 py-1 text-[12.5px] font-semibold ${
                      active
                        ? 'border-[var(--cl-pur)] bg-[var(--cl-pur)] text-white'
                        : 'border-[var(--cl-line)] bg-[var(--cl-bg)] text-[var(--cl-ink)]'
                    }`}
                  >
                    {st}
                  </button>
                  <button
                    type="button"
                    aria-label={`Eliminar estilo personalizado ${st}`}
                    onClick={() => handleRemoveCustomStyle(st)}
                    className={`min-h-[34px] rounded-r-full border px-2 py-1 text-[12px] ${
                      active
                        ? 'border-[var(--cl-pur)] bg-[var(--cl-pur)]/90 text-white'
                        : 'border-[var(--cl-line)] bg-[var(--cl-bg)] text-[var(--cl-mute)]'
                    }`}
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              );
            })}
          </div>

          <div className="mt-2.5 flex flex-wrap gap-2">
            <input
              type="text"
              maxLength={32}
              value={newStyleInput}
              onChange={(e) => setNewStyleInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleAddCustomStyle();
                }
              }}
              placeholder="Agregar estilo propio (ej. Preppy, Grunge)"
              aria-label="Agregar estilo personalizado"
              className="min-w-[200px] flex-1 rounded-[12px] border border-[var(--cl-line)] bg-[var(--cl-bg)] px-3 py-2 text-[13px]"
            />
            <button
              type="button"
              onClick={handleAddCustomStyle}
              className="cl-btn-sec flex min-h-[38px] items-center gap-1 rounded-[12px] px-3.5 py-1.5 text-[12.5px] font-bold"
            >
              <Plus className="h-4 w-4" />
              <span>Agregar estilo</span>
            </button>
          </div>
        </div>

        <div>
          <span className="mb-1.5 block text-[12px] font-semibold text-[var(--cl-mute)]">
            Colores favoritos
          </span>
          <div className="flex flex-wrap gap-2">
            {allColors.map(({ nombre, hex }) => {
              const on = P.coloresFavoritos.includes(nombre);
              return (
                <button
                  key={`fav-${nombre}`}
                  type="button"
                  title={nombre}
                  aria-label={`Color favorito: ${nombre}`}
                  aria-pressed={on}
                  onClick={() => toggleLikedColor(nombre)}
                  style={{ backgroundColor: hex }}
                  className={`grid h-9 w-9 place-items-center rounded-full border-2 transition-transform ${
                    on
                      ? 'scale-105 border-[var(--cl-pur)] ring-2 ring-[var(--cl-pur)]/30'
                      : 'border-[var(--cl-line)]'
                  }`}
                >
                  {on && (
                    <Check className="h-4 w-4 text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.85)]" />
                  )}
                </button>
              );
            })}
          </div>
        </div>

        <div>
          <span className="mb-1.5 block text-[12px] font-semibold text-[var(--cl-mute)]">
            Colores que prefieres evitar
          </span>
          <div className="flex flex-wrap gap-2">
            {allColors.map(({ nombre, hex }) => {
              const on = P.coloresEvitar.includes(nombre);
              return (
                <button
                  key={`avoid-${nombre}`}
                  type="button"
                  title={nombre}
                  aria-label={`Evitar color: ${nombre}`}
                  aria-pressed={on}
                  onClick={() => toggleAvoidedColor(nombre)}
                  style={{ backgroundColor: hex }}
                  className={`grid h-9 w-9 place-items-center rounded-full border-2 transition-transform ${
                    on
                      ? 'scale-105 border-[var(--cl-bad)] ring-2 ring-[var(--cl-bad)]/30'
                      : 'border-[var(--cl-line)]'
                  }`}
                >
                  {on && (
                    <Check className="h-4 w-4 text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.85)]" />
                  )}
                </button>
              );
            })}
          </div>
        </div>

        <div className="space-y-2 rounded-[14px] bg-[var(--cl-soft)] p-3">
          <span className="block text-[12px] font-semibold text-[var(--cl-ink)]">
            Agregar color personalizado a tu paleta
          </span>
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="color"
              value={newColorHex}
              onChange={(e) => setNewColorHex(e.target.value)}
              aria-label="Seleccionar tono del color personalizado"
              className="h-9 w-11 cursor-pointer rounded-[10px] border border-[var(--cl-line)] bg-[var(--cl-card)] p-0.5"
            />
            <input
              type="text"
              maxLength={28}
              value={newColorName}
              onChange={(e) => setNewColorName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleAddCustomColor();
                }
              }}
              placeholder="Ej. Terracota, Olivo, Vino"
              aria-label="Nombre del color personalizado"
              className="min-w-[160px] flex-1 rounded-[12px] border border-[var(--cl-line)] bg-[var(--cl-card)] px-3 py-2 text-[13px]"
            />
            <button
              type="button"
              onClick={handleAddCustomColor}
              className="cl-btn-sec flex min-h-[38px] items-center gap-1 rounded-[12px] px-3.5 py-1.5 text-[12.5px] font-bold"
            >
              <Plus className="h-4 w-4" />
              <span>Agregar color</span>
            </button>
          </div>
          {(P.coloresPersonalizados || []).length > 0 && (
            <div className="flex flex-wrap gap-1.5 pt-1">
              {(P.coloresPersonalizados || []).map((c) => (
                <span
                  key={c.nombre}
                  className="inline-flex items-center gap-1.5 rounded-full border border-[var(--cl-line)] bg-[var(--cl-card)] px-2.5 py-1 text-[12px] font-semibold text-[var(--cl-ink)]"
                >
                  <span
                    className="h-3 w-3 rounded-full border border-black/15"
                    style={{ backgroundColor: c.hex }}
                  />
                  <span>{c.nombre}</span>
                  <button
                    type="button"
                    aria-label={`Quitar color ${c.nombre}`}
                    onClick={() => handleRemoveCustomColor(c.nombre)}
                    className="text-[var(--cl-mute)] hover:text-[var(--cl-bad)]"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </span>
              ))}
            </div>
          )}
        </div>

        <ChipMultiEditor
          label="Estampados favoritos (opcional)"
          presets={FAVORITE_PRINTS}
          selected={P.estampadosFavoritos || []}
          placeholder="Ej. Vichy, Animal print discreto"
          tone="pur"
          onChange={(next) => onUpdateProfile({ ...P, estampadosFavoritos: next })}
        />
      </SectionAccordion>

      {/* Sección 3: Telas, cortes, escotes, mangas y ajuste */}
      <SectionAccordion
        icon={<Scissors className="h-4 w-4" />}
        title="Telas, cortes, escotes, mangas y ajuste"
        subtitle="Prioridad al vestir, siluetas cómodas y materiales preferidos o a evitar."
        badge={countStructureFilled > 0 ? `${countStructureFilled} selecciones` : undefined}
        defaultOpen={false}
      >
        <div>
          <span className="mb-1 block text-[12px] font-semibold text-[var(--cl-mute)]">
            Ajuste preferido (puedes seleccionar varios según la prenda; «Sin preferencia» es excluyente)
          </span>
          <div className="flex flex-wrap gap-2">
            {([...FIT_OPTIONS, 'Sin preferencia'] as const).map((fit) => {
              const active = (P.ajustesPreferidos || []).includes(fit);
              return (
                <button
                  key={fit}
                  type="button"
                  aria-pressed={active}
                  onClick={() => handleToggleFitOption(fit)}
                  className={`min-h-[34px] rounded-full border px-3.5 py-1 text-[12.5px] font-semibold ${
                    active
                      ? 'border-[var(--cl-blue)] bg-[var(--cl-blue)] text-white'
                      : 'border-[var(--cl-line)] bg-[var(--cl-bg)] text-[var(--cl-ink)]'
                  }`}
                >
                  {fit}
                </button>
              );
            })}
          </div>
        </div>

        <div>
          <span className="mb-1.5 block text-[12px] font-semibold text-[var(--cl-mute)]">
            ¿Qué priorizas al vestir?
          </span>
          <div className="flex flex-wrap gap-2">
            {DRESSING_PRIORITIES.map((prio) => {
              const active = P.prioridadVestir === prio;
              return (
                <button
                  key={prio}
                  type="button"
                  aria-pressed={active}
                  onClick={() => onUpdateProfile({ ...P, prioridadVestir: prio })}
                  className={`min-h-[34px] rounded-full border px-3.5 py-1 text-[12.5px] font-semibold ${
                    active
                      ? 'border-[var(--cl-pur)] bg-[var(--cl-pur)] text-white'
                      : 'border-[var(--cl-line)] bg-[var(--cl-bg)] text-[var(--cl-ink)]'
                  }`}
                >
                  {prio}
                </button>
              );
            })}
          </div>
        </div>

        <ChipMultiEditor
          label="Cortes y siluetas que disfrutas (opcional)"
          presets={CUT_SILHOUETTE_OPTIONS}
          selected={P.cortesSiluetasPreferidos || []}
          placeholder="Ej. Pantalón palazzo, Blazer relajado"
          onChange={(next) => onUpdateProfile({ ...P, cortesSiluetasPreferidos: next })}
        />

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <ChipMultiEditor
            label="Tipos de escote o cuello preferidos"
            presets={NECKLINE_PREFERENCES}
            selected={P.escotesPreferidos || []}
            placeholder="Ej. Cuello polo, Escote asimétrico"
            onChange={(next) => onUpdateProfile({ ...P, escotesPreferidos: next })}
          />
          <ChipMultiEditor
            label="Tipos de mangas preferidas"
            presets={SLEEVE_PREFERENCES}
            selected={P.mangasPreferidas || []}
            placeholder="Ej. Manga abullonada sutil, Puño doblado"
            onChange={(next) => onUpdateProfile({ ...P, mangasPreferidas: next })}
          />
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <ChipMultiEditor
            label="Telas y materiales preferidos"
            helper="Cuando una prenda no tenga material registrado, Gemini no supondrá su composición."
            presets={PREFERRED_MATERIALS}
            selected={P.materialesPreferidos || []}
            placeholder="Ej. Bambú, Tencel, Franela suave"
            tone="pur"
            onChange={(next) => onUpdateProfile({ ...P, materialesPreferidos: next })}
          />
          <ChipMultiEditor
            label="Telas o materiales que prefieres evitar"
            presets={AVOIDED_MATERIALS}
            selected={P.materialesEvitados || []}
            placeholder="Ej. Lentejuelas rígidas, Nylon caluroso"
            tone="bad"
            onChange={(next) => onUpdateProfile({ ...P, materialesEvitados: next })}
          />
        </div>
      </SectionAccordion>

      {/* Sección 4: Calzado, accesorios, detalles y gustos libres */}
      <SectionAccordion
        icon={<Sparkles className="h-4 w-4" />}
        title="Calzado, accesorios, detalles y gustos libres"
        subtitle="Detalles que te atraen o prefieres evitar, ocasiones frecuentes y descripción abierta."
        badge={countDetailsFilled > 0 ? `${countDetailsFilled} selecciones` : undefined}
        defaultOpen={false}
      >
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <ChipMultiEditor
            label="Calzado preferido"
            presets={FOOTWEAR_PREFERENCES}
            selected={P.calzadoPreferido || []}
            placeholder="Ej. Alpargatas, Zapatos Oxford"
            onChange={(next) => onUpdateProfile({ ...P, calzadoPreferido: next })}
          />
          <ChipMultiEditor
            label="Accesorios preferidos"
            presets={ACCESSORY_PREFERENCES}
            selected={P.accesoriosPreferidos || []}
            placeholder="Ej. Lentes clásicos, Gorra minimalista"
            onChange={(next) => onUpdateProfile({ ...P, accesoriosPreferidos: next })}
          />
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <ChipMultiEditor
            label="Detalles estéticos que te gustan"
            presets={AESTHETIC_DETAILS_FAVORITE}
            selected={P.detallesEsteticosFavoritos || []}
            placeholder="Ej. Pinzas frontales, Texturas tejidas"
            tone="pur"
            onChange={(next) => onUpdateProfile({ ...P, detallesEsteticosFavoritos: next })}
          />
          <ChipMultiEditor
            label="Detalles estéticos que prefieres evitar"
            presets={AESTHETIC_DETAILS_AVOID}
            selected={P.detallesEsteticosEvitar || []}
            placeholder="Ej. Estampados neón, Pedrería pesada"
            tone="bad"
            onChange={(next) => onUpdateProfile({ ...P, detallesEsteticosEvitar: next })}
          />
        </div>

        <div>
          <span className="mb-1.5 block text-[12px] font-semibold text-[var(--cl-mute)]">
            Ocasiones frecuentes
          </span>
          <div className="flex flex-wrap gap-2">
            {OCCASIONS.map((occ) => {
              const active = P.ocasionesFrecuentes.includes(occ);
              return (
                <button
                  key={occ}
                  type="button"
                  aria-pressed={active}
                  onClick={() =>
                    onUpdateProfile({
                      ...P,
                      ocasionesFrecuentes: toggleList(P.ocasionesFrecuentes, occ),
                    })
                  }
                  className={`min-h-[34px] rounded-full border px-3.5 py-1 text-[12.5px] font-semibold ${
                    active
                      ? 'border-[var(--cl-blue)] bg-[var(--cl-blue)] text-white'
                      : 'border-[var(--cl-line)] bg-[var(--cl-bg)] text-[var(--cl-ink)]'
                  }`}
                >
                  {occ}
                </button>
              );
            })}
          </div>
        </div>

        <div>
          <span className="mb-1.5 block text-[12px] font-semibold text-[var(--cl-mute)]">
            Reglas o preferencias puntuales propias (opcional)
          </span>
          {(P.preferenciasPersonalizadas || []).length > 0 && (
            <div className="mb-2 flex flex-wrap gap-1.5">
              {(P.preferenciasPersonalizadas || []).map((pref) => (
                <span
                  key={pref}
                  className="inline-flex items-center gap-1.5 rounded-full bg-[var(--cl-pur)]/12 px-3 py-1 text-[12px] font-semibold text-[var(--cl-pur-ink)]"
                >
                  <span>{pref}</span>
                  <button
                    type="button"
                    aria-label={`Quitar preferencia ${pref}`}
                    onClick={() => handleRemoveCustomPreference(pref)}
                    className="hover:text-[var(--cl-bad)]"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </span>
              ))}
            </div>
          )}
          <div className="flex flex-wrap gap-2">
            <input
              type="text"
              maxLength={60}
              value={newPrefInput}
              onChange={(e) => setNewPrefInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleAddCustomPreference();
                }
              }}
              placeholder="Ej. Priorizar capas para salones fríos, Calzado cómodo para caminar"
              aria-label="Agregar preferencia personalizada"
              className="min-w-[200px] flex-1 rounded-[12px] border border-[var(--cl-line)] bg-[var(--cl-bg)] px-3 py-2 text-[13px]"
            />
            <button
              type="button"
              onClick={handleAddCustomPreference}
              className="cl-btn-sec flex min-h-[38px] items-center gap-1 rounded-[12px] px-3.5 py-1.5 text-[12.5px] font-bold"
            >
              <Plus className="h-4 w-4" />
              <span>Agregar</span>
            </button>
          </div>
        </div>

        <div>
          <label
            htmlFor="prof-gustos"
            className="mb-1 block text-[12px] font-semibold text-[var(--cl-mute)]"
          >
            Descripción libre de tus gustos personales (opcional)
          </label>
          <textarea
            id="prof-gustos"
            maxLength={500}
            value={P.descripcionGustos || ''}
            onChange={(e) => onUpdateProfile({ ...P, descripcionGustos: e.target.value })}
            placeholder="Cuéntanos con tus propias palabras qué te hace sentir a gusto al vestir o qué combinaciones disfrutas repetir."
            rows={2}
            className="w-full rounded-[12px] border border-[var(--cl-line)] bg-[var(--cl-bg)] px-3 py-2 text-[13px]"
          />
        </div>

        <div>
          <label
            htmlFor="prof-body"
            className="mb-1 block text-[12px] font-semibold text-[var(--cl-mute)]"
          >
            Notas específicas sobre ajuste o silueta por tipo de prenda (opcional)
          </label>
          <textarea
            id="prof-body"
            maxLength={300}
            value={P.proporcionesNotas}
            onChange={(e) => onUpdateProfile({ ...P, proporcionesNotas: e.target.value })}
            placeholder="Ej. Prefiero pantalones holgados y camisas regulares, tiros altos o mangas amplias."
            rows={2}
            className="w-full rounded-[12px] border border-[var(--cl-line)] bg-[var(--cl-bg)] px-3 py-2 text-[13px]"
          />
        </div>
      </SectionAccordion>

      {/* Sección 5: Referencias visuales de estilo */}
      <SectionAccordion
        icon={<ImagePlus className="h-4 w-4" />}
        title="Referencias visuales de estilo (opcional)"
        subtitle="Sube fotos de inspiración sin mezclarlas con tu armario ni tus estadísticas."
        badge={
          visualRefs.length > 0
            ? `${visualRefs.length} ${visualRefs.length === 1 ? 'foto' : 'fotos'}`
            : visualSummary.confirmado
              ? 'Confirmado'
              : undefined
        }
        defaultOpen={visualRefs.length > 0 || hasSummaryContent}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-[12.5px] text-[var(--cl-mute)]">
            <strong>No se añaden a tu armario ni alteran tus estadísticas</strong>; solo sirven para
            personalizar cómo combinar tus prendas actuales.
          </p>
          {visualSummary.confirmado && (
            <span className="inline-flex items-center gap-1 rounded-full bg-[var(--cl-ok)]/15 px-3 py-1 text-[11.5px] font-bold text-[var(--cl-ok)]">
              <Check className="h-3.5 w-3.5" />
              <span>Confirmado en outfits</span>
            </span>
          )}
        </div>

        <div className="flex flex-wrap gap-2">
          <label
            className={`cl-btn-sec flex min-h-[42px] cursor-pointer items-center gap-1.5 rounded-[12px] px-3.5 py-2 text-[12.5px] font-bold ${
              uploadingRefs || visualRefs.length >= 10 ? 'pointer-events-none opacity-60' : ''
            }`}
          >
            {uploadingRefs ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <ImagePlus className="h-4 w-4" />
            )}
            <span>{uploadingRefs ? 'Optimizando fotos…' : 'Subir fotos de inspiración'}</span>
            <input
              type="file"
              accept="image/*"
              multiple
              disabled={uploadingRefs || visualRefs.length >= 10}
              hidden
              onChange={(e) => void handleVisualRefsUpload(e)}
            />
          </label>

          <button
            type="button"
            disabled={uploadingRefs || visualRefs.length >= 10}
            onClick={() => setCameraOpen(true)}
            className="cl-btn-outline flex min-h-[42px] items-center gap-1.5 rounded-[12px] px-3.5 py-2 text-[12.5px] font-semibold disabled:opacity-60"
          >
            <Camera className="h-4 w-4 text-[var(--cl-blue-ink)]" />
            <span>Cámara</span>
          </button>

          {visualRefs.length > 0 && (
            <button
              type="button"
              disabled={analyzingRefs}
              onClick={handleAnalyzeVisualRefsClick}
              className="cl-grad flex min-h-[42px] items-center gap-1.5 rounded-[12px] px-4 py-2 text-[12.5px] font-bold text-white disabled:opacity-65"
            >
              {analyzingRefs ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Sparkles className="h-4 w-4" />
              )}
              <span>
                {analyzingRefs
                  ? 'Analizando inspiración…'
                  : 'Analizar referencias con Gemini'}
              </span>
            </button>
          )}
        </div>

        {uploadingRefs && (
          <LoadingBanner
            compact
            title="Optimizando referencias visuales…"
            description="Eliminando metadatos EXIF y generando miniaturas locales."
          />
        )}

        {analyzingRefs && (
          <LoadingBanner
            compact
            title="Analizando patrones estéticos con Gemini…"
            description="Identificando colores, cortes, accesorios y tipos de combinaciones de tus imágenes de inspiración."
            onCancel={() => refsAbortRef.current?.abort()}
          />
        )}

        {refsError && (
          <div className="rounded-[12px] border border-[var(--cl-bad)]/40 bg-[var(--cl-bad)]/10 p-3 text-[12.5px] text-[var(--cl-ink)]">
            <p className="font-semibold text-[var(--cl-bad)]">{refsError}</p>
          </div>
        )}

        {visualRefs.length > 0 && (
          <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-5">
            {visualRefs.map((ref) => (
              <div
                key={ref.id}
                className="relative overflow-hidden rounded-[12px] border border-[var(--cl-line)] bg-[var(--cl-soft)]"
              >
                <div className="aspect-[4/5] w-full p-1">
                  <img
                    src={ref.thumb || ref.img || ''}
                    alt={ref.titulo}
                    loading="lazy"
                    className="h-full w-full object-contain"
                  />
                </div>
                <button
                  type="button"
                  aria-label={`Quitar ${ref.titulo}`}
                  onClick={() => void handleDeleteVisualReference(ref.id)}
                  className="absolute top-1.5 right-1.5 grid h-7 w-7 place-items-center rounded-full bg-black/65 text-white hover:bg-[var(--cl-bad)]"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}

        {(hasSummaryContent || visualRefs.length > 0) && (
          <div className="space-y-3 rounded-[14px] border border-[var(--cl-line)] bg-[var(--cl-bg)] p-3.5">
            <div>
              <h3 className="text-[14px] font-bold text-[var(--cl-ink)]">
                Resumen editable de estilo visual
              </h3>
              <p className="text-[12px] text-[var(--cl-mute)]">
                Confirma o ajusta los elementos detectados antes de usarlos en el generador de outfits.
              </p>
            </div>

            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {VISUAL_SUMMARY_GROUPS.map(({ field, label, placeholder }) => {
                const items = visualSummary[field] || [];
                return (
                  <div
                    key={field}
                    className="space-y-1.5 rounded-[12px] border border-[var(--cl-line)] bg-[var(--cl-card)] p-2.5"
                  >
                    <span className="block text-[12px] font-bold text-[var(--cl-ink)]">
                      {label}
                    </span>
                    {items.length > 0 ? (
                      <div className="flex flex-wrap gap-1.5">
                        {items.map((item) => (
                          <span
                            key={item}
                            className="inline-flex items-center gap-1 rounded-full bg-[var(--cl-soft)] px-2.5 py-0.5 text-[11.5px] font-semibold text-[var(--cl-ink)]"
                          >
                            <span>{item}</span>
                            <button
                              type="button"
                              aria-label={`Quitar ${item} de ${label}`}
                              onClick={() => handleRemoveSummaryChip(field, item)}
                              className="text-[var(--cl-mute)] hover:text-[var(--cl-bad)]"
                            >
                              <X className="h-3 w-3" />
                            </button>
                          </span>
                        ))}
                      </div>
                    ) : (
                      <p className="text-[11.5px] text-[var(--cl-mute)]">Sin elementos todavía.</p>
                    )}
                    <div className="flex gap-1.5 pt-1">
                      <input
                        type="text"
                        maxLength={70}
                        value={summaryDraftInputs[field] || ''}
                        onChange={(e) =>
                          setSummaryDraftInputs((prev) => ({ ...prev, [field]: e.target.value }))
                        }
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleAddSummaryChip(field);
                          }
                        }}
                        placeholder={placeholder}
                        className="min-w-0 flex-1 rounded-[10px] border border-[var(--cl-line)] bg-[var(--cl-bg)] px-2.5 py-1 text-[12px]"
                      />
                      <button
                        type="button"
                        aria-label={`Añadir a ${label}`}
                        onClick={() => handleAddSummaryChip(field)}
                        className="cl-btn-sec rounded-[10px] px-2.5 py-1 text-[12px] font-bold"
                      >
                        +
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            <div>
              <label
                htmlFor="vis-summary-notes"
                className="mb-1 block text-[12px] font-semibold text-[var(--cl-mute)]"
              >
                Síntesis y notas sobre cómo aplicar esta inspiración en tu armario
              </label>
              <textarea
                id="vis-summary-notes"
                rows={2}
                maxLength={350}
                value={visualSummary.notas}
                onChange={(e) =>
                  onUpdateVisualSummary({
                    ...visualSummary,
                    notas: e.target.value,
                    actualizadoEn: Date.now(),
                  })
                }
                placeholder="Ej. Me atraen las combinaciones limpias en tonos neutros con una pieza exterior estructurada."
                className="w-full rounded-[12px] border border-[var(--cl-line)] bg-[var(--cl-card)] px-3 py-2 text-[12.5px]"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  onUpdateVisualSummary({
                    ...visualSummary,
                    confirmado: !visualSummary.confirmado,
                    actualizadoEn: Date.now(),
                  });
                  onToast(
                    !visualSummary.confirmado
                      ? 'Preferencias visuales confirmadas para personalizar tus outfits'
                      : 'Preferencias visuales pausadas temporalmente',
                  );
                }}
                className={`flex min-h-[40px] items-center gap-1.5 rounded-[12px] px-4 py-2 text-[12.5px] font-bold ${
                  visualSummary.confirmado
                    ? 'cl-btn-sec border border-[var(--cl-ok)]/40 text-[var(--cl-ok)]'
                    : 'cl-grad text-white'
                }`}
              >
                <Check className="h-4 w-4" />
                <span>
                  {visualSummary.confirmado
                    ? 'Confirmado (clic para pausar)'
                    : 'Confirmar preferencias visuales'}
                </span>
              </button>
            </div>
          </div>
        )}
      </SectionAccordion>

      {/* Sección 6: Configuración de apariencia y Modo Demostración */}
      <section className="cl-card space-y-4 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <FlaskConical className="h-5 w-5 text-[var(--cl-pur-ink)]" />
            <h2 className="text-[16px] font-bold text-[var(--cl-ink)]">
              Configuración y modo de demostración
            </h2>
          </div>
          <span
            className={`rounded-full px-3 py-1 text-[11.5px] font-bold ${
              data.mode === 'demo'
                ? 'bg-[var(--cl-pur)]/15 text-[var(--cl-pur-ink)]'
                : 'bg-[var(--cl-ok)]/15 text-[var(--cl-ok)]'
            }`}
          >
            {data.mode === 'demo' ? 'Espacio Demo: Sofía Martínez' : 'Espacio Real Activo'}
          </span>
        </div>

        <div className="space-y-3 rounded-[14px] border border-[var(--cl-line)] bg-[var(--cl-soft)] p-3.5">
          <div className="space-y-1">
            <p className="text-[13px] font-bold text-[var(--cl-ink)]">
              Espacio de demostración independiente
            </p>
            <p className="text-[12.5px] text-[var(--cl-mute)]">
              Prueba ConsumeLess con el perfil ficticio de <strong>Sofía Martínez</strong> (25 prendas con
              fotografías, historial de uso variado, outfits guardados, evaluaciones y lista de espera).
              Tus prendas y registros reales permanecen guardados aparte y nunca se sobrescriben al
              explorar, editar o eliminar la demostración.
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            {data.mode === 'real' ? (
              <button
                type="button"
                onClick={() => setConfirmDemoModal(true)}
                className="cl-grad flex min-h-[40px] items-center gap-1.5 rounded-[12px] px-4 py-2 text-[12.5px] font-bold text-white"
              >
                <FlaskConical className="h-4 w-4" />
                <span>Cargar modo demostración</span>
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => setConfirmResetDemoModal(true)}
                  className="cl-btn-sec flex min-h-[40px] items-center gap-1.5 rounded-[12px] px-3.5 py-2 text-[12.5px] font-bold"
                >
                  <RotateCcw className="h-4 w-4" />
                  <span>Restablecer datos de demostración</span>
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDeleteDemoModal(true)}
                  className="cl-btn-outline flex min-h-[40px] items-center gap-1.5 rounded-[12px] border-[var(--cl-bad)]/50 px-3.5 py-2 text-[12.5px] font-bold text-[var(--cl-bad)]"
                >
                  <Trash2 className="h-4 w-4" />
                  <span>Eliminar demostración y volver a mi espacio real</span>
                </button>
              </>
            )}
          </div>
        </div>

        <div>
          <span className="mb-1.5 block text-[12px] font-semibold text-[var(--cl-mute)]">
            Apariencia
          </span>
          <div className="flex flex-wrap gap-2">
            {(
              [
                { id: 'auto', label: 'Sistema' },
                { id: 'light', label: 'Claro' },
                { id: 'dark', label: 'Oscuro' },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                aria-pressed={P.tema === t.id}
                onClick={() => onUpdateProfile({ ...P, tema: t.id })}
                className={`min-h-[36px] rounded-full border px-3.5 py-1.5 text-[12.5px] font-semibold ${
                  P.tema === t.id
                    ? 'border-[var(--cl-blue)] bg-[var(--cl-blue)] text-white'
                    : 'border-[var(--cl-line)] bg-[var(--cl-bg)] text-[var(--cl-ink)]'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center justify-between gap-3">
          <span className="text-[13.5px] text-[var(--cl-ink)]">
            Mostrar avisos suaves de revisión en lista de espera
          </span>
          <button
            type="button"
            role="switch"
            aria-checked={P.recordatorios}
            aria-label="Mostrar avisos de lista de espera"
            onClick={() => onUpdateProfile({ ...P, recordatorios: !P.recordatorios })}
            className={`relative h-7 w-12 shrink-0 rounded-full transition-colors ${
              P.recordatorios ? 'bg-[var(--cl-pur)]' : 'bg-[var(--cl-line)]'
            }`}
          >
            <span
              className={`absolute top-1 left-1 h-5 w-5 rounded-full bg-white transition-transform ${
                P.recordatorios ? 'translate-x-5' : 'translate-x-0'
              }`}
            />
          </button>
        </div>
      </section>

      {/* Sección 7: Privacidad, IA y respaldos */}
      <section className="cl-card space-y-3 p-4">
        <div className="flex items-center gap-2">
          <ShieldCheck className="h-5 w-5 text-[var(--cl-pur-ink)]" />
          <h2 className="text-[16px] font-bold text-[var(--cl-ink)]">
            Privacidad, IA y respaldos locales
          </h2>
        </div>

        <p className="text-[12.5px] text-[var(--cl-mute)]">
          Tus prendas, referencias visuales, fotografías (sin metadatos EXIF), historial,
          evaluaciones y lista de espera se guardan localmente en IndexedDB dentro de tu navegador.
        </p>

        <div className="flex items-center justify-between gap-3 rounded-[14px] bg-[var(--cl-soft)] p-3">
          <span className="text-[13px] font-semibold text-[var(--cl-ink)]">
            Autorizar envío de consultas e imágenes optimizadas a Gemini
          </span>
          <button
            type="button"
            role="switch"
            aria-checked={data.aiConsent.consented}
            aria-label="Autorizar uso de Gemini"
            onClick={() =>
              onUpdateConsent({
                ...data.aiConsent,
                consented: !data.aiConsent.consented,
                consentedAt: !data.aiConsent.consented ? Date.now() : null,
              })
            }
            className={`relative h-7 w-12 shrink-0 rounded-full transition-colors ${
              data.aiConsent.consented ? 'bg-[var(--cl-pur)]' : 'bg-[var(--cl-line)]'
            }`}
          >
            <span
              className={`absolute top-1 left-1 h-5 w-5 rounded-full bg-white transition-transform ${
                data.aiConsent.consented ? 'translate-x-5' : 'translate-x-0'
              }`}
            />
          </button>
        </div>

        {data.aiConsent.consented && (
          <label className="flex cursor-pointer items-center gap-2.5 text-[13px] text-[var(--cl-ink)]">
            <input
              type="checkbox"
              checked={data.aiConsent.includeProfileInAI}
              onChange={(e) =>
                onUpdateConsent({
                  ...data.aiConsent,
                  includeProfileInAI: e.target.checked,
                })
              }
              className="h-4 w-4 accent-[var(--cl-pur)]"
            />
            <span>
              Compartir mis preferencias (telas, cortes, colores, gustos, contexto opcional y
              referencias confirmadas) con Gemini
            </span>
          </label>
        )}

        <div className="flex flex-wrap gap-2 pt-1">
          <button
            type="button"
            disabled={exporting}
            onClick={handleExportFile}
            className="cl-btn-sec flex min-h-[40px] items-center gap-1.5 rounded-[12px] px-3.5 py-2 text-[12.5px] font-bold disabled:opacity-65"
          >
            {exporting ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Download className="h-4 w-4" />
            )}
            <span>{exporting ? 'Preparando respaldo…' : 'Exportar respaldo (.json)'}</span>
          </button>

          <label
            className={`cl-btn-outline flex min-h-[40px] cursor-pointer items-center gap-1.5 rounded-[12px] px-3.5 py-2 text-[12.5px] font-bold ${
              importing ? 'pointer-events-none opacity-65' : ''
            }`}
          >
            {importing ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Upload className="h-4 w-4" />
            )}
            <span>{importing ? 'Leyendo respaldo…' : 'Importar respaldo (.json)'}</span>
            <input
              type="file"
              accept=".json,application/json"
              disabled={importing}
              hidden
              onChange={handleFileImport}
            />
          </label>

          <button
            type="button"
            onClick={() => setConfirmClearModal(true)}
            className="flex min-h-[40px] items-center gap-1.5 rounded-[12px] border border-[var(--cl-bad)] px-3.5 py-2 text-[12.5px] font-bold text-[var(--cl-bad)]"
          >
            <Trash2 className="h-4 w-4" />
            <span>Eliminar mis datos reales</span>
          </button>
        </div>

        {(exporting || importing) && (
          <LoadingBanner
            compact
            title={
              exporting
                ? 'Empaquetando tu respaldo completo…'
                : 'Validando respaldo e imágenes…'
            }
            description={
              exporting
                ? 'Reuniendo prendas, fotografías, referencias, outfits y lista de espera desde IndexedDB.'
                : 'Comprobando integridad y estructura del archivo seleccionado.'
            }
          />
        )}

        <div className="pt-2">
          <label
            htmlFor="imp-json"
            className="mb-1 block text-[12px] font-semibold text-[var(--cl-mute)]"
          >
            O pega aquí el contenido JSON de un respaldo
          </label>
          <textarea
            id="imp-json"
            value={importText}
            onChange={(e) => setImportText(e.target.value)}
            rows={2}
            placeholder='{"version":1,"garments":[...]}'
            className="w-full rounded-[12px] border border-[var(--cl-line)] bg-[var(--cl-bg)] px-3 py-2 text-[12.5px]"
          />
          {importText.trim() && (
            <button
              type="button"
              onClick={() => tryParseBackup(importText)}
              className="cl-btn-sec mt-2 min-h-[38px] rounded-[12px] px-4 py-1.5 text-[12.5px] font-bold"
            >
              Validar e importar texto
            </button>
          )}
        </div>
      </section>

      <section className="cl-card p-4">
        <button
          type="button"
          onClick={() => setDocsOpen(true)}
          className="flex min-h-[40px] w-full items-center justify-between text-left"
        >
          <div className="flex items-center gap-2.5">
            <BookOpen className="h-5 w-5 text-[var(--cl-blue-ink)]" />
            <div>
              <p className="text-[14px] font-bold text-[var(--cl-ink)]">
                Documentación técnica y prompts internos
              </p>
              <p className="text-[12px] text-[var(--cl-mute)]">
                Consulta arquitectura, técnicas de ingeniería de prompts y alcances académicos.
              </p>
            </div>
          </div>
        </button>
      </section>

      {pendingBackup && (
        <ModalShell title="Confirmar importación de respaldo" onClose={() => setPendingBackup(null)}>
          <div className="space-y-3 text-[13px]">
            <p className="text-[var(--cl-ink)]">
              El respaldo fue validado correctamente y contiene{' '}
              <strong>{pendingBackup.garments.length}</strong> prendas,{' '}
              <strong>{pendingBackup.outfits.length}</strong> outfits y{' '}
              <strong>{pendingBackup.waitlist.length}</strong> elementos en lista de espera.
            </p>
            <p className="text-[var(--cl-mute)]">
              Se restaurará en tu <strong>espacio real</strong> sin afectar el espacio de demostración.
              Por tu privacidad, el consentimiento de IA (Gemini) se restablecerá y volverá a
              solicitarse antes de enviar consultas.
            </p>
            <div className="grid grid-cols-2 gap-2 pt-2">
              <button
                type="button"
                disabled={importing}
                onClick={() => setPendingBackup(null)}
                className="cl-btn-sec min-h-[44px] rounded-[14px] font-bold disabled:opacity-60"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={importing}
                onClick={async () => {
                  setImporting(true);
                  try {
                    await onImportData(pendingBackup);
                    setPendingBackup(null);
                    setImportText('');
                  } finally {
                    setImporting(false);
                  }
                }}
                className="cl-grad flex min-h-[44px] items-center justify-center gap-1.5 rounded-[14px] font-bold text-white disabled:opacity-70"
              >
                {importing && <Loader2 className="h-4 w-4 animate-spin" />}
                <span>{importing ? 'Importando…' : 'Restaurar respaldo'}</span>
              </button>
            </div>
          </div>
        </ModalShell>
      )}

      {confirmDemoModal && (
        <ModalShell title="Cargar modo demostración" onClose={() => setConfirmDemoModal(false)}>
          <div className="space-y-3 text-[13px]">
            <p className="text-[var(--cl-ink)]">
              Entrarás al espacio ficticio de <strong>Sofía Martínez</strong> (25 prendas con
              fotografías, outfits guardados, evaluaciones y lista de espera) para probar todas las
              funciones.
            </p>
            <p className="text-[var(--cl-mute)]">
              Tu armario real actual permanecerá guardado por separado e intacto en IndexedDB, y podrás
              volver a él en cualquier momento.
            </p>
            <div className="grid grid-cols-2 gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfirmDemoModal(false)}
                className="cl-btn-sec min-h-[44px] rounded-[14px] font-bold"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => {
                  setConfirmDemoModal(false);
                  onSwitchToDemo();
                }}
                className="cl-grad min-h-[44px] rounded-[14px] font-bold text-white"
              >
                Cargar demostración
              </button>
            </div>
          </div>
        </ModalShell>
      )}

      {confirmResetDemoModal && (
        <ModalShell
          title="Restablecer datos de demostración"
          onClose={() => setConfirmResetDemoModal(false)}
        >
          <div className="space-y-3 text-[13px]">
            <p className="text-[var(--cl-ink)]">
              Se restaurarán los datos iniciales del perfil ficticio de <strong>Sofía Martínez</strong>{' '}
              (descartando únicamente los cambios hechos dentro del modo demo). Tus datos reales siguen
              intactos.
            </p>
            <div className="grid grid-cols-2 gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfirmResetDemoModal(false)}
                className="cl-btn-sec min-h-[44px] rounded-[14px] font-bold"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => {
                  setConfirmResetDemoModal(false);
                  onResetDemo();
                }}
                className="cl-grad min-h-[44px] rounded-[14px] font-bold text-white"
              >
                Restablecer demo
              </button>
            </div>
          </div>
        </ModalShell>
      )}

      {confirmDeleteDemoModal && (
        <ModalShell
          title="Eliminar datos de demostración"
          onClose={() => setConfirmDeleteDemoModal(false)}
        >
          <div className="space-y-3 text-[13px]">
            <p className="text-[var(--cl-ink)]">
              Se eliminarán los datos ficticios de demostración y regresarás inmediatamente a tu{' '}
              <strong>espacio real</strong>. Ninguna prenda o estadística de tu espacio real será
              modificada.
            </p>
            <div className="grid grid-cols-2 gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfirmDeleteDemoModal(false)}
                className="cl-btn-sec min-h-[44px] rounded-[14px] font-bold"
              >
                Seguir en demo
              </button>
              <button
                type="button"
                onClick={() => {
                  setConfirmDeleteDemoModal(false);
                  onDeleteDemo();
                }}
                className="min-h-[44px] rounded-[14px] bg-[var(--cl-bad)] font-bold text-white"
              >
                Eliminar demo y volver
              </button>
            </div>
          </div>
        </ModalShell>
      )}

      {confirmClearModal && (
        <ModalShell
          title="Eliminar todos mis datos reales"
          onClose={() => setConfirmClearModal(false)}
        >
          <div className="space-y-3 text-[13px]">
            <p className="text-[var(--cl-ink)]">
              Se borrarán todas tus prendas, referencias visuales, fotografías, outfits, evaluaciones,
              lista de espera y preferencias de tu <strong>espacio real</strong> en IndexedDB. Esta
              acción no se puede deshacer.
            </p>
            <div className="grid grid-cols-2 gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfirmClearModal(false)}
                className="cl-btn-sec min-h-[44px] rounded-[14px] font-bold"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => {
                  setConfirmClearModal(false);
                  onDeleteAll();
                }}
                className="min-h-[44px] rounded-[14px] bg-[var(--cl-bad)] font-bold text-white"
              >
                Eliminar datos reales
              </button>
            </div>
          </div>
        </ModalShell>
      )}

      {docsOpen && (
        <ModalShell
          title="Documentación de ingeniería de prompts y sistema"
          onClose={() => setDocsOpen(false)}
          maxWidthClass="max-w-[680px]"
        >
          <div className="space-y-3 text-[12.5px] leading-relaxed text-[var(--cl-ink)]">
            <p className="text-[var(--cl-mute)]">
              ConsumeLess integra <strong>Gemini</strong> del lado del servidor mediante el SDK{' '}
              <code>@google/genai</code>, validando cada respuesta JSON por código antes de llegar a
              la interfaz.
            </p>
            {loadingDocs && (
              <LoadingBanner
                compact
                title="Cargando documentación técnica…"
                description="Consultando el resumen de prompts y validaciones del servidor."
              />
            )}
            {docsError && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-[14px] border border-[var(--cl-bad)]/40 bg-[var(--cl-bad)]/10 p-3">
                <p className="text-[12px] font-semibold text-[var(--cl-bad)]">{docsError}</p>
                <button
                  type="button"
                  onClick={() => void loadPromptDocs()}
                  className="cl-btn-sec flex min-h-[34px] items-center gap-1 rounded-[10px] px-3 py-1 text-[12px] font-bold"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  <span>Reintentar</span>
                </button>
              </div>
            )}
            <div className="space-y-2">
              {promptDocs.map((p) => (
                <div
                  key={p.id}
                  className="rounded-[14px] border border-[var(--cl-line)] bg-[var(--cl-card)] p-3"
                >
                  <p className="font-bold text-[var(--cl-ink)]">{p.nombre}</p>
                  <p className="mt-0.5 text-[var(--cl-mute)]">{p.proposito}</p>
                  <p className="mt-1 text-[11.5px] font-semibold text-[var(--cl-pur-ink)]">
                    Técnicas: {p.tecnicas.join(' · ')}
                  </p>
                </div>
              ))}
            </div>
            <div className="rounded-[14px] bg-[var(--cl-soft)] p-3 text-[12px]">
              <p className="font-bold">Alcances y limitaciones actuales</p>
              <ul className="mt-1 list-disc space-y-1 pl-4 text-[var(--cl-mute)]">
                <li>Almacenamiento local en IndexedDB sin sincronización en la nube.</li>
                <li>Modelo de datos preparado para ampliar a otras categorías mediante domainCategory.</li>
                <li>
                  No se generan estimaciones de impacto ambiental al carecer de trazabilidad textil
                  verificada, ni se inventan materiales cuando una prenda no los tiene registrados.
                </li>
              </ul>
            </div>
          </div>
        </ModalShell>
      )}
    </div>
  );
}

import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Clock, Loader2, Plus, RefreshCw, Sparkles, X } from 'lucide-react';
import {
  isGarmentActive,
  type Garment,
  type UserProfile,
  type WaitlistDecision,
  type WaitlistItem,
} from '../../types/domain';
import { generateWaitlistReflectionWithAI, isAbortError } from '../../services/aiClient';
import {
  daysRemaining,
  formatCurrency,
  formatShortDate,
  toInputDateString,
} from '../../utils/format';
import { validateOutfitIdsClient } from '../../utils/outfitValidation';
import { GarmentThumbnail } from '../ui/GarmentThumbnail';
import { LoadingBanner } from '../ui/LoadingBanner';
import { ModalShell } from '../ui/ModalShell';
import { OutfitCollage } from '../ui/OutfitCollage';

interface WaitlistViewProps {
  waitlist: WaitlistItem[];
  garments: Garment[];
  profile: UserProfile;
  aiAvailable: boolean;
  aiConsented: boolean;
  includeProfileInAI: boolean;
  onRequestConsent: (reason: string, onGranted: () => void) => void;
  onUpdateWaitlistItem: (item: WaitlistItem) => void;
  onDecisionChange: (id: string, decision: WaitlistDecision) => void;
  onGoToEvaluator: () => void;
  onGoToWardrobeCategory: (category: string) => void;
  onGoToOutfitsRare: () => void;
}

export function WaitlistView({
  waitlist,
  garments,
  profile,
  aiAvailable,
  aiConsented,
  includeProfileInAI,
  onRequestConsent,
  onUpdateWaitlistItem,
  onDecisionChange,
  onGoToEvaluator,
  onGoToWardrobeCategory,
  onGoToOutfitsRare,
}: WaitlistViewProps) {
  const [openNotesId, setOpenNotesId] = useState<string | null>(null);
  const [loadingAIId, setLoadingAIId] = useState<string | null>(null);
  const [aiErrorById, setAiErrorById] = useState<Record<string, string>>({});
  const [confirmDecision, setConfirmDecision] = useState<{
    item: WaitlistItem;
    decision: 'evitado' | 'comprado';
  } | null>(null);

  const abortControllerRef = useRef<AbortController | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      abortControllerRef.current?.abort();
    };
  }, []);

  const pendingItems = useMemo(
    () =>
      waitlist
        .filter((w) => w.decision === 'pendiente')
        .sort((a, b) => a.fechaRevision - b.fechaRevision),
    [waitlist],
  );

  const resolvedItems = useMemo(
    () =>
      waitlist
        .filter((w) => w.decision !== 'pendiente')
        .sort((a, b) => (b.decididoEn ?? 0) - (a.decididoEn ?? 0)),
    [waitlist],
  );

  const activeGarmentMap = useMemo(
    () => new Map(garments.filter((g) => isGarmentActive(g)).map((g) => [g.id, g])),
    [garments],
  );

  function handleDateChange(item: WaitlistItem, dateStr: string) {
    const ts = new Date(`${dateStr}T12:00:00`).getTime();
    if (!Number.isFinite(ts)) return;
    onUpdateWaitlistItem({ ...item, fechaRevision: ts });
  }

  function handleExtendDays(item: WaitlistItem, extraDays: number) {
    const base = Math.max(Date.now(), item.fechaRevision);
    onUpdateWaitlistItem({
      ...item,
      fechaRevision: base + extraDays * 86_400_000,
    });
  }

  async function runWaitlistAI(item: WaitlistItem, consentedOverride?: boolean) {
    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;

    setLoadingAIId(item.id);
    setAiErrorById((prev) => ({ ...prev, [item.id]: '' }));
    try {
      const res = await generateWaitlistReflectionWithAI({
        waitlistItem: item,
        garments,
        profile,
        includeProfile: includeProfileInAI,
        consented: consentedOverride ?? true,
        signal: controller.signal,
      });

      if (!mountedRef.current || controller.signal.aborted) return;

      const validAlternatives = res.outfitsAlternativos.filter(
        (alt) => validateOutfitIdsClient(alt.itemIds, garments).valid,
      );

      onUpdateWaitlistItem({
        ...item,
        actividadReflexionIA: {
          titulo: res.titulo,
          pasos: res.pasos,
          outfitsAlternativos: validAlternatives,
        },
      });
    } catch (err) {
      if (!mountedRef.current) return;
      if (isAbortError(err)) {
        setAiErrorById((prev) => ({
          ...prev,
          [item.id]: 'Solicitud cancelada.',
        }));
        return;
      }
      setAiErrorById((prev) => ({
        ...prev,
        [item.id]:
          err instanceof Error
            ? err.message
            : 'No se pudo generar la actividad de reflexión con Gemini.',
      }));
    } finally {
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
      }
      if (mountedRef.current) {
        setLoadingAIId(null);
      }
    }
  }

  function handleGenerateReflectionActivity(item: WaitlistItem) {
    if (!aiAvailable) {
      setAiErrorById((prev) => ({
        ...prev,
        [item.id]:
          'Gemini no está disponible en el servidor. Puedes escribir tus notas de reflexión o explorar tus prendas similares manualmente.',
      }));
      return;
    }
    if (!aiConsented) {
      onRequestConsent('las actividades de reflexión y outfits alternativos en lista de espera', () => {
        void runWaitlistAI(item, true);
      });
      return;
    }
    void runWaitlistAI(item);
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-[24px] font-extrabold tracking-tight text-[var(--cl-ink)]">
            Lista de espera consciente
          </h1>
          <p className="text-[13px] text-[var(--cl-mute)]">
            Espacio libre de presiones para decidir cuándo y qué quieres confirmar.
          </p>
        </div>

        <button
          type="button"
          onClick={onGoToEvaluator}
          className="cl-grad flex min-h-[44px] items-center gap-1.5 rounded-[12px] px-4 py-2 text-[13px] font-bold text-white"
        >
          <Plus className="h-4 w-4" />
          <span>Evaluar artículo</span>
        </button>
      </div>

      {pendingItems.length === 0 ? (
        <div className="cl-card flex flex-col items-center gap-3 p-8 text-center">
          <p className="font-bold text-[var(--cl-ink)]">Tu lista de espera está vacía</p>
          <p className="max-w-md text-[13px] text-[var(--cl-mute)]">
            Cuando evalúes una posible compra y quieras darte tiempo antes de decidir, guárdala
            aquí con el periodo que prefieras.
          </p>
          <button
            type="button"
            onClick={onGoToEvaluator}
            className="cl-grad min-h-[44px] rounded-[14px] px-5 py-2.5 text-[13px] font-bold text-white"
          >
            Evaluar un artículo
          </button>
        </div>
      ) : (
        <div className="space-y-4">
          {pendingItems.map((w) => {
            const remaining = daysRemaining(w.fechaRevision);
            const span = Math.max(1, w.fechaRevision - w.agregadoEn);
            const pct = Math.min(100, Math.max(0, ((Date.now() - w.agregadoEn) / span) * 100));
            const isNotesOpen = openNotesId === w.id;
            const isBusy = loadingAIId === w.id;
            const errMsg = aiErrorById[w.id];

            return (
              <div key={w.id} className="cl-card space-y-3.5 p-4">
                <div className="flex items-start gap-3">
                  <GarmentThumbnail
                    nombre={w.nombre}
                    categoria={w.categoria}
                    color={w.color}
                    img={w.img}
                    className="h-[74px] w-[74px] shrink-0 rounded-[14px]"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="text-[15px] font-bold text-[var(--cl-ink)]">{w.nombre}</p>
                    <p className="text-[12.5px] text-[var(--cl-mute)]">
                      {w.precio != null ? formatCurrency(w.precio) : 'Sin precio'} ·{' '}
                      {w.categoria || 'Sin categoría'}
                      {w.color ? ` · ${w.color}` : ''}
                    </p>
                    <p className="mt-1 flex items-center gap-1.5 text-[12.5px] font-semibold text-[var(--cl-pur-ink)] tabular-nums">
                      <Clock className="h-3.5 w-3.5" />
                      <span>
                        {remaining > 0
                          ? `Faltan ${remaining} ${remaining === 1 ? 'día' : 'días'}`
                          : 'Periodo cumplido: revisa cuando quieras'}{' '}
                        · revisión {formatShortDate(w.fechaRevision)}
                      </span>
                    </p>
                  </div>
                </div>

                <div className="h-2 overflow-hidden rounded-full bg-[var(--cl-soft)]">
                  <div className="cl-grad h-full rounded-full" style={{ width: `${pct}%` }} />
                </div>

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor={`rev-${w.id}`}
                      className="mb-1 block text-[12px] font-semibold text-[var(--cl-mute)]"
                    >
                      Modificar fecha de revisión
                    </label>
                    <input
                      id={`rev-${w.id}`}
                      type="date"
                      value={toInputDateString(w.fechaRevision)}
                      onChange={(e) => handleDateChange(w, e.target.value)}
                      className="w-full rounded-[12px] border border-[var(--cl-line)] bg-[var(--cl-bg)] px-3 py-2 text-[13px]"
                    />
                  </div>

                  <div className="flex flex-col justify-end">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[12px] text-[var(--cl-mute)]">Más tiempo:</span>
                      {[7, 14, 30].map((d) => (
                        <button
                          key={d}
                          type="button"
                          onClick={() => handleExtendDays(w, d)}
                          className="cl-btn-outline min-h-[34px] rounded-full px-3 py-1 text-[12px] font-semibold"
                        >
                          +{d} días
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => handleGenerateReflectionActivity(w)}
                    className="cl-btn-sec flex min-h-[38px] items-center gap-1.5 rounded-[12px] px-3 py-1.5 text-[12.5px] font-bold disabled:opacity-65"
                  >
                    {isBusy ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Sparkles className="h-3.5 w-3.5" />
                    )}
                    <span>
                      {isBusy ? 'Preparando actividad…' : 'Actividad y outfits con IA'}
                    </span>
                  </button>

                  {isBusy && (
                    <button
                      type="button"
                      onClick={() => abortControllerRef.current?.abort()}
                      className="flex min-h-[38px] items-center gap-1 rounded-[12px] border border-[var(--cl-bad)]/50 bg-[var(--cl-card)] px-3 py-1.5 text-[12px] font-bold text-[var(--cl-bad)]"
                    >
                      <X className="h-3.5 w-3.5" />
                      <span>Cancelar</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => setOpenNotesId(isNotesOpen ? null : w.id)}
                    className="cl-btn-outline min-h-[38px] rounded-[12px] px-3 py-1.5 text-[12.5px] font-semibold"
                  >
                    {isNotesOpen ? 'Ocultar notas' : 'Notas y urgencia'}
                  </button>

                  <button
                    type="button"
                    onClick={() => onGoToWardrobeCategory(w.categoria || 'Todo')}
                    className="cl-btn-outline min-h-[38px] rounded-[12px] px-3 py-1.5 text-[12.5px] font-semibold"
                  >
                    {w.categoria ? `Ver ${w.categoria.toLowerCase()}` : 'Ver armario'}
                  </button>

                  <button
                    type="button"
                    onClick={onGoToOutfitsRare}
                    className="cl-btn-outline min-h-[38px] rounded-[12px] px-3 py-1.5 text-[12.5px] font-semibold"
                  >
                    Outfits alternativos
                  </button>
                </div>

                {isBusy && (
                  <LoadingBanner
                    compact
                    title="Preparando actividad de reflexión con Gemini…"
                    description="Diseñando pasos conscientes y buscando combinaciones alternativas con tus prendas reales."
                    onCancel={() => abortControllerRef.current?.abort()}
                  />
                )}

                {errMsg && (
                  <p className="rounded-[12px] bg-[var(--cl-bad)]/10 p-2.5 text-[12px] font-semibold text-[var(--cl-bad)]">
                    {errMsg}
                  </p>
                )}

                {isNotesOpen && (
                  <div className="space-y-3 rounded-[14px] border border-[var(--cl-line)] bg-[var(--cl-bg)] p-3">
                    <div>
                      <label
                        htmlFor={`note-${w.id}`}
                        className="mb-1 block text-[12px] font-semibold text-[var(--cl-mute)]"
                      >
                        Reflexión personal (voluntaria): ¿qué cambiaría si lo tuvieras y con qué lo
                        combinarías?
                      </label>
                      <textarea
                        id={`note-${w.id}`}
                        rows={2}
                        maxLength={400}
                        value={w.notasReflexion}
                        onChange={(e) =>
                          onUpdateWaitlistItem({ ...w, notasReflexion: e.target.value })
                        }
                        className="w-full rounded-[12px] border border-[var(--cl-line)] bg-[var(--cl-card)] px-3 py-2 text-[13px]"
                      />
                    </div>

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div>
                        <span className="mb-1 block text-[12px] font-semibold text-[var(--cl-mute)]">
                          Urgencia inicial (1–5)
                        </span>
                        <div className="flex gap-1.5">
                          {([1, 2, 3, 4, 5] as const).map((lvl) => (
                            <button
                              key={lvl}
                              type="button"
                              onClick={() =>
                                onUpdateWaitlistItem({ ...w, urgenciaInicial: lvl })
                              }
                              className={`min-h-[34px] min-w-[36px] rounded-[10px] border text-[12px] font-bold tabular-nums ${
                                w.urgenciaInicial === lvl
                                  ? 'border-[var(--cl-blue)] bg-[var(--cl-blue)] text-white'
                                  : 'border-[var(--cl-line)] bg-[var(--cl-card)] text-[var(--cl-ink)]'
                              }`}
                            >
                              {lvl}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div>
                        <span className="mb-1 block text-[12px] font-semibold text-[var(--cl-mute)]">
                          Urgencia tras reflexionar (1–5)
                        </span>
                        <div className="flex gap-1.5">
                          {([1, 2, 3, 4, 5] as const).map((lvl) => (
                            <button
                              key={lvl}
                              type="button"
                              onClick={() =>
                                onUpdateWaitlistItem({ ...w, urgenciaPosterior: lvl })
                              }
                              className={`min-h-[34px] min-w-[36px] rounded-[10px] border text-[12px] font-bold tabular-nums ${
                                w.urgenciaPosterior === lvl
                                  ? 'border-[var(--cl-pur)] bg-[var(--cl-pur)] text-white'
                                  : 'border-[var(--cl-line)] bg-[var(--cl-card)] text-[var(--cl-ink)]'
                              }`}
                            >
                              {lvl}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {w.actividadReflexionIA && (
                  <div className="space-y-3 rounded-[14px] bg-[var(--cl-soft)] p-3.5">
                    <p className="text-[13.5px] font-bold text-[var(--cl-ink)]">
                      {w.actividadReflexionIA.titulo}
                    </p>
                    <ol className="list-decimal space-y-1 pl-5 text-[12.5px] text-[var(--cl-ink)]">
                      {w.actividadReflexionIA.pasos.map((step, idx) => (
                        <li key={idx}>{step}</li>
                      ))}
                    </ol>

                    {w.actividadReflexionIA.outfitsAlternativos.length > 0 && (
                      <div className="space-y-2 pt-1">
                        <p className="text-[12px] font-bold text-[var(--cl-pur-ink)]">
                          Outfits alternativos con tus prendas actuales
                        </p>
                        {w.actividadReflexionIA.outfitsAlternativos.map((alt, idx) => {
                          const resolved = alt.itemIds
                            .map((id) => activeGarmentMap.get(id))
                            .filter((g): g is Garment => Boolean(g));
                          if (resolved.length < 2) return null;
                          return (
                            <div
                              key={idx}
                              className="space-y-2 rounded-[12px] bg-[var(--cl-card)] p-2.5"
                            >
                              <OutfitCollage items={resolved} mode="grid" />
                              <p className="text-[12px] text-[var(--cl-mute)]">{alt.razon}</p>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}

                <div className="grid grid-cols-1 gap-2 pt-1 sm:grid-cols-2">
                  <button
                    type="button"
                    onClick={() => setConfirmDecision({ item: w, decision: 'comprado' })}
                    className="cl-btn-sec min-h-[44px] rounded-[14px] px-4 py-2.5 text-[13px] font-bold"
                  >
                    Confirmar compra (Lo compré)
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDecision({ item: w, decision: 'evitado' })}
                    className="cl-grad flex min-h-[44px] items-center justify-center gap-1.5 rounded-[14px] px-4 py-2.5 text-[13px] font-bold text-white"
                  >
                    <Check className="h-4 w-4" />
                    <span>Decidí no comprarlo</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {resolvedItems.length > 0 && (
        <section className="space-y-3 pt-2">
          <div>
            <h2 className="text-[16px] font-bold text-[var(--cl-ink)]">
              Historial de decisiones ({resolvedItems.length})
            </h2>
            <p className="text-[12.5px] text-[var(--cl-mute)]">
              Puedes corregir cualquier decisión si cambió con el tiempo; tus estadísticas se
              recalcularán automáticamente.
            </p>
          </div>

          <div className="space-y-2">
            {resolvedItems.map((item) => (
              <div
                key={item.id}
                className="cl-card flex flex-wrap items-center justify-between gap-3 p-3.5"
              >
                <div>
                  <p className="text-[14px] font-bold text-[var(--cl-ink)]">{item.nombre}</p>
                  <p className="text-[12px] text-[var(--cl-mute)]">
                    {item.decision === 'evitado'
                      ? 'Confirmado: no comprado (compra evitada)'
                      : 'Confirmado: comprado'}
                    {item.precio != null ? ` · ${formatCurrency(item.precio)}` : ''}
                    {item.decididoEn ? ` · ${formatShortDate(item.decididoEn)}` : ''}
                  </p>
                </div>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      onDecisionChange(
                        item.id,
                        item.decision === 'evitado' ? 'comprado' : 'evitado',
                      )
                    }
                    className="cl-btn-sec flex min-h-[36px] items-center gap-1 rounded-[10px] px-3 py-1.5 text-[12px] font-bold"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    <span>
                      {item.decision === 'evitado'
                        ? 'Cambiar a comprado'
                        : 'Cambiar a no comprado'}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onDecisionChange(item.id, 'pendiente')}
                    className="cl-btn-outline min-h-[36px] rounded-[10px] px-3 py-1.5 text-[12px] font-semibold"
                  >
                    Volver a esperar
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {confirmDecision && (
        <ModalShell
          title={
            confirmDecision.decision === 'evitado'
              ? 'Confirmar que decidiste no comprarlo'
              : 'Confirmar compra realizada'
          }
          onClose={() => setConfirmDecision(null)}
        >
          <div className="space-y-3 text-[13px]">
            <p className="text-[var(--cl-ink)]">
              {confirmDecision.decision === 'evitado'
                ? `¿Confirmas que decidiste no comprar «${confirmDecision.item.nombre}»? Se contabilizará como una compra evitada confirmada.`
                : `¿Confirmas que compraste «${confirmDecision.item.nombre}»? Saldrá de tus artículos pendientes y no contará como compra evitada.`}
            </p>
            <p className="text-[12px] text-[var(--cl-mute)]">
              Podrás corregir esta decisión más adelante desde el historial si lo necesitas.
            </p>
            <div className="grid grid-cols-2 gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfirmDecision(null)}
                className="cl-btn-sec min-h-[44px] rounded-[14px] font-bold"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => {
                  onDecisionChange(confirmDecision.item.id, confirmDecision.decision);
                  setConfirmDecision(null);
                }}
                className="cl-grad min-h-[44px] rounded-[14px] font-bold text-white"
              >
                Confirmar
              </button>
            </div>
          </div>
        </ModalShell>
      )}
    </div>
  );
}

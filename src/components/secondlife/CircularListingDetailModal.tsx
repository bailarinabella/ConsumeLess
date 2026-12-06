import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  BookmarkCheck,
  CheckCircle2,
  Clock,
  Loader2,
  RefreshCw,
  Repeat,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import {
  isGarmentActive,
  type CircularListing,
  type Garment,
  type PurchaseReflectionAIResult,
  type UserProfile,
  type WaitlistItem,
} from '../../types/domain';
import { loadGarmentImageFromDB, type WorkspaceMode } from '../../db/indexedDb';
import { isAbortError, reflectPurchaseWithAI } from '../../services/aiClient';
import {
  listingToPurchaseAttributes,
  type CircularCompatibilityAssessment,
} from '../../services/circularMarketplace';
import { formatCurrency, formatShortDate } from '../../utils/format';
import { GarmentThumbnail } from '../ui/GarmentThumbnail';
import { LoadingBanner } from '../ui/LoadingBanner';
import { ModalShell } from '../ui/ModalShell';

interface CircularListingDetailModalProps {
  listing: CircularListing;
  assessment: CircularCompatibilityAssessment;
  garments: Garment[];
  profile: UserProfile;
  workspaceMode: WorkspaceMode;
  aiAvailable: boolean;
  aiConsented: boolean;
  includeProfileInAI: boolean;
  onRequestConsent: (reason: string, onGranted: () => void) => void;
  onReserveToggle: (listing: CircularListing) => void;
  onSimulateAcquire: (params: {
    listing: CircularListing;
    addToWardrobe: boolean;
    offeredGarment: Garment | null;
  }) => void;
  onAddToWaitlist: (item: WaitlistItem) => void;
  onGenerateOutfitWithGarment: (garmentId: string) => void;
  onClose: () => void;
}

export function CircularListingDetailModal({
  listing,
  assessment,
  garments,
  profile,
  workspaceMode,
  aiAvailable,
  aiConsented,
  includeProfileInAI,
  onRequestConsent,
  onReserveToggle,
  onSimulateAcquire,
  onAddToWaitlist,
  onGenerateOutfitWithGarment,
  onClose,
}: CircularListingDetailModalProps) {
  const activeGarments = garments.filter((g) => isGarmentActive(g));

  const [fullImg, setFullImg] = useState<string | null>(listing.img || listing.thumb || null);
  const [reflectingAI, setReflectingAI] = useState(false);
  const [aiReflection, setAiReflection] = useState<PurchaseReflectionAIResult | null>(null);
  const [aiError, setAiError] = useState('');

  const [actionStep, setActionStep] = useState<'none' | 'confirm_acquire'>('none');
  const [addToWardrobe, setAddToWardrobe] = useState(true);
  const [selectedSwapGarmentId, setSelectedSwapGarmentId] = useState<string>(
    () =>
      activeGarments.find((g) => g.log.length <= 1)?.id || activeGarments[0]?.id || '',
  );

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
    let active = true;
    if (listing.img) {
      setFullImg(listing.img);
      return;
    }
    loadGarmentImageFromDB(`sl-${listing.id}`, workspaceMode).then((loaded) => {
      if (active && loaded) {
        setFullImg(loaded);
      } else if (active && listing.sourceGarmentId) {
        loadGarmentImageFromDB(listing.sourceGarmentId, workspaceMode).then((srcImg) => {
          if (active && srcImg) setFullImg(srcImg);
        });
      }
    });
    return () => {
      active = false;
    };
  }, [listing.id, listing.img, listing.sourceGarmentId, workspaceMode]);

  async function runConsciousReflection(consentedOverride?: boolean) {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setAiError('');
    setReflectingAI(true);
    try {
      const result = await reflectPurchaseWithAI({
        candidate: listingToPurchaseAttributes(listing),
        price: listing.tipoPublicacion === 'venta' ? listing.precioMXN : null,
        similarGarments: assessment.similarity.all,
        answers: {},
        profile,
        includeProfile: includeProfileInAI,
        consented: consentedOverride ?? true,
        signal: controller.signal,
      });
      if (!mountedRef.current || controller.signal.aborted) return;
      setAiReflection(result);
    } catch (err) {
      if (!mountedRef.current) return;
      if (isAbortError(err)) {
        setAiError('Evaluación cancelada.');
        return;
      }
      setAiError(err instanceof Error ? err.message : 'No se pudo consultar a Gemini.');
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
      if (mountedRef.current) setReflectingAI(false);
    }
  }

  function handleReflectClick() {
    if (!aiAvailable) return;
    if (!aiConsented) {
      onRequestConsent('la evaluación consciente antes de adquirir una prenda de segunda mano', () => {
        void runConsciousReflection(true);
      });
      return;
    }
    void runConsciousReflection();
  }

  function handleSendToWaitlist() {
    const now = Date.now();
    const attrs = listingToPurchaseAttributes(listing);
    const notesParts = [
      `Vista en Segunda vida (${listing.publicadoPor}) · ${listing.estadoConservacion}`,
      assessment.similarity.similar.length > 0
        ? `Similares en armario: ${assessment.similarity.similar.map((m) => m.garment.nombre).join(', ')}`
        : '',
    ].filter(Boolean);

    onAddToWaitlist({
      id: `wait-${now}-${Math.random().toString(36).slice(2, 6)}`,
      domainCategory: 'ropa',
      nombre: listing.titulo.slice(0, 60),
      categoria: listing.categoria,
      tipoPrenda: listing.tipoPrenda,
      color: listing.color,
      estilo: listing.estilo,
      funcion: attrs.funcion,
      precio: listing.tipoPublicacion === 'venta' ? listing.precioMXN : null,
      img: listing.thumb || fullImg || null,
      agregadoEn: now,
      fechaRevision: now + 7 * 86_400_000,
      notasReflexion: notesParts.join(' · ').slice(0, 400),
      decision: 'pendiente',
      decididoEn: null,
    });
    onClose();
  }

  const priceDisplay =
    listing.tipoPublicacion === 'venta'
      ? listing.precioMXN != null
        ? formatCurrency(listing.precioMXN)
        : 'Precio a convenir'
      : listing.tipoPublicacion === 'intercambio'
        ? 'Intercambio'
        : 'Donación ($0 MXN)';

  const isClosed =
    listing.estadoPublicacion === 'vendida' ||
    listing.estadoPublicacion === 'intercambiada' ||
    listing.estadoPublicacion === 'donada' ||
    listing.estadoPublicacion === 'retirada';

  const canSimulateCommunityAction = !listing.isOwnListing && !isClosed;
  const swapGarment =
    listing.tipoPublicacion === 'intercambio'
      ? activeGarments.find((g) => g.id === selectedSwapGarmentId) || null
      : null;

  return (
    <ModalShell title={listing.titulo} onClose={onClose} maxWidthClass="max-w-3xl">
      <div className="space-y-4">
        {listing.isSimulated && (
          <div className="flex items-start gap-2 rounded-[14px] border border-[var(--cl-pur)]/30 bg-[var(--cl-soft)] p-3 text-[12px] text-[var(--cl-ink)]">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[var(--cl-pur-ink)]" />
            <p>
              <strong>Publicación simulada de demostración</strong> ({listing.publicadoPor}). Las
              reservas, adquisiciones e intercambios en este módulo son locales y simulados: no se
              procesan pagos ni datos bancarios reales.
            </p>
          </div>
        )}

        {/* Cabecera visual sin recortes */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-12">
          <div className="sm:col-span-5">
            <GarmentThumbnail
              nombre={listing.titulo}
              categoria={listing.categoria}
              color={listing.color}
              thumb={listing.thumb}
              img={fullImg}
              fit="contain"
              className="aspect-square w-full rounded-[16px] border border-[var(--cl-line)] bg-[var(--cl-bg)] p-2"
            />
          </div>

          <div className="space-y-3 sm:col-span-7">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[20px] font-extrabold text-[var(--cl-ink)] tabular-nums">
                {priceDisplay}
              </span>
              <span className="rounded-full bg-[var(--cl-soft)] px-3 py-1 text-[11.5px] font-bold uppercase text-[var(--cl-pur-ink)]">
                {listing.estadoPublicacion}
              </span>
            </div>

            <p className="text-[12.5px] text-[var(--cl-mute)]">
              Publicado por <strong className="text-[var(--cl-ink)]">{listing.publicadoPor}</strong>
              {listing.ubicacionReferencia ? ` · ${listing.ubicacionReferencia}` : ''}
            </p>

            <p className="rounded-[12px] bg-[var(--cl-bg)] p-3 text-[13px] leading-relaxed text-[var(--cl-ink)] whitespace-pre-line">
              {listing.descripcion || 'Sin descripción adicional.'}
            </p>

            {listing.tipoPublicacion === 'intercambio' && listing.intercambioBusca && (
              <p className="text-[12.5px] text-[var(--cl-ink)]">
                <strong>Busca a cambio:</strong> {listing.intercambioBusca}
              </p>
            )}

            <dl className="grid grid-cols-2 gap-x-3 gap-y-1.5 rounded-[12px] border border-[var(--cl-line)] p-3 text-[12px]">
              <div>
                <dt className="text-[var(--cl-mute)]">Estado de conservación</dt>
                <dd className="font-bold text-[var(--cl-ink)]">{listing.estadoConservacion}</dd>
              </div>
              <div>
                <dt className="text-[var(--cl-mute)]">Categoría / Tipo</dt>
                <dd className="font-bold text-[var(--cl-ink)]">
                  {[listing.categoria, listing.tipoPrenda].filter(Boolean).join(' · ') || 'No especificado'}
                </dd>
              </div>
              <div>
                <dt className="text-[var(--cl-mute)]">Color y estilo</dt>
                <dd className="font-bold text-[var(--cl-ink)]">
                  {[listing.color, listing.estilo].filter(Boolean).join(' · ') || 'No especificado'}
                </dd>
              </div>
              <div>
                <dt className="text-[var(--cl-mute)]">Talla y material</dt>
                <dd className="font-bold text-[var(--cl-ink)]">
                  {[
                    listing.talla ? `Talla ${listing.talla}` : 'Talla no indicada',
                    listing.material || 'Material no especificado',
                  ].join(' · ')}
                </dd>
              </div>
            </dl>
          </div>
        </div>

        {/* Evaluación consciente integrada contra perfil y armario actual */}
        <section className="space-y-3 rounded-[16px] border border-[var(--cl-line)] bg-[var(--cl-bg)] p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-[14px] font-extrabold text-[var(--cl-ink)]">
                Evaluación consciente con tu armario y perfil
              </h3>
              <p className="text-[12px] text-[var(--cl-mute)]">
                Revisa si realmente aporta algo nuevo o si ya cuentas con prendas equivalentes.
              </p>
            </div>
            <span
              className={`rounded-full px-3 py-1 text-[11.5px] font-bold ${
                assessment.redundancia === 'alta'
                  ? 'bg-[var(--cl-bad)]/12 text-[var(--cl-bad)]'
                  : assessment.redundancia === 'media'
                    ? 'bg-[var(--cl-soft)] text-[var(--cl-blue-ink)]'
                    : 'bg-[var(--cl-ok)]/12 text-[var(--cl-ok)]'
              }`}
            >
              Compatibilidad {assessment.score}% · Redundancia {assessment.redundancia}
            </span>
          </div>

          {assessment.coincidenciasPerfil.length > 0 && (
            <div className="space-y-1">
              {assessment.coincidenciasPerfil.map((reason, idx) => (
                <p key={idx} className="flex items-start gap-1.5 text-[12.5px] text-[var(--cl-ink)]">
                  <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--cl-ok)]" />
                  <span>{reason}</span>
                </p>
              ))}
            </div>
          )}

          {assessment.alertasPerfil.length > 0 && (
            <div className="space-y-1">
              {assessment.alertasPerfil.map((alert, idx) => (
                <p key={idx} className="flex items-start gap-1.5 text-[12.5px] text-[var(--cl-ink)]">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--cl-bad)]" />
                  <span>{alert}</span>
                </p>
              ))}
            </div>
          )}

          {assessment.similarity.all.length === 0 ? (
            <p className="rounded-[12px] bg-[var(--cl-card)] p-2.5 text-[12px] text-[var(--cl-mute)]">
              No encontramos prendas suficientemente similares o repetidas en tu armario activo.
            </p>
          ) : (
            <div className="space-y-2">
              <p className="text-[12px] font-bold text-[var(--cl-ink)]">
                Prendas ya existentes en tu armario ({assessment.similarity.all.length}):
              </p>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {assessment.similarity.all.slice(0, 4).map((m) => (
                  <div
                    key={m.garment.id}
                    className="flex items-center gap-2.5 rounded-[12px] border border-[var(--cl-line)] bg-[var(--cl-card)] p-2.5"
                  >
                    <GarmentThumbnail
                      nombre={m.garment.nombre}
                      categoria={m.garment.categoria}
                      color={m.garment.color}
                      thumb={m.garment.thumb}
                      img={m.garment.img}
                      className="h-12 w-12 shrink-0 rounded-[10px]"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-1">
                        <p className="truncate text-[12.5px] font-bold text-[var(--cl-ink)]">
                          {m.garment.nombre}
                        </p>
                        <span className="shrink-0 text-[10.5px] font-bold text-[var(--cl-pur-ink)]">
                          {m.matchType === 'similar' ? 'Similar' : 'Alternativa'}
                        </span>
                      </div>
                      <p className="truncate text-[11.5px] text-[var(--cl-mute)]">
                        {m.garment.log.length} {m.garment.log.length === 1 ? 'uso' : 'usos'} ·{' '}
                        {m.reasons[0] || 'Misma función'}
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onGenerateOutfitWithGarment(m.garment.id);
                        }}
                        className="mt-0.5 text-[11px] font-bold text-[var(--cl-blue-ink)] hover:underline"
                      >
                        Combinar la que ya tienes →
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Reflexión opcional con Gemini */}
          <div className="flex flex-wrap gap-2 pt-1">
            {aiAvailable && (
              <button
                type="button"
                disabled={reflectingAI}
                onClick={handleReflectClick}
                className="cl-btn-sec flex min-h-[38px] items-center gap-1.5 rounded-[12px] px-3.5 py-1.5 text-[12px] font-bold disabled:opacity-65"
              >
                {reflectingAI ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5" />
                )}
                <span>
                  {reflectingAI
                    ? 'Analizando con Gemini…'
                    : aiReflection
                      ? 'Actualizar reflexión con Gemini'
                      : 'Pedir reflexión consciente a Gemini'}
                </span>
              </button>
            )}
            {reflectingAI && (
              <button
                type="button"
                onClick={() => abortRef.current?.abort()}
                className="flex min-h-[38px] items-center gap-1 rounded-[12px] border border-[var(--cl-bad)]/40 px-3 py-1.5 text-[12px] font-bold text-[var(--cl-bad)]"
              >
                <X className="h-3.5 w-3.5" />
                <span>Cancelar</span>
              </button>
            )}
            <button
              type="button"
              onClick={handleSendToWaitlist}
              className="cl-btn-outline flex min-h-[38px] items-center gap-1.5 rounded-[12px] px-3.5 py-1.5 text-[12px] font-semibold"
            >
              <Clock className="h-3.5 w-3.5" />
              <span>Guardar en lista de espera</span>
            </button>
          </div>

          {reflectingAI && (
            <LoadingBanner
              compact
              title="Evaluando necesidad real con Gemini…"
              description="Comparando la prenda publicada contra tu armario actual y preferencias sin presionar tu decisión."
            />
          )}

          {aiError && (
            <div className="flex items-center justify-between gap-2 rounded-[12px] border border-[var(--cl-bad)]/40 bg-[var(--cl-bad)]/10 p-2.5 text-[12px] text-[var(--cl-bad)]">
              <span>{aiError}</span>
              <button
                type="button"
                onClick={handleReflectClick}
                className="cl-btn-sec flex items-center gap-1 rounded-[8px] px-2.5 py-1 font-bold"
              >
                <RefreshCw className="h-3 w-3" />
                <span>Reintentar</span>
              </button>
            </div>
          )}

          {aiReflection && (
            <div className="space-y-2 rounded-[12px] border border-[var(--cl-pur)]/30 bg-[var(--cl-card)] p-3 text-[12.5px]">
              <p className="font-bold text-[var(--cl-pur-ink)]">Reflexión personalizada (Gemini)</p>
              <ul className="list-disc space-y-1 pl-4 text-[var(--cl-ink)]">
                {aiReflection.observaciones.map((obs, idx) => (
                  <li key={idx}>{obs}</li>
                ))}
              </ul>
              {aiReflection.preguntasReflexion.length > 0 && (
                <div className="border-t border-[var(--cl-line)] pt-2 text-[var(--cl-mute)]">
                  <p className="font-semibold text-[var(--cl-ink)]">Preguntas para decidir con calma:</p>
                  <ul className="mt-1 list-disc space-y-0.5 pl-4">
                    {aiReflection.preguntasReflexion.map((q, idx) => (
                      <li key={idx}>{q}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </section>

        {/* Acciones simuladas de adquisición / reserva / intercambio */}
        {canSimulateCommunityAction && (
          <section className="space-y-3 border-t border-[var(--cl-line)] pt-3">
            {actionStep === 'none' ? (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-[12px] text-[var(--cl-mute)]">
                  Publicado el {formatShortDate(listing.creadoEn)}. Toda operación aquí es simulada localmente.
                </p>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => onReserveToggle(listing)}
                    className="cl-btn-sec flex min-h-[42px] items-center gap-1.5 rounded-[12px] px-4 py-2 text-[12.5px] font-bold"
                  >
                    <BookmarkCheck className="h-4 w-4" />
                    <span>
                      {listing.estadoPublicacion === 'reservada'
                        ? 'Liberar reserva (Simulado)'
                        : 'Reservar (Simulado)'}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setActionStep('confirm_acquire')}
                    className="cl-grad flex min-h-[42px] items-center gap-1.5 rounded-[12px] px-4 py-2 text-[12.5px] font-bold text-white"
                  >
                    {listing.tipoPublicacion === 'intercambio' ? (
                      <>
                        <Repeat className="h-4 w-4" />
                        <span>Proponer intercambio (Simulado)</span>
                      </>
                    ) : listing.tipoPublicacion === 'donacion' ? (
                      <span>Solicitar donación (Simulado)</span>
                    ) : (
                      <span>Simular compra ({priceDisplay})</span>
                    )}
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-3 rounded-[14px] border border-[var(--cl-pur)]/35 bg-[var(--cl-soft)] p-3.5 text-[13px]">
                <p className="font-bold text-[var(--cl-ink)]">
                  {listing.tipoPublicacion === 'intercambio'
                    ? 'Confirmar intercambio simulado'
                    : listing.tipoPublicacion === 'donacion'
                      ? 'Confirmar recepción de donación simulada'
                      : `Confirmar adquisición simulada (${priceDisplay})`}
                </p>

                {listing.tipoPublicacion === 'intercambio' && (
                  <div>
                    <label
                      htmlFor="swap-garment-select"
                      className="mb-1 block text-[12px] font-semibold text-[var(--cl-mute)]"
                    >
                      Elige la prenda de tu armario que entregarías en intercambio (pasará a estado «intercambiada» conservando su historial):
                    </label>
                    {activeGarments.length === 0 ? (
                      <p className="text-[12px] text-[var(--cl-bad)]">
                        No tienes prendas activas en tu armario para ofrecer en intercambio.
                      </p>
                    ) : (
                      <select
                        id="swap-garment-select"
                        value={selectedSwapGarmentId}
                        onChange={(e) => setSelectedSwapGarmentId(e.target.value)}
                        className="w-full rounded-[12px] border border-[var(--cl-line)] bg-[var(--cl-card)] px-3 py-2 text-[13px]"
                      >
                        {activeGarments.map((g) => (
                          <option key={g.id} value={g.id}>
                            {g.nombre} ({g.log.length} {g.log.length === 1 ? 'uso' : 'usos'}
                            {g.talla ? ` · Talla ${g.talla}` : ''})
                          </option>
                        ))}
                      </select>
                    )}
                  </div>
                )}

                <label className="flex cursor-pointer items-center gap-2 text-[12.5px] font-semibold text-[var(--cl-ink)]">
                  <input
                    type="checkbox"
                    checked={addToWardrobe}
                    onChange={(e) => setAddToWardrobe(e.target.checked)}
                    className="h-4 w-4 accent-[var(--cl-pur)]"
                  />
                  <span>
                    Incorporar «{listing.titulo}» a mi armario digital activo al confirmar
                  </span>
                </label>

                <div className="flex flex-wrap justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setActionStep('none')}
                    className="cl-btn-sec min-h-[40px] rounded-[12px] px-4 py-2 text-[12.5px] font-bold"
                  >
                    Volver
                  </button>
                  <button
                    type="button"
                    disabled={listing.tipoPublicacion === 'intercambio' && !swapGarment}
                    onClick={() => {
                      onSimulateAcquire({
                        listing,
                        addToWardrobe,
                        offeredGarment: swapGarment,
                      });
                      onClose();
                    }}
                    className="cl-grad min-h-[40px] rounded-[12px] px-4 py-2 text-[12.5px] font-bold text-white disabled:opacity-60"
                  >
                    Confirmar operación simulada
                  </button>
                </div>
              </div>
            )}
          </section>
        )}
      </div>
    </ModalShell>
  );
}

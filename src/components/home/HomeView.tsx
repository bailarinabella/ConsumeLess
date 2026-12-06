import { useMemo } from 'react';
import {
  Check,
  Clock,
  Info,
  Plus,
  SearchCheck,
  Sparkles,
} from 'lucide-react';
import { BRAND_LOGO_SRC } from '../../constants/brand';
import {
  isGarmentActive,
  type ConsumeLessData,
  type Garment,
  type Outfit,
} from '../../types/domain';
import { daysRemaining, formatCurrency } from '../../utils/format';
import { computeForgottenGarments, computeStatistics } from '../../utils/stats';
import { GarmentThumbnail } from '../ui/GarmentThumbnail';
import { OutfitCollage } from '../ui/OutfitCollage';

interface HomeViewProps {
  data: ConsumeLessData;
  onGoToWardrobe: () => void;
  onGoToOutfits: () => void;
  onGoToEvaluator: () => void;
  onGoToWaitlist: () => void;
  onGoToForgotten: () => void;
  onGoToSecondLife?: (garmentId?: string) => void;
  onGoToStats: () => void;
  onGoToProfile: () => void;
  onAddGarment: () => void;
  onGenerateWithGarment: (garmentId: string) => void;
  onLogOutfitWear: (outfit: Outfit) => void;
  onSwitchToDemo: () => void;
  onStartEmptyReal: () => void;
}

export function HomeView({
  data,
  onGoToWardrobe,
  onGoToOutfits,
  onGoToEvaluator,
  onGoToWaitlist,
  onGoToForgotten,
  onGoToSecondLife,
  onGoToStats,
  onGoToProfile,
  onAddGarment,
  onGenerateWithGarment,
  onLogOutfitWear,
  onSwitchToDemo,
  onStartEmptyReal,
}: HomeViewProps) {
  const stats = useMemo(() => computeStatistics(data, '30d'), [data]);
  const forgotten = useMemo(() => computeForgottenGarments(data.garments, 30), [data.garments]);

  const activeMap = useMemo(
    () => new Map(data.garments.filter((g) => isGarmentActive(g)).map((g) => [g.id, g])),
    [data.garments],
  );

  const forgottenPreview = useMemo(() => {
    const never = forgotten.neverUsed.map((g) => ({
      garment: g,
      tag: 'Nunca usada',
    }));
    const old = forgotten.longAgoUsed.map((entry) => ({
      garment: entry.garment,
      tag: `Hace ${entry.daysSinceLastUse} d`,
    }));
    return [...never, ...old].slice(0, 6);
  }, [forgotten]);

  const latestFavoriteOutfit = useMemo(() => {
    return (
      data.outfits.find(
        (o) => o.favorito && o.itemIds.every((id) => activeMap.has(id)),
      ) || null
    );
  }, [data.outfits, activeMap]);

  const latestOutfitItems: Garment[] = useMemo(() => {
    if (!latestFavoriteOutfit) return [];
    return latestFavoriteOutfit.itemIds
      .map((id) => activeMap.get(id))
      .filter((g): g is Garment => Boolean(g));
  }, [latestFavoriteOutfit, activeMap]);

  const pendingWaitlist = useMemo(
    () =>
      data.waitlist
        .filter((w) => w.decision === 'pendiente')
        .sort((a, b) => a.fechaRevision - b.fechaRevision),
    [data.waitlist],
  );

  const greetingName = data.profile.nombre.trim();

  return (
    <div className="space-y-5">
      {data.mode === 'demo' && (
        <div className="cl-card flex flex-wrap items-center justify-between gap-3 border-[var(--cl-pur)]/35 bg-[var(--cl-soft)] p-3.5">
          <div className="flex min-w-0 flex-1 items-start gap-2.5 text-[12.5px] text-[var(--cl-ink)]">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-[var(--cl-pur-ink)]" />
            <p>
              <strong>Modo demostración activo (Sofía Martínez):</strong> estás explorando un
              espacio ficticio completo e independiente. Tus prendas y registros reales permanecen
              guardados aparte sin alterarse.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={onGoToProfile}
              className="cl-btn-sec min-h-[38px] rounded-[12px] px-3 py-1.5 text-[12px] font-bold"
            >
              Configurar demo
            </button>
            <button
              type="button"
              onClick={onStartEmptyReal}
              className="cl-btn-outline min-h-[38px] rounded-[12px] px-3.5 py-1.5 text-[12px] font-bold text-[var(--cl-pur-ink)] shadow-xs"
            >
              Volver a mi espacio real
            </button>
          </div>
        </div>
      )}

      <section className="cl-grad relative overflow-hidden rounded-[24px] p-5 text-white shadow-sm sm:p-6">
        <div className="relative z-10 flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
          <div className="space-y-2.5">
            <div className="inline-flex items-center rounded-[14px] bg-white/95 px-3 py-1.5 shadow-xs">
              <img
                src={BRAND_LOGO_SRC}
                alt="ConsumeLess — Menos consumo, más posibilidades"
                className="h-9 w-auto object-contain sm:h-11"
              />
            </div>

            <div>
              <h1 className="text-[22px] font-extrabold tracking-tight sm:text-[26px]">
                {greetingName ? `Hola, ${greetingName}` : 'Menos consumo, más posibilidades'}
              </h1>
              <p className="max-w-xl text-[13.5px] text-white/90">
                Aprovecha lo que ya tienes antes de realizar nuevas compras. Todo se guarda en tu
                dispositivo y tú decides cuándo consultar a Gemini.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap gap-2.5 md:shrink-0">
            <button
              type="button"
              onClick={onGoToEvaluator}
              className="flex min-h-[44px] items-center gap-1.5 rounded-[14px] bg-white px-4 py-2.5 text-[13px] font-bold text-[var(--cl-navy)] shadow-xs"
            >
              <SearchCheck className="h-4 w-4 text-[var(--cl-pur)]" />
              <span>¿Quiero comprar algo?</span>
            </button>

            <button
              type="button"
              onClick={onGoToOutfits}
              className="flex min-h-[44px] items-center gap-1.5 rounded-[14px] bg-white/20 px-4 py-2.5 text-[13px] font-bold text-white backdrop-blur-xs"
            >
              <Sparkles className="h-4 w-4" />
              <span>Generar outfit</span>
            </button>

            <button
              type="button"
              onClick={onAddGarment}
              className="flex min-h-[44px] items-center gap-1.5 rounded-[14px] bg-white/20 px-4 py-2.5 text-[13px] font-bold text-white backdrop-blur-xs"
            >
              <Plus className="h-4 w-4" />
              <span>Agregar prenda</span>
            </button>
          </div>
        </div>
      </section>

      {data.mode === 'real' && data.garments.length === 0 && (
        <div className="cl-card flex flex-wrap items-center justify-between gap-3 p-4">
          <div className="space-y-0.5">
            <p className="text-[14.5px] font-bold text-[var(--cl-ink)]">
              Tu espacio real inicia en cero
            </p>
            <p className="text-[12.5px] text-[var(--cl-mute)]">
              Registra tus propias prendas con foto o manualmente, o activa el modo demostración si
              deseas explorar un armario poblado primero.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={onAddGarment}
              className="cl-grad min-h-[40px] rounded-[12px] px-4 py-2 text-[12.5px] font-bold text-white"
            >
              Registrar prenda
            </button>
            <button
              type="button"
              onClick={onSwitchToDemo}
              className="cl-btn-sec min-h-[40px] rounded-[12px] px-4 py-2 text-[12.5px] font-bold"
            >
              Explorar demo
            </button>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <button
          type="button"
          onClick={onGoToWardrobe}
          className="cl-card flex items-center justify-between p-4 text-left transition-colors hover:border-[var(--cl-blue)]"
        >
          <div>
            <p className="text-[12px] font-semibold text-[var(--cl-mute)]">Prendas activas</p>
            <p className="mt-0.5 text-[24px] font-extrabold text-[var(--cl-ink)] tabular-nums">
              {stats.activeGarments}
            </p>
          </div>
          <span className="text-[12px] font-bold text-[var(--cl-blue-ink)]">Ver armario →</span>
        </button>

        <button
          type="button"
          onClick={onGoToStats}
          className="cl-card flex items-center justify-between p-4 text-left transition-colors hover:border-[var(--cl-pur)]"
        >
          <div>
            <p className="text-[12px] font-semibold text-[var(--cl-mute)]">
              Aprovechamiento (30 d)
            </p>
            <p className="mt-0.5 text-[24px] font-extrabold text-[var(--cl-pur-ink)] tabular-nums">
              {stats.utilizationRate30d}%
            </p>
          </div>
          <span className="text-[12px] font-bold text-[var(--cl-pur-ink)]">Estadísticas →</span>
        </button>

        <button
          type="button"
          onClick={onGoToWaitlist}
          className="cl-card flex items-center justify-between p-4 text-left transition-colors hover:border-[var(--cl-ok)]"
        >
          <div>
            <p className="text-[12px] font-semibold text-[var(--cl-mute)]">
              Compras evitadas confirmadas
            </p>
            <p className="mt-0.5 text-[24px] font-extrabold text-[var(--cl-ok)] tabular-nums">
              {stats.confirmedAvoidedCount}
            </p>
          </div>
          <span className="text-[12px] font-bold text-[var(--cl-ok)]">Lista de espera →</span>
        </button>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <section className="cl-card space-y-3 p-4 lg:col-span-7">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-[16px] font-bold text-[var(--cl-ink)]">
                Prendas para redescubrir
              </h2>
              <p className="text-[12px] text-[var(--cl-mute)]">
                Separamos las que nunca se han usado de las que llevan tiempo sin rotación.
              </p>
            </div>
            <div className="flex items-center gap-3 shrink-0">
              {onGoToSecondLife && (
                <button
                  type="button"
                  onClick={() => onGoToSecondLife()}
                  className="text-[12.5px] font-bold text-[var(--cl-blue-ink)]"
                >
                  Segunda vida →
                </button>
              )}
              <button
                type="button"
                onClick={onGoToForgotten}
                className="text-[12.5px] font-bold text-[var(--cl-pur-ink)]"
              >
                Ver todas →
              </button>
            </div>
          </div>

          {forgottenPreview.length === 0 ? (
            <p className="rounded-[14px] bg-[var(--cl-bg)] p-4 text-[13px] text-[var(--cl-mute)]">
              {stats.activeGarments === 0
                ? 'Agrega prendas a tu armario para identificar oportunidades de combinación.'
                : 'Todas tus prendas activas tienen uso reciente en los últimos 30 días.'}
            </p>
          ) : (
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
              {forgottenPreview.map(({ garment, tag }) => (
                <button
                  key={garment.id}
                  type="button"
                  onClick={() => onGenerateWithGarment(garment.id)}
                  className="rounded-[14px] border border-[var(--cl-line)] bg-[var(--cl-bg)] p-2 text-left transition-colors hover:border-[var(--cl-pur)]"
                >
                  <GarmentThumbnail
                    nombre={garment.nombre}
                    categoria={garment.categoria}
                    color={garment.color}
                    thumb={garment.thumb}
                    img={garment.img}
                  />
                  <p className="mt-1.5 truncate text-[12.5px] font-bold text-[var(--cl-ink)]">
                    {garment.nombre}
                  </p>
                  <p className="text-[11px] font-semibold text-[var(--cl-pur-ink)]">{tag}</p>
                </button>
              ))}
            </div>
          )}
        </section>

        <div className="space-y-4 lg:col-span-5">
          <section className="cl-card space-y-3 p-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-[16px] font-bold text-[var(--cl-ink)]">Outfit destacado</h2>
              <button
                type="button"
                onClick={onGoToOutfits}
                className="text-[12.5px] font-bold text-[var(--cl-pur-ink)]"
              >
                Generar otro →
              </button>
            </div>

            {latestFavoriteOutfit && latestOutfitItems.length > 0 ? (
              <div className="space-y-3">
                <OutfitCollage
                  items={latestOutfitItems}
                  mode="flatlay"
                  compact
                  customColors={data.profile.coloresPersonalizados}
                  subtitle={latestFavoriteOutfit.criterios.ocasion}
                />
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate text-[13.5px] font-bold text-[var(--cl-ink)]">
                      {latestFavoriteOutfit.resumenEstilo || latestFavoriteOutfit.criterios.ocasion}
                    </p>
                    <p className="text-[12px] text-[var(--cl-mute)] tabular-nums">
                      Usado {latestFavoriteOutfit.usadoEn.length}{' '}
                      {latestFavoriteOutfit.usadoEn.length === 1 ? 'vez' : 'veces'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onLogOutfitWear(latestFavoriteOutfit)}
                    className="cl-grad flex min-h-[38px] items-center gap-1 rounded-[12px] px-3 py-1.5 text-[12px] font-bold text-white"
                  >
                    <Check className="h-3.5 w-3.5" />
                    <span>Lo usé hoy</span>
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-2.5 rounded-[14px] bg-[var(--cl-bg)] p-4 text-center">
                <p className="text-[13px] text-[var(--cl-mute)]">
                  Aún no tienes outfits guardados en favoritos.
                </p>
                <button
                  type="button"
                  onClick={onGoToOutfits}
                  className="cl-grad min-h-[40px] rounded-[12px] px-4 py-2 text-[12.5px] font-bold text-white"
                >
                  Crear combinación con IA
                </button>
              </div>
            )}
          </section>

          <section className="cl-card space-y-3 p-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-[16px] font-bold text-[var(--cl-ink)]">
                Lista de espera ({pendingWaitlist.length})
              </h2>
              <button
                type="button"
                onClick={onGoToWaitlist}
                className="text-[12.5px] font-bold text-[var(--cl-pur-ink)]"
              >
                Abrir lista →
              </button>
            </div>

            {pendingWaitlist.length === 0 ? (
              <p className="text-[12.5px] text-[var(--cl-mute)]">
                No tienes artículos pendientes de revisión ahora mismo.
              </p>
            ) : (
              <div className="space-y-2">
                {pendingWaitlist.slice(0, 3).map((item) => {
                  const days = daysRemaining(item.fechaRevision);
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={onGoToWaitlist}
                      className="flex w-full items-center justify-between gap-2 rounded-[12px] bg-[var(--cl-bg)] p-2.5 text-left"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-[13px] font-bold text-[var(--cl-ink)]">
                          {item.nombre}
                        </p>
                        <p className="text-[11.5px] text-[var(--cl-mute)]">
                          {item.precio != null ? formatCurrency(item.precio) : 'Sin precio'} ·{' '}
                          {item.categoria || 'Sin categoría'}
                        </p>
                      </div>
                      <span className="flex shrink-0 items-center gap-1 text-[11.5px] font-bold text-[var(--cl-pur-ink)] tabular-nums">
                        <Clock className="h-3.5 w-3.5" />
                        <span>{days > 0 ? `${days} d` : 'Listo'}</span>
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}

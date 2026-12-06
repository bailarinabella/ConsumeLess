import { useMemo, useState } from 'react';
import { BarChart3, Clock, Heart, Info, ShieldCheck, TrendingDown } from 'lucide-react';
import type { ConsumeLessData } from '../../types/domain';
import { formatCurrency } from '../../utils/format';
import { computeStatistics, type TimeFilter } from '../../utils/stats';
import { GarmentThumbnail } from '../ui/GarmentThumbnail';

interface StatsViewProps {
  data: ConsumeLessData;
  onGoToWardrobe: () => void;
  onGoToWaitlist: () => void;
}

const FILTER_OPTIONS: Array<{ id: TimeFilter; label: string }> = [
  { id: '30d', label: 'Últimos 30 días' },
  { id: '90d', label: 'Últimos 90 días' },
  { id: 'all', label: 'Todo el historial' },
];

export function StatsView({ data, onGoToWardrobe, onGoToWaitlist }: StatsViewProps) {
  const [filter, setFilter] = useState<TimeFilter>('30d');
  const [showAllFreq, setShowAllFreq] = useState(false);

  const stats = useMemo(() => computeStatistics(data, filter), [data, filter]);

  const maxTimelineCount = Math.max(1, ...stats.timelineSeries.map((b) => b.count));
  const maxCategoryCount = Math.max(
    1,
    ...stats.categoryBreakdown.map((c) => Math.max(c.uses, c.itemCount)),
  );

  const visibleFrequencies = showAllFreq
    ? stats.garmentFrequencies
    : stats.garmentFrequencies.slice(0, 8);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-[24px] font-extrabold tracking-tight text-[var(--cl-ink)]">
            Estadísticas reales
          </h1>
          <p className="text-[13px] text-[var(--cl-mute)]">
            Indicadores calculados en código exclusivamente con tus registros confirmados.
          </p>
        </div>

        <div
          role="group"
          aria-label="Periodo de análisis"
          className="inline-flex rounded-[14px] border border-[var(--cl-line)] bg-[var(--cl-card)] p-1"
        >
          {FILTER_OPTIONS.map((opt) => {
            const active = filter === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                aria-pressed={active}
                onClick={() => setFilter(opt.id)}
                className={`min-h-[36px] rounded-[10px] px-3 py-1.5 text-[12px] font-bold transition-colors ${
                  active
                    ? 'cl-grad text-white'
                    : 'text-[var(--cl-mute)] hover:text-[var(--cl-ink)]'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </div>

      <div className="flex items-start gap-2.5 rounded-[16px] bg-[var(--cl-soft)] p-3.5 text-[12.5px] text-[var(--cl-ink)]">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-[var(--cl-pur-ink)]" />
        <p>
          Guardar un outfit o evaluarlo con IA no suma usos ni ahorro automático. Cada métrica
          refleja únicamente prendas registradas, usos confirmados y decisiones explícitas en tu
          lista de espera.
        </p>
      </div>

      {stats.totalGarments === 0 && data.waitlist.length === 0 ? (
        <div className="cl-card flex flex-col items-center gap-3 p-8 text-center">
          <BarChart3 className="h-8 w-8 text-[var(--cl-pur-ink)]" />
          <p className="text-[15px] font-bold text-[var(--cl-ink)]">
            Aún no hay registros suficientes para graficar
          </p>
          <p className="max-w-md text-[13px] text-[var(--cl-mute)]">
            Cuando registres prendas, marques cuándo las usas o confirmes decisiones en tu lista de
            espera, verás tus indicadores aquí en tiempo real.
          </p>
          <button
            type="button"
            onClick={onGoToWardrobe}
            className="cl-grad min-h-[44px] rounded-[14px] px-5 py-2.5 text-[13px] font-bold text-white"
          >
            Ir al armario
          </button>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <div className="cl-card p-4">
              <p className="text-[12px] font-semibold text-[var(--cl-mute)]">Prendas registradas</p>
              <p className="mt-1 text-[26px] font-extrabold text-[var(--cl-ink)] tabular-nums">
                {stats.totalGarments}
              </p>
              <p className="mt-1 text-[11.5px] text-[var(--cl-mute)] tabular-nums">
                {stats.activeGarments} activas
                {stats.archivedGarments > 0 ? ` · ${stats.archivedGarments} archivadas` : ''}
                {stats.secondLifeGarments > 0 ? ` · ${stats.secondLifeGarments} segunda vida` : ''}
              </p>
            </div>

            <div className="cl-card p-4">
              <p className="text-[12px] font-semibold text-[var(--cl-mute)]">
                Usadas en últimos 30 d
              </p>
              <p className="mt-1 text-[26px] font-extrabold text-[var(--cl-blue-ink)] tabular-nums">
                {stats.usedLast30DaysCount}
              </p>
              <p className="mt-1 text-[11.5px] text-[var(--cl-mute)] tabular-nums">
                de {stats.activeGarments} prendas activas ({stats.utilizationRate30d}%)
              </p>
            </div>

            <div className="cl-card p-4">
              <p className="text-[12px] font-semibold text-[var(--cl-mute)]">
                Aprovechamiento ({filter === 'all' ? 'total' : filter})
              </p>
              <p className="mt-1 text-[26px] font-extrabold text-[var(--cl-pur-ink)] tabular-nums">
                {stats.utilizationRateFilter}%
              </p>
              <p className="mt-1 text-[11.5px] text-[var(--cl-mute)] tabular-nums">
                {stats.usedInFilterCount} prendas · {stats.totalUsesInFilter} usos
              </p>
            </div>

            <div className="cl-card p-4">
              <p className="text-[12px] font-semibold text-[var(--cl-mute)]">Outfits favoritos</p>
              <p className="mt-1 flex items-center gap-1.5 text-[26px] font-extrabold text-[var(--cl-ink)] tabular-nums">
                <Heart className="h-5 w-5 text-[var(--cl-pur-ink)]" />
                <span>{stats.savedOutfitsCount}</span>
              </p>
              <p className="mt-1 text-[11.5px] text-[var(--cl-mute)] tabular-nums">
                {stats.confirmedOutfitWears} usos confirmados en el periodo
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
            <div className="cl-card space-y-1 p-4">
              <div className="flex items-center gap-1.5 text-[12px] font-semibold text-[var(--cl-mute)]">
                <ShieldCheck className="h-4 w-4 text-[var(--cl-ok)]" />
                <span>Compras evitadas confirmadas</span>
              </div>
              <p className="text-[26px] font-extrabold text-[var(--cl-ok)] tabular-nums">
                {stats.confirmedAvoidedCount}
              </p>
              <p className="text-[11.5px] text-[var(--cl-mute)] tabular-nums">
                Solo cuenta decisiones confirmadas manualmente · {stats.confirmedBoughtCount}{' '}
                compradas
              </p>
            </div>

            <div className="cl-card space-y-1 p-4">
              <p className="text-[12px] font-semibold text-[var(--cl-mute)]">
                Gasto potencialmente evitado
              </p>
              <p className="text-[26px] font-extrabold text-[var(--cl-ink)] tabular-nums">
                {formatCurrency(stats.potentiallyAvoidedSpend)}
              </p>
              <p className="text-[11.5px] text-[var(--cl-mute)]">
                Suma opcional de precios ({stats.avoidedWithPriceCount} con precio). No representa
                ahorro financiero real.
              </p>
            </div>

            <div className="cl-card space-y-1 p-4">
              <div className="flex items-center gap-1.5 text-[12px] font-semibold text-[var(--cl-mute)]">
                <TrendingDown className="h-4 w-4 text-[var(--cl-blue-ink)]" />
                <span>Cambio en urgencia de compra</span>
              </div>
              {stats.urgencyStats.evaluatedCount > 0 &&
              stats.urgencyStats.avgBefore != null &&
              stats.urgencyStats.avgAfter != null ? (
                <>
                  <p className="text-[24px] font-extrabold text-[var(--cl-ink)] tabular-nums">
                    {stats.urgencyStats.avgBefore} → {stats.urgencyStats.avgAfter}{' '}
                    <span className="text-[14px] font-bold text-[var(--cl-pur-ink)]">
                      ({stats.urgencyStats.delta != null && stats.urgencyStats.delta > 0 ? '+' : ''}
                      {stats.urgencyStats.delta})
                    </span>
                  </p>
                  <p className="text-[11.5px] text-[var(--cl-mute)] tabular-nums">
                    Promedio voluntario (1–5) antes y después de reflexionar en{' '}
                    {stats.urgencyStats.evaluatedCount}{' '}
                    {stats.urgencyStats.evaluatedCount === 1 ? 'evaluación' : 'evaluaciones'}.
                  </p>
                </>
              ) : (
                <>
                  <p className="text-[20px] font-extrabold text-[var(--cl-mute)]">Sin datos aún</p>
                  <p className="text-[11.5px] text-[var(--cl-mute)]">
                    Registra voluntariamente tu nivel de urgencia antes y después en el evaluador o
                    lista de espera.
                  </p>
                </>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <section className="cl-card space-y-3 p-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-[15px] font-bold text-[var(--cl-ink)]">
                  Usos confirmados en el tiempo
                </h2>
                <span className="text-[12px] font-semibold text-[var(--cl-mute)] tabular-nums">
                  Total histórico: {stats.totalUsesAllTime}
                </span>
              </div>

              <div className="flex h-[170px] items-end gap-2 pt-4">
                {stats.timelineSeries.map((bucket) => {
                  const pct = Math.round((bucket.count / maxTimelineCount) * 100);
                  return (
                    <div
                      key={bucket.label}
                      className="flex h-full flex-1 flex-col items-center justify-end gap-1.5"
                    >
                      <span className="text-[11.5px] font-bold text-[var(--cl-ink)] tabular-nums">
                        {bucket.count}
                      </span>
                      <div className="flex h-[110px] w-full items-end rounded-[10px] bg-[var(--cl-soft)] p-1">
                        <div
                          className="cl-grad w-full rounded-[7px] transition-all"
                          style={{ height: `${Math.max(bucket.count > 0 ? 10 : 4, pct)}%` }}
                        />
                      </div>
                      <span className="text-center text-[11px] font-semibold text-[var(--cl-mute)]">
                        {bucket.label}
                      </span>
                    </div>
                  );
                })}
              </div>
            </section>

            <section className="cl-card space-y-3 p-4">
              <h2 className="text-[15px] font-bold text-[var(--cl-ink)]">
                Uso por categoría de armario
              </h2>
              <div className="space-y-2.5">
                {stats.categoryBreakdown.map((cat) => {
                  const pct = Math.round((cat.uses / maxCategoryCount) * 100);
                  return (
                    <div key={cat.category} className="space-y-1">
                      <div className="flex items-center justify-between text-[12.5px]">
                        <span className="font-semibold text-[var(--cl-ink)]">
                          {cat.category}{' '}
                          <span className="font-normal text-[var(--cl-mute)] tabular-nums">
                            ({cat.itemCount} {cat.itemCount === 1 ? 'prenda' : 'prendas'})
                          </span>
                        </span>
                        <span className="font-bold text-[var(--cl-blue-ink)] tabular-nums">
                          {cat.uses} {cat.uses === 1 ? 'uso' : 'usos'}
                        </span>
                      </div>
                      <div className="h-2.5 overflow-hidden rounded-full bg-[var(--cl-soft)]">
                        <div
                          className="cl-grad h-full rounded-full"
                          style={{ width: `${cat.uses > 0 ? Math.max(6, pct) : 0}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <section className="cl-card space-y-3 p-4">
              <h2 className="text-[15px] font-bold text-[var(--cl-ink)]">
                Prendas más utilizadas
              </h2>
              {stats.mostUsed.length === 0 ? (
                <p className="text-[13px] text-[var(--cl-mute)]">
                  Aún no registras usos en este periodo.
                </p>
              ) : (
                <div className="space-y-2.5">
                  {stats.mostUsed.map(({ garment, uses }) => (
                    <div
                      key={garment.id}
                      className="flex items-center gap-3 rounded-[14px] bg-[var(--cl-bg)] p-2.5"
                    >
                      <GarmentThumbnail
                        nombre={garment.nombre}
                        categoria={garment.categoria}
                        color={garment.color}
                        thumb={garment.thumb}
                        img={garment.img}
                        className="h-12 w-12 shrink-0 rounded-[10px]"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[13.5px] font-bold text-[var(--cl-ink)]">
                          {garment.nombre}
                        </p>
                        <p className="text-[11.5px] text-[var(--cl-mute)]">
                          {[garment.categoria || 'Sin categoría', garment.color]
                            .filter(Boolean)
                            .join(' · ')}
                        </p>
                      </div>
                      <span className="shrink-0 text-[13px] font-extrabold text-[var(--cl-blue-ink)] tabular-nums">
                        {uses} {uses === 1 ? 'uso' : 'usos'}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section className="cl-card space-y-3 p-4">
              <h2 className="text-[15px] font-bold text-[var(--cl-ink)]">
                Prendas menos utilizadas
              </h2>
              {stats.leastUsed.length === 0 ? (
                <p className="text-[13px] text-[var(--cl-mute)]">
                  No hay prendas activas registradas aún.
                </p>
              ) : (
                <div className="space-y-2.5">
                  {stats.leastUsed.map(({ garment, uses, neverUsed }) => (
                    <div
                      key={garment.id}
                      className="flex items-center gap-3 rounded-[14px] bg-[var(--cl-bg)] p-2.5"
                    >
                      <GarmentThumbnail
                        nombre={garment.nombre}
                        categoria={garment.categoria}
                        color={garment.color}
                        thumb={garment.thumb}
                        img={garment.img}
                        className="h-12 w-12 shrink-0 rounded-[10px]"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[13.5px] font-bold text-[var(--cl-ink)]">
                          {garment.nombre}
                        </p>
                        <p className="text-[11.5px] text-[var(--cl-mute)]">
                          {neverUsed
                            ? 'Nunca registrada como usada'
                            : `Usada hace tiempo (${garment.log.length} total)`}
                        </p>
                      </div>
                      <span className="shrink-0 text-[13px] font-extrabold text-[var(--cl-pur-ink)] tabular-nums">
                        {uses} {uses === 1 ? 'uso' : 'usos'}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>

          <section className="cl-card space-y-3 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-[15px] font-bold text-[var(--cl-ink)]">
                  Costo por uso confirmado
                </h2>
                <p className="text-[12px] text-[var(--cl-mute)]">
                  Calculado únicamente en prendas con precio registrado (&gt; $0) y al menos un uso
                  confirmado.
                </p>
              </div>
              {stats.avgCostPerUse != null && (
                <span className="rounded-[12px] bg-[var(--cl-soft)] px-3 py-1.5 text-[12.5px] font-bold text-[var(--cl-pur-ink)] tabular-nums">
                  Promedio: {formatCurrency(stats.avgCostPerUse)} / uso
                </span>
              )}
            </div>

            {stats.costPerUseItems.length === 0 ? (
              <p className="text-[13px] text-[var(--cl-mute)]">
                Aún no hay prendas con precio y uso confirmado para calcular costo por uso.
              </p>
            ) : (
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {stats.costPerUseItems.map((entry) => (
                  <div
                    key={entry.garment.id}
                    className="flex items-center justify-between gap-2 rounded-[14px] border border-[var(--cl-line)] bg-[var(--cl-bg)] p-3"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-[13px] font-bold text-[var(--cl-ink)]">
                        {entry.garment.nombre}
                      </p>
                      <p className="text-[11.5px] text-[var(--cl-mute)] tabular-nums">
                        {formatCurrency(entry.precio)} · {entry.uses}{' '}
                        {entry.uses === 1 ? 'uso' : 'usos'}
                      </p>
                    </div>
                    <span className="shrink-0 text-[13.5px] font-extrabold text-[var(--cl-ok)] tabular-nums">
                      {formatCurrency(entry.costPerUse)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>

          {stats.garmentFrequencies.length > 0 && (
            <section className="cl-card space-y-3 p-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-[15px] font-bold text-[var(--cl-ink)]">
                  Frecuencia de uso por prenda ({stats.garmentFrequencies.length})
                </h2>
                {stats.garmentFrequencies.length > 8 && (
                  <button
                    type="button"
                    onClick={() => setShowAllFreq((s) => !s)}
                    className="text-[12.5px] font-bold text-[var(--cl-pur-ink)]"
                  >
                    {showAllFreq ? 'Ver menos' : 'Ver todas'}
                  </button>
                )}
              </div>

              <div className="space-y-2">
                {visibleFrequencies.map(({ garment, uses }) => {
                  const maxUse = Math.max(1, stats.garmentFrequencies[0]?.uses || 1);
                  const wPct = Math.round((uses / maxUse) * 100);
                  return (
                    <div key={garment.id} className="space-y-1">
                      <div className="flex items-center justify-between text-[12.5px]">
                        <span className="truncate font-semibold text-[var(--cl-ink)]">
                          {garment.nombre}
                        </span>
                        <span className="shrink-0 font-bold text-[var(--cl-mute)] tabular-nums">
                          {uses} {uses === 1 ? 'uso' : 'usos'} ({garment.log.length} hist.)
                        </span>
                      </div>
                      <div className="h-2 overflow-hidden rounded-full bg-[var(--cl-soft)]">
                        <div
                          className="cl-grad h-full rounded-full"
                          style={{ width: `${uses > 0 ? Math.max(5, wPct) : 0}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {data.waitlist.some((w) => w.decision === 'pendiente') && (
            <div className="cl-card flex flex-wrap items-center justify-between gap-3 p-4">
              <div className="flex items-center gap-2.5 text-[13px] text-[var(--cl-ink)]">
                <Clock className="h-4 w-4 text-[var(--cl-pur-ink)]" />
                <span>
                  Tienes{' '}
                  <strong className="tabular-nums">
                    {data.waitlist.filter((w) => w.decision === 'pendiente').length}
                  </strong>{' '}
                  artículos en lista de espera sin decisión final todavía.
                </span>
              </div>
              <button
                type="button"
                onClick={onGoToWaitlist}
                className="cl-btn-sec min-h-[38px] rounded-[12px] px-3.5 py-1.5 text-[12.5px] font-bold"
              >
                Revisar lista de espera
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}

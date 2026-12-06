import {
  GARMENT_CATEGORIES,
  getGarmentStatus,
  isGarmentActive,
  type ConsumeLessData,
  type Garment,
  type GarmentCategory,
} from '../types/domain';

export const DAY_MS = 86_400_000;

export type TimeFilter = '30d' | '90d' | 'all';

function uniqueConfirmedTimestamps(log: number[], refNow: number): number[] {
  return Array.from(
    new Set(log.filter((ts) => typeof ts === 'number' && Number.isFinite(ts) && ts > 0 && ts <= refNow)),
  );
}

export function getUsesInRange(garment: Garment, filter: TimeFilter, refNow = Date.now()): number {
  const validLog = uniqueConfirmedTimestamps(garment.log, refNow);
  if (filter === 'all') {
    return validLog.length;
  }
  const days = filter === '30d' ? 30 : 90;
  const cutoff = refNow - days * DAY_MS;
  return validLog.filter((ts) => ts >= cutoff).length;
}

export function getUsesLast30Days(garment: Garment, refNow = Date.now()): number {
  return getUsesInRange(garment, '30d', refNow);
}

export function getLastUsedTimestamp(garment: Garment): number | null {
  if (garment.log.length === 0) return null;
  return Math.max(...garment.log);
}

export interface ForgottenGarmentsBreakdown {
  neverUsed: Garment[];
  longAgoUsed: Array<{ garment: Garment; lastUsedAt: number; daysSinceLastUse: number }>;
}

export function computeForgottenGarments(
  garments: Garment[],
  staleThresholdDays = 30,
  refNow = Date.now(),
): ForgottenGarmentsBreakdown {
  const active = garments.filter((g) => isGarmentActive(g));
  const neverUsed = active
    .filter((g) => g.log.length === 0)
    .sort((a, b) => a.creadaEn - b.creadaEn);

  const longAgoUsed = active
    .filter((g) => g.log.length > 0)
    .map((garment) => {
      const lastUsedAt = Math.max(...garment.log);
      const daysSinceLastUse = Math.max(0, Math.floor((refNow - lastUsedAt) / DAY_MS));
      return { garment, lastUsedAt, daysSinceLastUse };
    })
    .filter((entry) => entry.daysSinceLastUse >= staleThresholdDays || entry.garment.log.length <= 1)
    .sort((a, b) => a.lastUsedAt - b.lastUsedAt);

  return { neverUsed, longAgoUsed };
}

export interface GarmentCostPerUse {
  garment: Garment;
  uses: number;
  precio: number;
  costPerUse: number;
}

export interface ComputedStats {
  totalGarments: number;
  activeGarments: number;
  archivedGarments: number;
  secondLifeGarments: number;
  secondLifeBreakdown: {
    vendida: number;
    donada: number;
    intercambiada: number;
  };
  usedLast30DaysCount: number;
  usedInFilterCount: number;
  utilizationRate30d: number;
  utilizationRateFilter: number;
  totalUsesInFilter: number;
  totalUsesAllTime: number;
  savedOutfitsCount: number;
  confirmedOutfitWears: number;
  confirmedAvoidedCount: number;
  confirmedBoughtCount: number;
  potentiallyAvoidedSpend: number;
  avoidedWithPriceCount: number;
  avoidedWithoutPriceCount: number;
  urgencyStats: {
    evaluatedCount: number;
    avgBefore: number | null;
    avgAfter: number | null;
    delta: number | null;
  };
  mostUsed: Array<{ garment: Garment; uses: number }>;
  leastUsed: Array<{ garment: Garment; uses: number; neverUsed: boolean }>;
  garmentFrequencies: Array<{ garment: Garment; uses: number }>;
  costPerUseItems: GarmentCostPerUse[];
  avgCostPerUse: number | null;
  timelineSeries: Array<{ label: string; count: number }>;
  categoryBreakdown: Array<{ category: GarmentCategory; uses: number; itemCount: number }>;
}

export function computeStatistics(
  data: ConsumeLessData,
  filter: TimeFilter,
  refNow = Date.now(),
): ComputedStats {
  // Nota: data.visualReferences son inspiración externa y NUNCA se contabilizan aquí como prendas.
  const allGarments = data.garments;
  const active = allGarments.filter((g) => isGarmentActive(g));
  const archived = allGarments.filter((g) => getGarmentStatus(g) === 'archivada');
  const vendida = allGarments.filter((g) => getGarmentStatus(g) === 'vendida').length;
  const donada = allGarments.filter((g) => getGarmentStatus(g) === 'donada').length;
  const intercambiada = allGarments.filter((g) => getGarmentStatus(g) === 'intercambiada').length;
  const secondLifeGarments = vendida + donada + intercambiada;

  const usedLast30DaysCount = active.filter((g) => getUsesLast30Days(g, refNow) > 0).length;
  const usedInFilterCount = active.filter((g) => getUsesInRange(g, filter, refNow) > 0).length;

  const utilizationRate30d =
    active.length > 0 ? Math.round((usedLast30DaysCount / active.length) * 100) : 0;
  const utilizationRateFilter =
    active.length > 0 ? Math.round((usedInFilterCount / active.length) * 100) : 0;

  const garmentFrequencies = active
    .map((garment) => ({
      garment,
      uses: getUsesInRange(garment, filter, refNow),
    }))
    .sort((a, b) => b.uses - a.uses || b.garment.log.length - a.garment.log.length);

  // Se conservan todos los usos históricos confirmados, incluidos los de prendas que pasaron a segunda vida o archivo.
  const totalUsesInFilter = allGarments.reduce((sum, g) => sum + getUsesInRange(g, filter, refNow), 0);
  const totalUsesAllTime = allGarments.reduce(
    (sum, g) => sum + uniqueConfirmedTimestamps(g.log, refNow).length,
    0,
  );

  const mostUsed = garmentFrequencies.filter((x) => x.uses > 0).slice(0, 5);
  const leastUsed = [...garmentFrequencies]
    .sort((a, b) => a.uses - b.uses || a.garment.log.length - b.garment.log.length)
    .slice(0, 5)
    .map((x) => ({
      garment: x.garment,
      uses: x.uses,
      neverUsed: x.garment.log.length === 0,
    }));

  // Costo por uso: estrictamente cuando exista precio > 0 y al menos un uso confirmado
  const costPerUseItems: GarmentCostPerUse[] = active
    .filter((g) => g.precio != null && g.precio > 0 && uniqueConfirmedTimestamps(g.log, refNow).length > 0)
    .map((garment) => {
      const confirmedTotalUses = uniqueConfirmedTimestamps(garment.log, refNow).length;
      return {
        garment,
        uses: confirmedTotalUses,
        precio: garment.precio as number,
        costPerUse: (garment.precio as number) / confirmedTotalUses,
      };
    })
    .sort((a, b) => a.costPerUse - b.costPerUse);

  const avgCostPerUse =
    costPerUseItems.length > 0
      ? costPerUseItems.reduce((sum, item) => sum + item.costPerUse, 0) / costPerUseItems.length
      : null;

  const isTimestampInFilter = (ts: number | null | undefined): boolean => {
    if (filter === 'all') return true;
    if (typeof ts !== 'number' || !Number.isFinite(ts) || ts <= 0 || ts > refNow) return false;
    const days = filter === '30d' ? 30 : 90;
    return ts >= refNow - days * DAY_MS;
  };

  const activeIdSet = new Set(active.map((g) => g.id));
  const validFavorites = data.outfits.filter(
    (o) => o.favorito && o.itemIds.every((id) => activeIdSet.has(id)),
  );
  const savedOutfitsCount = validFavorites.filter((o) => isTimestampInFilter(o.creadoEn)).length;

  const confirmedOutfitWears = data.outfits.reduce((sum, o) => {
    const validWears = uniqueConfirmedTimestamps(o.usadoEn, refNow);
    if (filter === 'all') return sum + validWears.length;
    const days = filter === '30d' ? 30 : 90;
    const cutoff = refNow - days * DAY_MS;
    return sum + validWears.filter((ts) => ts >= cutoff).length;
  }, 0);

  // Compras evitadas y gasto potencialmente evitado (solo decisiones explícitas en rango)
  const avoided = data.waitlist.filter(
    (w) => w.decision === 'evitado' && isTimestampInFilter(w.decididoEn),
  );
  const bought = data.waitlist.filter(
    (w) => w.decision === 'comprado' && isTimestampInFilter(w.decididoEn),
  );

  const avoidedWithPrice = avoided.filter(
    (w) => w.precio != null && Number.isFinite(w.precio) && w.precio >= 0,
  );
  const potentiallyAvoidedSpend = avoidedWithPrice.reduce(
    (sum, w) => sum + (w.precio as number),
    0,
  );

  const urgencyPairs: Array<{ before: number; after: number }> = [];
  const waitlistAddedTimestamps = new Set<number>();

  for (const w of data.waitlist) {
    waitlistAddedTimestamps.add(w.agregadoEn);
    const refTs = w.decididoEn ?? w.agregadoEn;
    if (!isTimestampInFilter(refTs)) continue;
    if (
      typeof w.urgenciaInicial === 'number' &&
      typeof w.urgenciaPosterior === 'number' &&
      w.urgenciaInicial >= 1 &&
      w.urgenciaPosterior >= 1
    ) {
      urgencyPairs.push({ before: w.urgenciaInicial, after: w.urgenciaPosterior });
    }
  }
  for (const ev of data.evaluations) {
    if (waitlistAddedTimestamps.has(ev.creadoEn)) continue;
    if (!isTimestampInFilter(ev.creadoEn)) continue;
    if (
      typeof ev.respuestas?.urgenciaInicial === 'number' &&
      typeof ev.respuestas?.urgenciaPosterior === 'number'
    ) {
      urgencyPairs.push({
        before: ev.respuestas.urgenciaInicial,
        after: ev.respuestas.urgenciaPosterior,
      });
    }
  }

  const avgBefore =
    urgencyPairs.length > 0
      ? Number(
          (urgencyPairs.reduce((s, p) => s + p.before, 0) / urgencyPairs.length).toFixed(1),
        )
      : null;
  const avgAfter =
    urgencyPairs.length > 0
      ? Number(
          (urgencyPairs.reduce((s, p) => s + p.after, 0) / urgencyPairs.length).toFixed(1),
        )
      : null;

  // Serie dinámica temporal conserva usos históricos confirmados de todo el armario
  const bucketCount = filter === '30d' ? 4 : 6;
  const bucketDays = filter === '30d' ? 7 : filter === '90d' ? 15 : 30;
  const timelineSeries = Array.from({ length: bucketCount }, (_, idx) => {
    const reverseIdx = bucketCount - 1 - idx;
    const end = refNow - reverseIdx * bucketDays * DAY_MS;
    const start = end - bucketDays * DAY_MS;
    const count = allGarments.reduce(
      (sum, g) =>
        sum +
        uniqueConfirmedTimestamps(g.log, refNow).filter((ts) => ts >= start && ts < end).length,
      0,
    );
    let label = '';
    if (reverseIdx === 0) {
      label = filter === '30d' ? 'Esta sem.' : 'Reciente';
    } else if (filter === '30d') {
      label = `Hace ${reverseIdx} sem.`;
    } else {
      label = `-${reverseIdx * bucketDays}d`;
    }
    return { label, count };
  });

  const categoryBreakdown = GARMENT_CATEGORIES.map((category) => {
    const catActiveItems = active.filter((g) => g.categoria === category);
    const catAllItems = allGarments.filter((g) => g.categoria === category);
    const uses = catAllItems.reduce((sum, g) => sum + getUsesInRange(g, filter, refNow), 0);
    return { category, uses, itemCount: catActiveItems.length };
  });

  return {
    totalGarments: allGarments.length,
    activeGarments: active.length,
    archivedGarments: archived.length,
    secondLifeGarments,
    secondLifeBreakdown: { vendida, donada, intercambiada },
    usedLast30DaysCount,
    usedInFilterCount,
    utilizationRate30d,
    utilizationRateFilter,
    totalUsesInFilter,
    totalUsesAllTime,
    savedOutfitsCount,
    confirmedOutfitWears,
    confirmedAvoidedCount: avoided.length,
    confirmedBoughtCount: bought.length,
    potentiallyAvoidedSpend,
    avoidedWithPriceCount: avoidedWithPrice.length,
    avoidedWithoutPriceCount: avoided.length - avoidedWithPrice.length,
    urgencyStats: {
      evaluatedCount: urgencyPairs.length,
      avgBefore,
      avgAfter,
      delta:
        avgBefore != null && avgAfter != null
          ? Number((avgAfter - avgBefore).toFixed(1))
          : null,
    },
    mostUsed,
    leastUsed,
    garmentFrequencies,
    costPerUseItems,
    avgCostPerUse,
    timelineSeries,
    categoryBreakdown,
  };
}

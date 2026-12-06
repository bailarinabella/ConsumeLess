import {
  isGarmentActive,
  type CircularListing,
  type CircularListingStatus,
  type CircularListingType,
  type CircularTransactionRecord,
  type ConsumeLessData,
  type Garment,
  type GarmentCategory,
  type GarmentStatus,
  type PurchaseIdentifiedAttributes,
  type UserProfile,
} from '../types/domain';
import {
  categorizeSimilarGarments,
  type CategorizedSimilarityResult,
} from '../utils/similarity';

export interface CircularListingFilters {
  search: string;
  tipo: CircularListingType | 'all';
  categoria: GarmentCategory | 'all';
  estilo: string;
  color: string;
  talla: string;
  estadoConservacion: string;
  maxPrecioMXN: number | null;
  onlyAvailable: boolean;
}

export const DEFAULT_CIRCULAR_FILTERS: CircularListingFilters = {
  search: '',
  tipo: 'all',
  categoria: 'all',
  estilo: 'all',
  color: 'all',
  talla: 'all',
  estadoConservacion: 'all',
  maxPrecioMXN: null,
  onlyAvailable: true,
};

export interface CircularCompatibilityAssessment {
  score: number; // 0..100
  coincidenciasPerfil: string[];
  alertasPerfil: string[];
  redundancia: 'baja' | 'media' | 'alta';
  similarity: CategorizedSimilarityResult;
  recomendableExplorar: boolean;
}

export interface PublishGarmentInput {
  garment: Garment;
  publisherName: string;
  tipoPublicacion: CircularListingType;
  titulo: string;
  descripcion: string;
  estadoConservacion: string;
  precioMXN: number | null;
  intercambioBusca?: string;
  ubicacionReferencia?: string;
  isSimulated?: boolean;
}

export interface SimulateAcquisitionInput {
  listing: CircularListing;
  buyerName: string;
  addToWardrobe: boolean;
  offeredGarment?: Garment | null;
}

/**
 * Contrato asíncrono desacoplado de la persistencia para permitir conectar en el futuro
 * una base de datos compartida y transacciones reales sin reescribir los componentes UI.
 */
export interface CircularMarketplaceRepository {
  listListings(): Promise<CircularListing[]>;
  listTransactions(): Promise<CircularTransactionRecord[]>;
  publishFromGarment(input: PublishGarmentInput): Promise<CircularListing>;
  updateListing(listing: CircularListing): Promise<CircularListing>;
  changeStatus(
    listingId: string,
    status: CircularListingStatus,
    notes?: string,
  ): Promise<void>;
  simulateAcquisition(input: SimulateAcquisitionInput): Promise<{
    transaction: CircularTransactionRecord;
    acquiredGarment: Garment | null;
  }>;
}

function norm(s: string | undefined | null): string {
  return (s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

export function listingToPurchaseAttributes(
  listing: CircularListing,
): PurchaseIdentifiedAttributes {
  const details: string[] = [];
  if (listing.material) details.push(listing.material);
  if (listing.ajuste) details.push(listing.ajuste);
  if (listing.estampado && norm(listing.estampado) !== 'liso') {
    details.push(listing.estampado);
  }
  if (listing.descripcion) {
    details.push(listing.descripcion.slice(0, 140));
  }

  return {
    nombreSugerido: listing.titulo.slice(0, 45),
    categoria: listing.categoria,
    tipoPrenda: listing.tipoPrenda || listing.titulo,
    colorPrincipal: listing.color,
    colores: listing.colores.length > 0 ? listing.colores : listing.color ? [listing.color] : [],
    estampado: listing.estampado,
    estilo: listing.estilo,
    ajuste: listing.ajuste,
    funcion: `${listing.tipoPrenda || listing.categoria || 'Prenda'} ${listing.ocasiones.join(' ')}`.trim(),
    temporadas: listing.temporadas,
    ocasiones: listing.ocasiones,
    caracteristicasRelevantes: details,
  };
}

export function evaluateCircularListingCompatibility(
  listing: CircularListing,
  profile: UserProfile,
  garments: Garment[],
): CircularCompatibilityAssessment {
  const similarity = categorizeSimilarGarments(
    listingToPurchaseAttributes(listing),
    garments,
  );

  const coincidenciasPerfil: string[] = [];
  const alertasPerfil: string[] = [];
  let points = 42; // base neutral

  const listingText = norm(
    `${listing.titulo} ${listing.tipoPrenda} ${listing.descripcion} ${listing.material} ${listing.ajuste} ${listing.estampado} ${listing.estilo}`,
  );
  const listingColors = [listing.color, ...listing.colores]
    .map((c) => norm(c))
    .filter(Boolean);

  // 1. Estilos (estándar y personalizados)
  const userStyles = Array.from(
    new Set([...(profile.estilos || []), ...(profile.estilosPersonalizados || [])]),
  ).map(norm);
  if (listing.estilo && userStyles.includes(norm(listing.estilo))) {
    points += 16;
    coincidenciasPerfil.push(`Coincide con tu estilo ${listing.estilo}`);
  }

  // 2. Colores favoritos vs evitados
  const favColors = (profile.coloresFavoritos || []).map(norm);
  const avoidColors = (profile.coloresEvitar || []).map(norm);

  const matchedAvoidColor = (profile.coloresEvitar || []).find((c) => {
    const nc = norm(c);
    return (
      nc &&
      (listingColors.some((lc) => lc === nc || lc.includes(nc)) || listingText.includes(nc))
    );
  });
  if (matchedAvoidColor) {
    points -= 28;
    alertasPerfil.push(`Incluye tono que prefieres evitar (${matchedAvoidColor})`);
  } else {
    const matchedFavColor = (profile.coloresFavoritos || []).find((c) => {
      const nc = norm(c);
      return (
        nc &&
        (listingColors.some((lc) => lc === nc || lc.includes(nc)) ||
          (favColors.includes(nc) && listingText.includes(nc)))
      );
    });
    if (matchedFavColor) {
      points += 12;
      coincidenciasPerfil.push(`Tono afín a tu paleta (${matchedFavColor})`);
    }
  }
  void avoidColors;

  // 3. Materiales preferidos vs evitados (solo si el material está confirmado)
  if (listing.material) {
    const matNorm = norm(listing.material);
    const avoidedMat = (profile.materialesEvitados || []).find(
      (m) => norm(m) && (matNorm.includes(norm(m)) || norm(m).includes(matNorm)),
    );
    if (avoidedMat) {
      points -= 24;
      alertasPerfil.push(`Material que prefieres evitar (${listing.material})`);
    } else {
      const prefMat = (profile.materialesPreferidos || []).find(
        (m) => norm(m) && (matNorm.includes(norm(m)) || norm(m).includes(matNorm)),
      );
      if (prefMat) {
        points += 10;
        coincidenciasPerfil.push(`Material preferido (${listing.material})`);
      }
    }
  }

  // 4. Ajustes, cortes, escotes, mangas, calzado y accesorios
  const fits = profile.ajustesPreferidos || [];
  if (
    listing.ajuste &&
    !fits.includes('Sin preferencia') &&
    fits.includes(listing.ajuste)
  ) {
    points += 7;
    coincidenciasPerfil.push(`Ajuste ${listing.ajuste.toLowerCase()} acorde a tus gustos`);
  }

  const featureBanks = [
    ...(profile.cortesSiluetasPreferidos || []),
    ...(profile.escotesPreferidos || []),
    ...(profile.mangasPreferidas || []),
    ...(profile.calzadoPreferido || []),
    ...(profile.accesoriosPreferidos || []),
    ...(profile.detallesEsteticosFavoritos || []),
    ...(profile.preferenciasPersonalizadas || []),
  ];
  const matchedDetails: string[] = [];
  for (const feat of featureBanks) {
    const nf = norm(feat);
    if (nf.length >= 4 && listingText.includes(nf) && !matchedDetails.includes(feat)) {
      matchedDetails.push(feat);
    }
  }
  if (matchedDetails.length > 0) {
    points += Math.min(14, matchedDetails.length * 6);
    coincidenciasPerfil.push(`Encaja con tus preferencias: ${matchedDetails.slice(0, 2).join(', ')}`);
  }

  // 5. Detalles estéticos a evitar
  const avoidedDetail = (profile.detallesEsteticosEvitar || []).find((d) => {
    const nd = norm(d);
    if (!nd) return false;
    if (nd.includes('tacon') && /tac[oó]n\s*(alto|aguja|1[0-9]\s*cm)/.test(listingText)) {
      return true;
    }
    if (nd.includes('logo') && /logo\s*(grande|llamativo|estampado\s+frontal)/.test(listingText)) {
      return true;
    }
    return listingText.includes(nd);
  });
  if (avoidedDetail) {
    points -= 22;
    alertasPerfil.push(`Posible detalle que prefieres evitar (${avoidedDetail})`);
  }

  // 6. Ocasiones y clima predominante
  const matchedOccasions = listing.ocasiones.filter((o) =>
    (profile.ocasionesFrecuentes || []).includes(o),
  );
  if (matchedOccasions.length > 0) {
    points += Math.min(8, matchedOccasions.length * 4);
    coincidenciasPerfil.push(`Útil para ${matchedOccasions.slice(0, 2).join(' y ').toLowerCase()}`);
  }

  if (
    profile.climaPredominante &&
    profile.climaPredominante !== 'Variable' &&
    listing.temporadas.length > 0
  ) {
    if (
      (profile.climaPredominante === 'Calor' && listing.temporadas.includes('Calor')) ||
      (profile.climaPredominante === 'Frío' && listing.temporadas.includes('Frío')) ||
      (profile.climaPredominante === 'Templado' && listing.temporadas.includes('Templado'))
    ) {
      points += 5;
    }
  }

  // 7. Penalización consciente anti-redundancia contra el armario actual
  let redundancia: 'baja' | 'media' | 'alta' = 'baja';
  if (similarity.similar.length > 0) {
    redundancia = 'alta';
    points -= 26;
    const first = similarity.similar[0].garment;
    alertasPerfil.push(
      `Ya tienes ${similarity.similar.length} prenda${similarity.similar.length > 1 ? 's' : ''} muy similar${similarity.similar.length > 1 ? 'es' : ''} (ej. «${first.nombre}» con ${first.log.length} usos)`,
    );
  } else if (similarity.alternatives.length >= 2) {
    redundancia = 'alta';
    points -= 16;
    alertasPerfil.push(
      `Ya cuentas con ${similarity.alternatives.length} alternativas funcionales en tu armario`,
    );
  } else if (similarity.alternatives.length === 1) {
    redundancia = 'media';
    points -= 6;
    alertasPerfil.push(
      `Tienes 1 alternativa funcional («${similarity.alternatives[0].garment.nombre}») que cumple un papel parecido`,
    );
  }

  const score = Math.max(0, Math.min(100, Math.round(points)));
  const recomendableExplorar =
    score >= 55 && redundancia !== 'alta' && !matchedAvoidColor && !avoidedDetail;

  return {
    score,
    coincidenciasPerfil: coincidenciasPerfil.slice(0, 4),
    alertasPerfil: alertasPerfil.slice(0, 3),
    redundancia,
    similarity,
    recomendableExplorar,
  };
}

export function filterCircularListings(
  listings: CircularListing[],
  filters: CircularListingFilters,
): CircularListing[] {
  const q = norm(filters.search);
  return listings.filter((item) => {
    if (
      filters.onlyAvailable &&
      item.estadoPublicacion !== 'disponible' &&
      item.estadoPublicacion !== 'reservada'
    ) {
      return false;
    }
    if (filters.tipo !== 'all' && item.tipoPublicacion !== filters.tipo) return false;
    if (filters.categoria !== 'all' && item.categoria !== filters.categoria) return false;
    if (filters.estilo !== 'all' && norm(item.estilo) !== norm(filters.estilo)) return false;
    if (filters.color !== 'all') {
      const target = norm(filters.color);
      const hasColor =
        norm(item.color) === target || item.colores.some((c) => norm(c) === target);
      if (!hasColor) return false;
    }
    if (filters.talla !== 'all' && norm(item.talla) !== norm(filters.talla)) return false;
    if (
      filters.estadoConservacion !== 'all' &&
      norm(item.estadoConservacion) !== norm(filters.estadoConservacion)
    ) {
      return false;
    }
    if (
      filters.maxPrecioMXN != null &&
      item.tipoPublicacion === 'venta' &&
      item.precioMXN != null &&
      item.precioMXN > filters.maxPrecioMXN
    ) {
      return false;
    }
    if (q) {
      const haystack = norm(
        `${item.titulo} ${item.descripcion} ${item.tipoPrenda} ${item.color} ${item.colores.join(' ')} ${item.estilo} ${item.material} ${item.talla} ${item.publicadoPor}`,
      );
      if (!haystack.includes(q)) return false;
    }
    return true;
  });
}

export function buildListingFromGarment(input: PublishGarmentInput): CircularListing {
  const now = Date.now();
  const cleanTitle = input.titulo.trim().slice(0, 80) || input.garment.nombre;
  const cleanDesc = input.descripcion.trim().slice(0, 800);
  const price =
    input.tipoPublicacion === 'venta' &&
    input.precioMXN != null &&
    Number.isFinite(input.precioMXN) &&
    input.precioMXN >= 0
      ? Math.round(input.precioMXN)
      : null;

  return {
    id: `sl-${now}-${Math.random().toString(36).slice(2, 7)}`,
    isOwnListing: true,
    isSimulated: Boolean(input.isSimulated),
    sourceGarmentId: input.garment.id,
    publicadoPor: input.publisherName.trim() || 'Tú',
    ubicacionReferencia: input.ubicacionReferencia?.trim() || 'Publicación local en ConsumeLess',
    tipoPublicacion: input.tipoPublicacion,
    estadoPublicacion: 'disponible',
    titulo: cleanTitle,
    descripcion: cleanDesc,
    estadoConservacion: input.estadoConservacion.trim() || 'Buen estado',
    precioMXN: price,
    intercambioBusca:
      input.tipoPublicacion === 'intercambio'
        ? input.intercambioBusca?.trim().slice(0, 140) || ''
        : '',
    categoria: input.garment.categoria,
    tipoPrenda: input.garment.tipoPrenda,
    color: input.garment.color,
    colores:
      input.garment.colores.length > 0
        ? [...input.garment.colores]
        : input.garment.color
          ? [input.garment.color]
          : [],
    estampado: input.garment.estampado,
    estilo: input.garment.estilo,
    ajuste: input.garment.ajuste,
    temporadas: [...input.garment.temporadas],
    ocasiones: [...input.garment.ocasiones],
    material: input.garment.material,
    talla: input.garment.talla,
    marca: input.garment.marca,
    img: input.garment.img ?? null,
    thumb: input.garment.thumb ?? input.garment.img ?? null,
    creadoEn: now,
    actualizadoEn: now,
  };
}

export function buildAcquiredGarmentFromListing(
  listing: CircularListing,
  notesOverride?: string,
): Garment {
  const now = Date.now();
  const isoToday = new Date(now).toISOString().slice(0, 10);
  const acquisitionLabel =
    listing.tipoPublicacion === 'donacion'
      ? `Recibida por donación circular (${listing.publicadoPor})`
      : listing.tipoPublicacion === 'intercambio'
        ? `Obtenida por intercambio circular (${listing.publicadoPor})`
        : `Adquirida en Segunda vida circular (${listing.publicadoPor})`;

  return {
    id: `g-sl-${now}-${Math.random().toString(36).slice(2, 7)}`,
    domainCategory: 'ropa',
    nombre: listing.titulo.slice(0, 60),
    categoria: listing.categoria,
    tipoPrenda: listing.tipoPrenda,
    color: listing.color,
    colores:
      listing.colores.length > 0
        ? [...listing.colores]
        : listing.color
          ? [listing.color]
          : [],
    estampado: listing.estampado,
    estilo: listing.estilo,
    ajuste: listing.ajuste,
    temporadas: [...listing.temporadas],
    ocasiones: [...listing.ocasiones],
    comodidad: null,
    material: listing.material,
    talla: listing.talla,
    marca: listing.marca,
    precio: listing.tipoPublicacion === 'venta' ? listing.precioMXN : null,
    fechaAdquisicion: isoToday,
    notas: [acquisitionLabel, notesOverride?.trim()].filter(Boolean).join(' · ').slice(0, 250),
    img: listing.img ?? null,
    thumb: listing.thumb ?? listing.img ?? null,
    imgHash: null,
    archivada: false,
    estado: 'activa',
    creadaEn: now,
    log: [],
    aiAnalyzed: false,
  };
}

export function listingStatusToGarmentStatus(
  status: CircularListingStatus,
): Extract<GarmentStatus, 'vendida' | 'intercambiada' | 'donada'> | null {
  if (status === 'vendida' || status === 'intercambiada' || status === 'donada') {
    return status;
  }
  return null;
}

export function listingStatusToActionGoal(
  tipo: CircularListingType,
): 'vender' | 'intercambiar' | 'donar' {
  if (tipo === 'venta') return 'vender';
  if (tipo === 'intercambio') return 'intercambiar';
  return 'donar';
}

/**
 * Crea un adaptador local sobre el estado de la aplicación (IndexedDB) implementando
 * CircularMarketplaceRepository para facilitar la transición a backend compartido.
 */
export function createLocalCircularRepository(
  getData: () => ConsumeLessData,
  applyUpdate: (updater: (prev: ConsumeLessData) => ConsumeLessData) => void,
): CircularMarketplaceRepository {
  return {
    async listListings() {
      return getData().circularListings;
    },
    async listTransactions() {
      return getData().circularTransactions;
    },
    async publishFromGarment(input) {
      const listing = buildListingFromGarment(input);
      applyUpdate((prev) => ({
        ...prev,
        circularListings: [listing, ...prev.circularListings],
      }));
      return listing;
    },
    async updateListing(listing) {
      const updated = { ...listing, actualizadoEn: Date.now() };
      applyUpdate((prev) => ({
        ...prev,
        circularListings: prev.circularListings.map((l) => (l.id === updated.id ? updated : l)),
      }));
      return updated;
    },
    async changeStatus(listingId, status, notes) {
      const now = Date.now();
      applyUpdate((prev) => {
        const target = prev.circularListings.find((l) => l.id === listingId);
        if (!target) return prev;
        const nextListings = prev.circularListings.map((l) =>
          l.id === listingId
            ? {
                ...l,
                estadoPublicacion: status,
                notasEstado: notes ?? l.notasEstado,
                actualizadoEn: now,
              }
            : l,
        );
        const garmentExitStatus = listingStatusToGarmentStatus(status);
        const nextGarments =
          target.sourceGarmentId && garmentExitStatus
            ? prev.garments.map((g) =>
                g.id === target.sourceGarmentId
                  ? {
                      ...g,
                      archivada: true,
                      estado: garmentExitStatus,
                      segundaVida: {
                        ...g.segundaVida,
                        accionObjetivo: listingStatusToActionGoal(target.tipoPublicacion),
                        estadoConservacion: target.estadoConservacion,
                        precioSugeridoUsuario: target.precioMXN,
                        descripcionPublicacion: target.descripcion,
                        fechaEstado: now,
                      },
                    }
                  : g,
              )
            : prev.garments;

        return {
          ...prev,
          circularListings: nextListings,
          garments: nextGarments,
        };
      });
    },
    async simulateAcquisition(input) {
      const now = Date.now();
      const acquiredStatus: CircularListingStatus =
        input.listing.tipoPublicacion === 'venta'
          ? 'vendida'
          : input.listing.tipoPublicacion === 'intercambio'
            ? 'intercambiada'
            : 'donada';
      const action: CircularTransactionRecord['accion'] =
        input.listing.tipoPublicacion === 'venta'
          ? 'compra_simulada'
          : input.listing.tipoPublicacion === 'intercambio'
            ? 'intercambio_simulado'
            : 'donacion_recibida_simulada';

      const acquiredGarment = input.addToWardrobe
        ? buildAcquiredGarmentFromListing(input.listing)
        : null;

      const transaction: CircularTransactionRecord = {
        id: `sl-tx-${now}-${Math.random().toString(36).slice(2, 7)}`,
        listingId: input.listing.id,
        tituloPrenda: input.listing.titulo,
        accion: action,
        montoMXN:
          input.listing.tipoPublicacion === 'venta' ? input.listing.precioMXN : null,
        contraparte: input.listing.publicadoPor,
        offeredGarmentId: input.offeredGarment?.id ?? null,
        acquiredGarmentId: acquiredGarment?.id ?? null,
        addedToWardrobe: Boolean(acquiredGarment),
        simulada: true,
        fecha: now,
        notas: input.offeredGarment
          ? `Intercambio simulado con «${input.offeredGarment.nombre}»`
          : undefined,
      };

      applyUpdate((prev) => {
        const nextListings = prev.circularListings.map((l) => {
          if (l.id === input.listing.id) {
            return {
              ...l,
              estadoPublicacion: acquiredStatus,
              reservadaPor: input.buyerName,
              actualizadoEn: now,
            };
          }
          if (
            input.offeredGarment &&
            l.isOwnListing &&
            l.sourceGarmentId === input.offeredGarment.id &&
            (l.estadoPublicacion === 'disponible' || l.estadoPublicacion === 'reservada')
          ) {
            return {
              ...l,
              estadoPublicacion: 'intercambiada' as const,
              actualizadoEn: now,
            };
          }
          return l;
        });

        let nextGarments = prev.garments.map((g) => {
          if (input.offeredGarment && g.id === input.offeredGarment.id && isGarmentActive(g)) {
            return {
              ...g,
              archivada: true,
              estado: 'intercambiada' as const,
              segundaVida: {
                ...g.segundaVida,
                accionObjetivo: 'intercambiar' as const,
                fechaEstado: now,
                notasReparacion: g.segundaVida?.notasReparacion,
                descripcionPublicacion:
                  g.segundaVida?.descripcionPublicacion ||
                  `Intercambiada por «${input.listing.titulo}» (Simulado)`,
              },
            };
          }
          return g;
        });

        if (acquiredGarment) {
          nextGarments = [acquiredGarment, ...nextGarments];
        }

        return {
          ...prev,
          garments: nextGarments,
          circularListings: nextListings,
          circularTransactions: [transaction, ...prev.circularTransactions],
        };
      });

      return { transaction, acquiredGarment };
    },
  };
}

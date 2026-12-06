import {
  GARMENT_CATEGORIES,
  isGarmentActive,
  type Garment,
  type GarmentCategory,
} from '../types/domain';

export function validateOutfitIdsClient(
  itemIds: string[],
  garments: Garment[],
  requiredItemId?: string,
  clima?: string,
): { valid: boolean; items: Garment[]; error?: string } {
  const activeMap = new Map(garments.filter((g) => isGarmentActive(g)).map((g) => [g.id, g]));
  const seen = new Set<string>();
  const items: Garment[] = [];

  for (const id of itemIds) {
    if (seen.has(id)) {
      return { valid: false, items: [], error: 'Se detectaron prendas duplicadas en el outfit.' };
    }
    const found = activeMap.get(id);
    if (!found) {
      return {
        valid: false,
        items: [],
        error: 'La combinación incluía una prenda inexistente o que ya no está activa en tu armario.',
      };
    }
    if (!found.categoria || !GARMENT_CATEGORIES.includes(found.categoria as GarmentCategory)) {
      return {
        valid: false,
        items: [],
        error: 'La combinación incluía una prenda sin categoría asignada.',
      };
    }
    if (clima === 'Calor' && found.categoria === 'Abrigos') {
      return {
        valid: false,
        items: [],
        error: 'No se debe combinar abrigo cuando el clima elegido es Calor.',
      };
    }
    seen.add(id);
    items.push(found);
  }

  if (requiredItemId && !seen.has(requiredItemId)) {
    return {
      valid: false,
      items: [],
      error: 'La combinación no incluyó la prenda solicitada.',
    };
  }

  const counts: Record<string, number> = {
    Superiores: 0,
    Inferiores: 0,
    Vestidos: 0,
    Abrigos: 0,
    Calzado: 0,
    Accesorios: 0,
  };
  for (const item of items) {
    if (item.categoria) {
      counts[item.categoria] = (counts[item.categoria] || 0) + 1;
    }
  }

  if (counts.Calzado !== 1) {
    return { valid: false, items: [], error: 'El outfit debe incluir exactamente un calzado.' };
  }
  const isDress = counts.Vestidos === 1 && counts.Superiores === 0 && counts.Inferiores === 0;
  const isSeparates = counts.Vestidos === 0 && counts.Superiores === 1 && counts.Inferiores === 1;
  if (!isDress && !isSeparates) {
    return {
      valid: false,
      items: [],
      error: 'El outfit debe combinar Superior + Inferior + Calzado o Vestido + Calzado.',
    };
  }
  if (counts.Abrigos > 1 || counts.Accesorios > 2) {
    return {
      valid: false,
      items: [],
      error: 'Exceso de abrigos o accesorios en la combinación.',
    };
  }

  return { valid: true, items };
}

export function canBuildAnyOutfit(garments: Garment[]): boolean {
  const active = garments.filter((g) => isGarmentActive(g) && Boolean(g.categoria));
  const hasCalzado = active.some((g) => g.categoria === 'Calzado');
  const hasDress = active.some((g) => g.categoria === 'Vestidos');
  const hasSeparates =
    active.some((g) => g.categoria === 'Superiores') &&
    active.some((g) => g.categoria === 'Inferiores');
  return hasCalzado && (hasDress || hasSeparates);
}

export function isGarmentClimateCompatible(g: Garment, clima?: string): boolean {
  if (!clima) return true;
  if (clima === 'Calor') {
    if (g.categoria === 'Abrigos') return false;
    if (
      g.temporadas.length > 0 &&
      !g.temporadas.includes('Calor') &&
      !g.temporadas.includes('Templado') &&
      g.categoria !== 'Accesorios' &&
      g.categoria !== 'Calzado'
    ) {
      return false;
    }
  }
  if (clima === 'Frío') {
    if (
      g.temporadas.length === 1 &&
      g.temporadas[0] === 'Calor' &&
      g.categoria !== 'Accesorios'
    ) {
      return false;
    }
  }
  return true;
}

export function analyzeOutfitAvailability(
  garments: Garment[],
  clima: string,
  requiredItemId: string | undefined,
  seenSignatures: string[],
): { possible: boolean; hasUnseen: boolean; reason?: string } {
  const compatible = garments.filter(
    (g) => isGarmentActive(g) && Boolean(g.categoria) && isGarmentClimateCompatible(g, clima),
  );

  const tops = compatible.filter((g) => g.categoria === 'Superiores');
  const bottoms = compatible.filter((g) => g.categoria === 'Inferiores');
  const dresses = compatible.filter((g) => g.categoria === 'Vestidos');
  const shoes = compatible.filter((g) => g.categoria === 'Calzado');
  const coats = clima === 'Calor' ? [] : compatible.filter((g) => g.categoria === 'Abrigos');
  const accs = compatible.filter((g) => g.categoria === 'Accesorios');

  if (shoes.length === 0 || (dresses.length === 0 && (tops.length === 0 || bottoms.length === 0))) {
    return {
      possible: false,
      hasUnseen: false,
      reason: `No hay suficientes prendas activas compatibles con el clima «${clima}» (necesitas calzado y vestido o superior + inferior).`,
    };
  }

  if (requiredItemId) {
    const req = garments.find((g) => g.id === requiredItemId && isGarmentActive(g));
    if (!req || !req.categoria) {
      return {
        possible: false,
        hasUnseen: false,
        reason: 'La prenda seleccionada no está disponible o no tiene categoría asignada.',
      };
    }
    if (!isGarmentClimateCompatible(req, clima)) {
      return {
        possible: false,
        hasUnseen: false,
        reason: `La prenda «${req.nombre}» no corresponde al clima «${clima}» elegido.`,
      };
    }
    if (req.categoria === 'Superiores' && bottoms.length === 0) {
      return {
        possible: false,
        hasUnseen: false,
        reason: `Falta una prenda inferior compatible con el clima «${clima}» para combinar con «${req.nombre}».`,
      };
    }
    if (req.categoria === 'Inferiores' && tops.length === 0) {
      return {
        possible: false,
        hasUnseen: false,
        reason: `Falta una prenda superior compatible con el clima «${clima}» para combinar con «${req.nombre}».`,
      };
    }
  }

  const seenSet = new Set(seenSignatures);
  if (seenSet.size === 0) {
    return { possible: true, hasUnseen: true };
  }

  // Enumeración exacta acotada para detectar si ya se mostraron todas las combinaciones válidas
  const coatChoices: Array<string | null> = [null, ...coats.map((c) => c.id)];
  const accChoices: string[][] = [[]];
  for (let i = 0; i < accs.length; i++) {
    accChoices.push([accs[i].id]);
    for (let j = i + 1; j < accs.length; j++) {
      accChoices.push([accs[i].id, accs[j].id]);
    }
  }

  const baseCombosCount = (tops.length * bottoms.length + dresses.length) * shoes.length;
  const totalCombosEstimate = baseCombosCount * coatChoices.length * accChoices.length;
  if (totalCombosEstimate > 400 && seenSet.size < 25) {
    return { possible: true, hasUnseen: true };
  }

  const buildBaseSets = (): string[][] => {
    const sets: string[][] = [];
    for (const s of shoes) {
      for (const d of dresses) {
        sets.push([d.id, s.id]);
      }
      for (const t of tops) {
        for (const b of bottoms) {
          sets.push([t.id, b.id, s.id]);
        }
      }
    }
    return sets;
  };

  for (const base of buildBaseSets()) {
    for (const coat of coatChoices) {
      for (const acc of accChoices) {
        const ids = coat ? [...base, coat, ...acc] : [...base, ...acc];
        if (requiredItemId && !ids.includes(requiredItemId)) continue;
        const sig = [...ids].sort().join('-');
        if (!seenSet.has(sig)) {
          return { possible: true, hasUnseen: true };
        }
      }
    }
  }

  return {
    possible: true,
    hasUnseen: false,
    reason:
      'Ya exploraste todas las combinaciones diferentes posibles con tus prendas actuales y estos criterios.',
  };
}

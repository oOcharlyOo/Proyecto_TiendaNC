/**
 * Empaques de mayoreo: los proveedores venden por caja o paquete, no por pieza suelta.
 * La fuente es `presentacion_caja` de cada producto ("12,24"). Para los que no la tienen se propone
 * una, que el usuario confirma. Funciones puras.
 */

export const TAMANOS_COMUNES = [4, 6, 8, 12, 15, 20, 24];

/** "12, 24" -> [12, 24] (solo cajas de 2 piezas o más, ordenadas). */
export function parsearCajas(texto: string | null | undefined): number[] {
  return [...new Set(String(texto || '').split(/[^0-9]+/).map(Number).filter(n => n >= 2))].sort((a, b) => a - b);
}

/**
 * Piezas a pedir para cubrir `falta` usando cajas completas: la caja más chica que alcance o,
 * si se necesita más que la mayor, varias de la mayor y una última que cubra el resto.
 */
export function armarCajas(falta: number, cajas: number[]): { piezas: number; texto: string } {
  const mayor = cajas[cajas.length - 1];
  const grandes = Math.max(0, Math.ceil(falta / mayor) - 1);
  const resto = falta - grandes * mayor;
  const ultima = cajas.find(c => c >= resto) ?? mayor;
  const cuenta = new Map<number, number>();
  if (grandes) cuenta.set(mayor, grandes);
  cuenta.set(ultima, (cuenta.get(ultima) ?? 0) + 1);
  const texto = [...cuenta.entries()].sort((a, b) => b[0] - a[0])
    .map(([piezas, k]) => `${k} caja${k > 1 ? 's' : ''} de ${piezas}`).join(' + ');
  return { piezas: grandes * mayor + ultima, texto };
}

/** Tamaño en mililitros (o gramos) tomado del nombre: "Peñafiel 600ml" -> "600ml", "Red Cola 2l" -> "2000ml". */
export function tamanoDe(nombre: string): string | null {
  const fraccion = nombre.match(/(\d+)\s+(\d)\/(\d)\s*l/i); // "1 1/4l"
  if (fraccion) return `${Math.round((Number(fraccion[1]) + Number(fraccion[2]) / Number(fraccion[3])) * 1000)}ml`;
  const m = nombre.toLowerCase().match(/(\d+(?:[.,]\d+)?)\s*(ml|mlt|lts|lt|l|kg|g)(?![a-záéíóúñ])/);
  if (!m) return null;
  let v = Number(m[1].replace(',', '.'));
  const u = m[2];
  if (u === 'g' || u === 'kg') return `${u === 'kg' ? v * 1000 : v}g`;
  if (u === 'l' || u === 'lt' || u === 'lts' || v < 10) v *= 1000; // "1.75ml" capturado así son litros
  return `${Math.round(v)}ml`;
}

/**
 * Presentaciones vistas en catálogos en línea (diciembre 2026). La búsqueda pública de mayoreo es
 * limitada: son solo una propuesta que hay que confirmar con el proveedor.
 */
const VISTAS_EN_INTERNET: { marca: RegExp; tamano: string; cajas: number[] }[] = [
  { marca: /bonafont/, tamano: '600ml', cajas: [12] },
  { marca: /bonafont/, tamano: '1000ml', cajas: [6] },
  { marca: /modelo/, tamano: '473ml', cajas: [24] },
  { marca: /volt/, tamano: '473ml', cajas: [6, 8] },
];

export type Sugerencia = { cajas: number[]; origen: string };
type ParaSugerir = { idProducto: number; nombre: string; gramaje: boolean; cajas: number[] };

/**
 * Propone cajas para un producto que no las tiene: primero copiando lo que ya capturaste en productos
 * del mismo proveedor y tamaño; si no hay, lo visto en internet. Si no hay base, no inventa.
 */
export function sugerirCajas(p: ParaSugerir, hermanos: ParaSugerir[]): Sugerencia | null {
  if (p.gramaje) return null;
  const tam = tamanoDe(p.nombre);
  if (!tam) return null;
  const votos = new Map<string, number>();
  for (const h of hermanos) {
    if (h.idProducto === p.idProducto || h.gramaje || !h.cajas.length || tamanoDe(h.nombre) !== tam) continue;
    const k = h.cajas.join(',');
    votos.set(k, (votos.get(k) ?? 0) + 1);
  }
  if (votos.size) {
    const [mejor] = [...votos.entries()].sort((a, b) => b[1] - a[1])[0];
    return { cajas: parsearCajas(mejor), origen: 'como tus otros productos del mismo tamaño' };
  }
  const nombre = p.nombre.toLowerCase();
  const regla = VISTAS_EN_INTERNET.find(r => r.tamano === tam && r.marca.test(nombre));
  return regla ? { cajas: regla.cajas, origen: 'visto en tiendas en línea' } : null;
}

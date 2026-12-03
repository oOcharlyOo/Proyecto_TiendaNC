/**
 * Qué surtir hoy: reparte el surtido por proveedor (según sus días de pedido y entrega) y por categoría,
 * con el promedio de venta de cada producto en cada día de la semana. Funciones puras.
 */
import { aIso, diaSemana, NOMBRES_DIA } from './finanzasPlan';
import { armarCajas, sugerirCajas, type Sugerencia } from './empaques';

const n = (v: unknown) => { const x = Number(v); return Number.isFinite(x) ? x : 0; };
const c2 = (v: number) => Math.round(v * 100) / 100;

export type Venta = { fecha: string; estatus: string; idProducto: number; cantidad: number; categoria: string };
export type ProductoStock = { idProducto: number; nombre: string; stock: number; costo: number; gramaje: boolean; activo: boolean; cajas: number[] };
export type Asignacion = { idProducto: number; idProveedor: number };
export type ProveedorDias = { idProveedor: number; nombre: string; tipo: string; diasPedido: number[]; diasEntrega: number[]; activo: boolean };

export type ItemSurtido = {
  idProducto: number; nombre: string; stock: number; costo: number; gramaje: boolean;
  /** Piezas (o gramos) a pedir: ya redondeadas a cajas completas cuando el producto las tiene. */
  cantidad: number; necesita: number; empaque: string; cajas: number[]; sugerencia: Sugerencia | null;
  ventaSemana: number; alcanza: boolean;
};
export type GrupoProveedor = {
  idProveedor: number; nombre: string; momento: 'PAGA_HOY' | 'PIDE_HOY' | 'SIN_DIA';
  detalle: string; necesidad: number; conTuDinero: number; semana: number; items: ItemSurtido[];
  /** Falta tan poco para llenar una caja (y aún queda stock) que conviene esperar. */
  esperan: ItemSurtido[];
};
export type FilaCategoria = { categoria: string; hoy: number; porcentaje: number; reparto: number; semana: number };
export type Surtido = {
  dia: string; pagaHoy: GrupoProveedor[]; pideHoy: GrupoProveedor[]; sinDia: GrupoProveedor[];
  categorias: FilaCategoria[]; totalPagaHoy: number; totalPideHoy: number; sinProveedor: { necesidad: number; items: ItemSurtido[] };
};

const INDICE: Record<string, number> = { lunes: 0, martes: 1, miercoles: 2, jueves: 3, viernes: 4, sabado: 5, domingo: 6 };
/** "Lunes,Miércoles" -> [0, 2] */
export function parsearDias(texto: string | null | undefined): number[] {
  const limpio = String(texto || '').normalize('NFD').replace(/\p{M}+/gu, '').toLowerCase();
  return [...new Set(limpio.split(/[^a-z]+/).map(p => INDICE[p]).filter(i => i !== undefined))].sort((a, b) => a - b);
}

/** Días (1..7) que faltan para el siguiente día de la lista, contando a partir de mañana del día `desde`. */
function hastaSiguiente(dias: number[], desde: number): number {
  for (let k = 1; k <= 7; k++) if (dias.includes((desde + k) % 7)) return k;
  return 7;
}

export function calcularSurtido(e: {
  ventas: Venta[]; productos: ProductoStock[]; asignaciones: Asignacion[]; proveedores: ProveedorDias[];
  hoy: Date; dinero: number;
}): Surtido {
  const hoyIso = aIso(e.hoy);
  const idxHoy = diaSemana(e.hoy);
  const ventas = e.ventas.filter(v => ['C', 'F'].includes(v.estatus) && v.fecha.slice(0, 10) < hoyIso);

  // cuántas veces cayó cada día de la semana desde la primera venta
  const veces = new Array(7).fill(0);
  if (ventas.length) {
    const primera = ventas.reduce((a, v) => (v.fecha < a ? v.fecha : a), ventas[0].fecha).slice(0, 10);
    const [y, m, d] = primera.split('-').map(Number);
    const fin = new Date(e.hoy.getFullYear(), e.hoy.getMonth(), e.hoy.getDate() - 1);
    for (let f = new Date(y, m - 1, d); f <= fin; f.setDate(f.getDate() + 1)) veces[diaSemana(f)]++;
  }

  const productos = new Map(e.productos.map(p => [p.idProducto, p]));
  const promedio = new Map<number, number[]>(); // idProducto -> cantidad promedio por día de semana
  const categoriaDe = new Map<number, string>();
  for (const v of ventas) {
    const [y, m, d] = v.fecha.slice(0, 10).split('-').map(Number);
    const dia = diaSemana(new Date(y, m - 1, d));
    const arr = promedio.get(v.idProducto) ?? new Array(7).fill(0);
    arr[dia] += n(v.cantidad) / (veces[dia] || 1);
    promedio.set(v.idProducto, arr);
    categoriaDe.set(v.idProducto, v.categoria || 'Sin categoría');
  }
  const costoDe = (p: ProductoStock, cantidad: number) => (p.gramaje ? cantidad / 1000 : cantidad) * p.costo;
  /** Demanda esperada de `largo` días empezando `inicio` días después de hoy. */
  const demanda = (arr: number[], inicio: number, largo: number) => {
    let t = 0;
    for (let k = inicio; k < inicio + largo; k++) t += arr[(idxHoy + k) % 7];
    return t;
  };

  // --- categorías: lo que se vende (a costo) hoy y en la semana ---
  const cat = new Map<string, { hoy: number; semana: number }>();
  for (const [id, arr] of promedio) {
    const p = productos.get(id);
    if (!p) continue;
    const c = cat.get(categoriaDe.get(id)!) ?? { hoy: 0, semana: 0 };
    c.hoy += costoDe(p, arr[idxHoy]);
    c.semana += costoDe(p, arr.reduce((s: number, x: number) => s + x, 0));
    cat.set(categoriaDe.get(id)!, c);
  }
  const totalHoy = [...cat.values()].reduce((s, c) => s + c.hoy, 0);
  const categorias: FilaCategoria[] = [...cat.entries()]
    .map(([categoria, c]) => {
      const share = totalHoy > 0 ? c.hoy / totalHoy : 0;
      return { categoria, hoy: c2(c.hoy), porcentaje: share * 100, reparto: c2(Math.max(0, e.dinero) * share), semana: c2(c.semana) };
    })
    .filter(c => c.semana >= 1)
    .sort((a, b) => b.hoy - a.hoy);

  // --- proveedores ---
  const provs = new Map(e.proveedores.filter(p => p.activo).map(p => [p.idProveedor, p]));
  const momentoDe = (p: ProveedorDias): GrupoProveedor['momento'] | null => {
    if (p.diasEntrega.includes(idxHoy)) return 'PAGA_HOY';
    if (p.diasPedido.includes(idxHoy)) return 'PIDE_HOY';
    if (!p.diasEntrega.length && !p.diasPedido.length) return 'SIN_DIA';
    return null;
  };
  const rango: Record<string, number> = { PAGA_HOY: 0, PIDE_HOY: 1, SIN_DIA: 2, OTRO: 3 };
  const porProducto = new Map<number, number[]>();
  for (const a of e.asignaciones) {
    if (!provs.has(a.idProveedor)) continue;
    porProducto.set(a.idProducto, [...(porProducto.get(a.idProducto) ?? []), a.idProveedor]);
  }
  // Un producto con varios proveedores se cuenta una sola vez: con el que toca hoy.
  const dueño = new Map<number, number>();
  for (const [id, lista] of porProducto) {
    dueño.set(id, [...lista].sort((a, b) => rango[momentoDe(provs.get(a)!) ?? 'OTRO'] - rango[momentoDe(provs.get(b)!) ?? 'OTRO'])[0]);
  }

  /** Unidades que faltan para cubrir de `inicio` a `inicio+largo` considerando el stock proyectado. */
  const faltante = (p: ProductoStock, arr: number[], inicio: number, largo: number): ItemSurtido | null => {
    const proyectado = Math.max(0, p.stock - demanda(arr, 0, inicio));
    const falta = demanda(arr, inicio, largo) - proyectado;
    if (falta < (p.gramaje ? 50 : 0.5)) return null;
    const necesita = Math.ceil(falta - 0.001);
    const caja = !p.gramaje && p.cajas.length ? armarCajas(necesita, p.cajas) : null;
    const cantidad = caja ? caja.piezas : necesita;
    return {
      idProducto: p.idProducto, nombre: p.nombre, cantidad, necesita, empaque: caja?.texto ?? '', cajas: p.cajas,
      sugerencia: null, stock: p.stock, costo: c2(costoDe(p, cantidad)), gramaje: p.gramaje,
      ventaSemana: c2(costoDe(p, arr.reduce((s: number, x: number) => s + x, 0))), alcanza: false,
    };
  };

  const grupos: GrupoProveedor[] = [];
  const sinProveedor: ItemSurtido[] = [];
  for (const prov of provs.values()) {
    const momento = momentoDe(prov);
    if (!momento) continue;
    let inicio = 0, largo = 7, detalle = 'Sin día fijo: cubre 7 días';
    if (momento === 'PAGA_HOY') {
      largo = hastaSiguiente(prov.diasEntrega, idxHoy);
      detalle = `Llega hoy · cubre ${largo} día${largo === 1 ? '' : 's'}, hasta el ${NOMBRES_DIA[(idxHoy + largo) % 7].toLowerCase()}`;
    } else if (momento === 'PIDE_HOY') {
      inicio = prov.diasEntrega.length ? hastaSiguiente(prov.diasEntrega, idxHoy) : 1;
      largo = prov.diasEntrega.length ? hastaSiguiente(prov.diasEntrega, (idxHoy + inicio) % 7) : 7;
      detalle = `Pide hoy · llega el ${NOMBRES_DIA[(idxHoy + inicio) % 7].toLowerCase()} y cubre ${largo} día${largo === 1 ? '' : 's'}`;
    }
    const items: ItemSurtido[] = [];
    const esperan: ItemSurtido[] = [];
    let semana = 0;
    const hermanos = [...dueño].filter(([, x]) => x === prov.idProveedor).map(([id]) => productos.get(id)).filter((x): x is ProductoStock => !!x);
    for (const [id, idProv] of dueño) {
      if (idProv !== prov.idProveedor) continue;
      const p = productos.get(id), arr = promedio.get(id);
      if (!p || !p.activo || !arr) continue;
      semana += costoDe(p, arr.reduce((s: number, x: number) => s + x, 0));
      const it = faltante(p, arr, inicio, largo);
      if (!it) continue;
      if (!p.cajas.length) it.sugerencia = sugerirCajas(p, hermanos);
      if (p.cajas.length && p.stock > 0 && it.necesita < p.cajas[0] * 0.25) esperan.push(it);
      else items.push(it);
    }
    if (!items.length && !esperan.length && semana < 1) continue;
    items.sort((a, b) => b.costo - a.costo);
    grupos.push({ idProveedor: prov.idProveedor, nombre: prov.nombre, momento, detalle, necesidad: c2(items.reduce((s, i) => s + i.costo, 0)), conTuDinero: 0, semana: c2(semana), items, esperan });
  }
  for (const [id, arr] of promedio) {
    const p = productos.get(id);
    if (!p || !p.activo || porProducto.has(id)) continue;
    const it = faltante(p, arr, 0, 3);
    if (it) sinProveedor.push(it);
  }
  sinProveedor.sort((a, b) => b.costo - a.costo);

  const de = (m: GrupoProveedor['momento']) => grupos.filter(g => g.momento === m).sort((a, b) => b.necesidad - a.necesidad);
  const pagaHoy = de('PAGA_HOY'), pideHoy = de('PIDE_HOY'), sinDia = de('SIN_DIA');
  const totalPagaHoy = c2(pagaHoy.reduce((s, g) => s + g.necesidad, 0));
  // Con el dinero disponible se compran cajas completas: primero lo agotado y lo que más se vende.
  let resta = Math.max(0, e.dinero);
  const cola = pagaHoy.flatMap(g => g.items.map(i => ({ g, i })))
    .sort((a, b) => Number(a.i.stock > 0) - Number(b.i.stock > 0) || b.i.ventaSemana - a.i.ventaSemana);
  for (const { g, i } of cola) {
    if (i.costo > resta + 0.001) continue;
    i.alcanza = true; resta -= i.costo; g.conTuDinero = c2(g.conTuDinero + i.costo);
  }

  return {
    dia: NOMBRES_DIA[idxHoy], pagaHoy, pideHoy, sinDia, categorias, totalPagaHoy,
    totalPideHoy: c2(pideHoy.reduce((s, g) => s + g.necesidad, 0)),
    sinProveedor: { necesidad: c2(sinProveedor.reduce((s, i) => s + i.costo, 0)), items: sinProveedor },
  };
}

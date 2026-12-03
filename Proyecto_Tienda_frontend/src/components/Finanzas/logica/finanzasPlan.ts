/**
 * Plan de flujo de dinero: cuánto apartar y cuánto se puede gastar en surtido,
 * según lo que se vende cada día de la semana, la renta y los sueldos.
 * Funciones puras (sin estado) para poder probarlas con datos sueltos.
 */

const n = (v: unknown) => Number(v || 0);

export type Categoria = 'SUELDO' | 'PROVEEDOR' | 'RENTA' | 'OTRO';
export const CATEGORIAS: { id: Categoria; icono: string; nombre: string }[] = [
  { id: 'SUELDO', icono: '👷', nombre: 'Sueldos' },
  { id: 'PROVEEDOR', icono: '🚚', nombre: 'Proveedores / surtido' },
  { id: 'RENTA', icono: '🏠', nombre: 'Renta' },
  { id: 'OTRO', icono: '🧾', nombre: 'Otros gastos' },
];
export const nombreCategoria = (c: Categoria) => CATEGORIAS.find(x => x.id === c)?.nombre ?? 'Otros gastos';

export type DiaVenta = { iso: string; ventas: number; costo: number; ganancia: number };
export type MovBoveda = { fecha: string; monto: number; tipo: string; descripcion: string; saldo?: number };

/** Etiqueta que se antepone a la descripción de la salida: "[SUELDO] Ana". */
export function etiquetar(categoria: Categoria, texto: string): string {
  return `[${categoria}] ${texto}`.trim();
}

/** Categoría de una salida: por etiqueta y, si no la tiene, por palabras clave. */
export function categoriaDe(descripcion: string | undefined): Categoria {
  const d = String(descripcion || '');
  const m = d.match(/^\s*\[(SUELDO|PROVEEDOR|RENTA|OTRO)\]/i);
  if (m) return m[1].toUpperCase() as Categoria;
  const t = d.toLowerCase();
  if (/sueldo|n[oó]mina|salario|jornal/.test(t)) return 'SUELDO';
  if (/due[ñn]o/.test(t)) return 'OTRO'; // abonos al préstamo del dueño: no son compras
  if (/\brenta\b|alquiler|traspaso/.test(t)) return 'RENTA';
  if (/proveedor|pedido|surtid|compra|mercanc/.test(t)) return 'PROVEEDOR';
  // Retiros de ganancias y gastos de operación se reconocen por palabra; el resto de las salidas sin
  // etiqueta son pagos a proveedores (en la práctica se registran solo con el nombre: "Coca", "Sabritas").
  if (/ganancia|retiro|comida|gasolina|luz|agua|internet|limpieza|bolsa|tel[eé]fono|reparaci/.test(t)) return 'OTRO';
  return t.trim() ? 'PROVEEDOR' : 'OTRO';
}

/** Quita la etiqueta para mostrar el texto limpio. */
export const sinEtiqueta = (d: string | undefined) => String(d || '').replace(/^\s*\[(SUELDO|PROVEEDOR|RENTA|OTRO)\]\s*/i, '');

// ---------------------------------------------------------------- fechas
function parseIso(iso: string): Date {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}
export const aIso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
/** 0 = lunes … 6 = domingo. */
export const diaSemana = (d: Date) => (d.getDay() + 6) % 7;
export const NOMBRES_DIA = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'];

export function inicioSemana(d: Date): Date {
  const x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  x.setDate(x.getDate() - diaSemana(x));
  return x;
}

/** Tipos que no son flujo operativo (no cuentan para medir cuánto se llega a gastar entre una venta y otra). */
const NO_OPERATIVOS = new Set(['INGRESO_EXTRA', 'AJUSTE']);

/**
 * Mayor caída de efectivo dentro de una semana completa (lunes→domingo), sin contar ingresos extra ni
 * ajustes: cuánto dinero hay que tener de colchón para no quedarse sin fondos antes de que entren las ventas.
 */
export function peorCaidaSemanal(movs: MovBoveda[], hoy: Date): number {
  const lunesActual = aIso(inicioSemana(hoy));
  const porSemana = new Map<string, Map<string, number>>();
  for (const m of movs) {
    if (NO_OPERATIVOS.has(String(m.tipo).toUpperCase())) continue;
    const dia = String(m.fecha).slice(0, 10);
    if (dia >= lunesActual) continue; // solo semanas completas
    const sem = aIso(inicioSemana(parseIso(dia)));
    const dias = porSemana.get(sem) ?? new Map<string, number>();
    dias.set(dia, (dias.get(dia) ?? 0) + n(m.monto));
    porSemana.set(sem, dias);
  }
  let peor = 0;
  for (const dias of porSemana.values()) {
    if (dias.size < 4) continue; // semana con muy pocos datos
    let acum = 0;
    for (const dia of [...dias.keys()].sort()) { acum += dias.get(dia)!; peor = Math.max(peor, -acum); }
  }
  return peor;
}

// ---------------------------------------------------------------- plan
export type Nivel = 'fuerte' | 'normal' | 'flojo';
export type FilaDia = {
  idx: number; nombre: string; muestras: number;
  ventas: number; reponer: number; ganancia: number; participacion: number;
  guardar: number; libre: number; nivel: Nivel; esHoy: boolean;
  /** Tope de compras a proveedores para ese día (reparte el presupuesto semanal). */
  comprarMax: number;
};
export type Alerta = { nivel: 'danger' | 'warn' | 'ok' | 'info'; texto: string };
export type FilaCategoria = { categoria: string; icono: string; semana: number; mes: number };

export type EntradaPlan = {
  dias: DiaVenta[];
  rentaMensual: number;
  /** Pago mensual del traspaso del negocio. */
  traspasoMensual?: number;
  otrosSemanales?: number;
  sueldoSemanal: number;
  /** Sueldos de la semana pasada (lunes a domingo) que aún no se pagan; la semana se paga el lunes siguiente. */
  sueldosPendientes?: number;
  saldoBoveda: number;
  movimientos: MovBoveda[];
  hoy: Date;
};

export type Plan = {
  fijos: { renta: number; traspaso: number; otros: number; sueldoSemanal: number; rentaDiaria: number; sueldoDiario: number; diarios: number; semanales: number };
  semana: { ventas: number; reponer: number; ganancia: number; margen: number; utilidadNeta: number; equilibrioDiario: number; semanasObservadas: number };
  porDia: FilaDia[];
  hoy: FilaDia;
  compra: { techoSemana: number; techoHoy: number; puedeHoy: number; limitadoPorSaldo: boolean };
  boveda: {
    saldo: number; apartadoFijos: number; pagadoFijosSemana: number; disponibleSurtir: number;
    /** Piso: no bajar de aquí al comprar (peor caída semanal observada + fijos pendientes). */
    colchon: number; peorCaida: number; cobertura: number; presupuestoSurtido: number; comprasSemana: number; restanteSurtido: number; pctSurtido: number;
  };
  categorias: FilaCategoria[];
  alertas: Alerta[];
  hayDatos: boolean;
};

const fmt = (v: number) => new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN', maximumFractionDigits: 0 }).format(v);

export function calcularPlan(e: EntradaPlan): Plan {
  const hoyIso = aIso(e.hoy);
  const hist = e.dias.filter(d => d.iso < hoyIso).sort((a, b) => a.iso.localeCompare(b.iso));

  // --- promedio por día de la semana: se cuentan los días sin venta como 0 desde la primera venta ---
  const suma = Array.from({ length: 7 }, () => ({ ventas: 0, costo: 0, ganancia: 0, dias: 0 }));
  if (hist.length) {
    const porIso = new Map(hist.map(d => [d.iso, d]));
    const fin = new Date(e.hoy.getFullYear(), e.hoy.getMonth(), e.hoy.getDate() - 1);
    for (let d = parseIso(hist[0].iso); d <= fin; d.setDate(d.getDate() + 1)) {
      const s = suma[diaSemana(d)];
      const v = porIso.get(aIso(d));
      s.dias++;
      if (v) { s.ventas += v.ventas; s.costo += v.costo; s.ganancia += v.ganancia; }
    }
  }
  const prom = suma.map(s => ({
    muestras: s.dias,
    ventas: s.dias ? s.ventas / s.dias : 0,
    reponer: s.dias ? s.costo / s.dias : 0,
    ganancia: s.dias ? s.ganancia / s.dias : 0,
  }));
  const ventasSemana = prom.reduce((t, p) => t + p.ventas, 0);
  const reponerSemana = prom.reduce((t, p) => t + p.reponer, 0);
  const gananciaSemana = prom.reduce((t, p) => t + p.ganancia, 0);
  const media = ventasSemana / 7;

  // --- fijos ---
  // Los pagos mensuales (renta y traspaso) se apartan en 4 partes: una cada semana.
  const rentaDiaria = n(e.rentaMensual) / 28;
  const sueldoDiario = n(e.sueldoSemanal) / 7;
  const fijosSemanales = n(e.sueldoSemanal) + rentaDiaria * 7 + n(e.traspasoMensual) / 4 + n(e.otrosSemanales);
  const fijosDiarios = fijosSemanales / 7;
  const margen = ventasSemana > 0 ? gananciaSemana / ventasSemana : 0;

  // --- por día: los fijos se reparten según lo que aporta cada día (los días fuertes guardan más) ---
  const idxHoy = diaSemana(e.hoy);
  const porDia: FilaDia[] = prom.map((p, i) => {
    const participacion = ventasSemana > 0 ? p.ventas / ventasSemana : 1 / 7;
    const ratio = media > 0 ? p.ventas / media : 1;
    const guardar = fijosSemanales * participacion;
    return {
      idx: i, nombre: NOMBRES_DIA[i], muestras: p.muestras,
      ventas: p.ventas, reponer: p.reponer, ganancia: p.ganancia, participacion,
      guardar, libre: p.ventas - p.reponer - guardar,
      nivel: ratio >= 1.15 ? 'fuerte' : ratio <= 0.85 ? 'flojo' : 'normal',
      esHoy: i === idxHoy, comprarMax: 0,
    };
  });
  // --- compras: el presupuesto semanal se reparte según cuándo entra el efectivo y se prepara el día fuerte ---
  const pesoBase = porDia.map((d, i) => {
    const previo = porDia[(i + 6) % 7].participacion, siguiente = porDia[(i + 1) % 7].participacion;
    const w = 0.5 / 7 + 0.3 * previo + 0.2 * siguiente;
    return d.nivel === 'fuerte' ? w * 0.3 : w; // el día fuerte entra dinero y hay más gente: se compra poco
  });
  const sumaPesos = pesoBase.reduce((t, w) => t + w, 0) || 1;
  porDia.forEach((d, i) => { d.comprarMax = reponerSemana * (pesoBase[i] / sumaPesos); });
  const hoy = porDia[idxHoy];

  // --- movimientos de la bóveda por categoría ---
  const iniSem = aIso(inicioSemana(e.hoy));
  const iniMes = `${e.hoy.getFullYear()}-${String(e.hoy.getMonth() + 1).padStart(2, '0')}-01`;
  const acum = new Map<Categoria, { semana: number; mes: number }>(CATEGORIAS.map(c => [c.id, { semana: 0, mes: 0 }]));
  for (const m of e.movimientos) {
    if (String(m.tipo).toUpperCase() !== 'EGRESO') continue;
    const dia = String(m.fecha).slice(0, 10);
    const a = acum.get(categoriaDe(m.descripcion))!;
    const monto = Math.abs(n(m.monto));
    if (dia >= iniMes) a.mes += monto;
    if (dia >= iniSem) a.semana += monto;
  }
  const categorias: FilaCategoria[] = CATEGORIAS.map(c => ({ categoria: c.nombre, icono: c.icono, semana: acum.get(c.id)!.semana, mes: acum.get(c.id)!.mes }));

  // --- bóveda: lo comprometido y lo que queda para surtir ---
  // Lo pagado el lunes corresponde a la semana anterior: no descuenta nada de la semana en curso.
  // Durante la semana solo hay que reservar los sueldos que falten por pagar; los de esta semana, la
  // renta y el traspaso se separan de la ganancia el domingo.
  const pagadoFijos = acum.get('SUELDO')!.semana;
  const apartadoFijos = e.sueldosPendientes ?? Math.max(0, fijosSemanales - pagadoFijos - acum.get('RENTA')!.semana);
  const saldo = n(e.saldoBoveda);
  const disponibleSurtir = saldo - apartadoFijos;
  const mejorReposicion = Math.max(0, ...porDia.map(d => d.reponer));
  const peorCaida = peorCaidaSemanal(e.movimientos, e.hoy);
  const colchon = apartadoFijos + (peorCaida > 0 ? peorCaida : mejorReposicion);
  const comprasSemana = acum.get('PROVEEDOR')!.semana;
  const restanteSurtido = reponerSemana - comprasSemana;
  const margenSaldo = Math.max(0, saldo - colchon);
  const techoHoyBruto = Math.max(0, Math.min(hoy.comprarMax, restanteSurtido > 0 ? restanteSurtido : 0));
  const puedeHoy = Math.min(techoHoyBruto, margenSaldo);

  const alertas: Alerta[] = [];
  const hayDatos = hist.length > 0;
  if (!hayDatos) alertas.push({ nivel: 'info', texto: 'Aún no hay ventas anteriores para calcular promedios por día. El plan se irá afinando conforme se registren ventas.' });
  if (hayDatos && gananciaSemana - fijosSemanales < 0) {
    alertas.push({ nivel: 'danger', texto: `Con las ventas actuales la ganancia semanal (${fmt(gananciaSemana)}) no cubre los pagos fijos (${fmt(fijosSemanales)}).` });
  }
  if (saldo < apartadoFijos) {
    alertas.push({ nivel: 'danger', texto: `La bóveda (${fmt(saldo)}) no alcanza para los sueldos pendientes de pagar (${fmt(apartadoFijos)}).` });
  }
  // Lo de estar por debajo del mínimo guardado se explica en la tarjeta principal (no se repite como alerta).
  if (hayDatos && reponerSemana > 0 && comprasSemana > reponerSemana) {
    alertas.push({ nivel: 'danger', texto: `Esta semana ya compraste ${fmt(comprasSemana)}, por encima del presupuesto de surtido (${fmt(reponerSemana)}). Evita más compras hasta vender.` });
  } else if (hayDatos && reponerSemana > 0 && comprasSemana > reponerSemana * 0.8) {
    alertas.push({ nivel: 'warn', texto: `Ya usaste ${Math.round((comprasSemana / reponerSemana) * 100)}% del presupuesto de surtido de la semana.` });
  }
  if (hayDatos && hoy.nivel === 'fuerte') {
    alertas.push({ nivel: 'info', texto: `Hoy (${hoy.nombre}) es día fuerte: se esperan ~${fmt(hoy.ventas)}. Guarda ${fmt(hoy.guardar)} para fijos y no gastes lo de reposición (${fmt(hoy.reponer)}) en compras extra.` });
  }
  if (hayDatos && saldo >= colchon && !alertas.some(a => a.nivel === 'danger' || a.nivel === 'warn')) {
    alertas.push({ nivel: 'ok', texto: 'El flujo está sano: la bóveda cubre los fijos de la semana y el surtido previsto.' });
  }

  return {
    fijos: { renta: n(e.rentaMensual), traspaso: n(e.traspasoMensual), otros: n(e.otrosSemanales), sueldoSemanal: n(e.sueldoSemanal), rentaDiaria, sueldoDiario, diarios: fijosDiarios, semanales: fijosSemanales },
    semana: {
      ventas: ventasSemana, reponer: reponerSemana, ganancia: gananciaSemana, margen: margen * 100,
      utilidadNeta: gananciaSemana - fijosSemanales,
      equilibrioDiario: margen > 0 ? fijosDiarios / margen : 0,
      semanasObservadas: hist.length ? Math.max(1, Math.round(prom.reduce((t, p) => t + p.muestras, 0) / 7)) : 0,
    },
    porDia, hoy,
    compra: { techoSemana: reponerSemana, techoHoy: techoHoyBruto, puedeHoy, limitadoPorSaldo: techoHoyBruto > margenSaldo },
    boveda: {
      saldo, apartadoFijos, pagadoFijosSemana: pagadoFijos, disponibleSurtir, colchon, peorCaida,
      cobertura: colchon > 0 ? (saldo / colchon) * 100 : 100,
      presupuestoSurtido: reponerSemana, comprasSemana, restanteSurtido,
      pctSurtido: reponerSemana > 0 ? (comprasSemana / reponerSemana) * 100 : 0,
    },
    categorias, alertas, hayDatos,
  };
}

/** Sueldo semanal de un usuario según su configuración (hora × horas × días). */
export function sueldoSemanalUsuario(u: { sueldo_hora?: number; horas_trabajadas?: number; dias_semana?: number }): number {
  return n(u.sueldo_hora) * (n(u.horas_trabajadas) || 8) * (n(u.dias_semana) || 6);
}

/**
 * Reparto semanal del efectivo y préstamo del dueño. Funciones puras.
 *
 * Regla: del efectivo contado, la ganancia que marca la aplicación se separa; lo demás es
 * surtido y no se toca. De la ganancia salen, en orden, sueldos, renta, traspaso y otros gastos;
 * solo lo que sobra es retiro libre. El abono al préstamo sale del surtido y únicamente si
 * después de pagarlo queda el surtido mínimo y no hubo préstamos nuevos en la semana.
 */
const n = (v: unknown) => { const x = Number(v); return Number.isFinite(x) ? x : 0; };
const c2 = (v: number) => Math.round(v * 100) / 100;

export type EntradaReparto = {
  contado: number; ganancia: number;
  sueldos: number; renta: number; traspaso: number; otros: number;
  metaSurtido: number; cuota: number; saldoPrestamo: number; prestadoSemana: number;
};

export type Reparto = {
  surtidoBruto: number; pagos: number; retiro: number; faltante: number;
  abono: number; motivoSinAbono: string; surtidoFinal: number; faltaSurtido: number;
};

export function calcularReparto(e: EntradaReparto): Reparto {
  const surtidoBruto = c2(n(e.contado) - n(e.ganancia));
  const pagos = c2(n(e.sueldos) + n(e.renta) + n(e.traspaso) + n(e.otros));
  const retiro = c2(Math.max(0, n(e.ganancia) - pagos));
  const faltante = c2(Math.max(0, pagos - n(e.ganancia)));
  // Si la ganancia no alcanza, lo que falta de los pagos termina saliendo del surtido.
  const disponibleSurtido = c2(surtidoBruto - faltante);
  const cuota = Math.min(n(e.cuota), Math.max(0, n(e.saldoPrestamo)));

  let abono = 0;
  let motivoSinAbono = '';
  if (cuota <= 0) motivoSinAbono = n(e.saldoPrestamo) <= 0 ? 'El préstamo ya está pagado.' : 'No hay cuota configurada.';
  else if (n(e.prestadoSemana) > 0) motivoSinAbono = 'Esta semana prestaste dinero: no te cobres todavía.';
  else if (faltante > 0) motivoSinAbono = 'La ganancia no cubrió los pagos de la semana.';
  else if (disponibleSurtido - cuota < n(e.metaSurtido)) motivoSinAbono = 'El surtido no llega al mínimo después de pagarte.';
  else abono = c2(cuota);

  const surtidoFinal = c2(disponibleSurtido - abono);
  return {
    surtidoBruto, pagos, retiro, faltante, abono, motivoSinAbono, surtidoFinal,
    faltaSurtido: c2(Math.max(0, n(e.metaSurtido) - surtidoFinal)),
  };
}

/** Semanas que faltan y fecha estimada del último abono (un abono cada domingo). */
export function proyeccionPrestamo(saldo: number, cuota: number, hoy: Date): { semanas: number; fecha: Date | null } {
  if (saldo <= 0) return { semanas: 0, fecha: null };
  if (cuota <= 0) return { semanas: 0, fecha: null };
  const semanas = Math.ceil(saldo / cuota);
  const domingo = new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate());
  domingo.setDate(domingo.getDate() + ((7 - domingo.getDay()) % 7));
  domingo.setDate(domingo.getDate() + (semanas - 1) * 7);
  return { semanas, fecha: domingo };
}

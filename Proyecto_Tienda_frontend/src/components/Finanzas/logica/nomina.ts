/**
 * Nómina semanal: la semana va de lunes a domingo y se paga el lunes siguiente.
 * Ej.: del lunes 1 al domingo 7 se paga el lunes 8. Funciones puras.
 */
import { aIso, inicioSemana, type MovBoveda } from './finanzasPlan';

const c2 = (v: number) => Math.round(v * 100) / 100;

export type Empleado = { idUsuario: number; nombre: string; sueldoHora: number };
export type LineaNomina = { idUsuario: number; nombre: string; horas: number; monto: number; pagado: number; pendiente: number };
export type SemanaNomina = {
  lunes: Date; domingo: Date; pago: Date; rango: string; pagoTxt: string;
  lineas: LineaNomina[]; total: number; pagado: number; pendiente: number;
};

const mas = (d: Date, dias: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + dias);
const corto = (d: Date) => d.toLocaleDateString('es-MX', { day: 'numeric', month: 'short' });
const sinAcentos = (s: string) => s.normalize('NFD').replace(/\p{M}+/gu, '').toLowerCase();

/** Lunes de la semana en curso (0) o de semanas anteriores (-1 = la pasada). */
export function lunesDe(hoy: Date, desplazamiento = 0): Date {
  return mas(inicioSemana(hoy), desplazamiento * 7);
}

/**
 * ¿Esta salida es pago de sueldo de esa persona? Se reconoce por el nombre (completo, o un apodo que
 * empiece igual) junto con la palabra sueldo/nómina, o con el importe exacto que se le debe.
 */
export function esPagoDe(m: MovBoveda, nombre: string, debido: number): boolean {
  if (String(m.tipo).toUpperCase() !== 'EGRESO') return false;
  const desc = sinAcentos(String(m.descripcion || ''));
  const pila = sinAcentos(nombre.split(/\s+/)[0] || '');
  if (pila.length < 3) return false;
  const nombrado = desc.split(/[^a-zñ]+/).some(p => p.length >= 3 && (p === pila || pila.startsWith(p) || (p.length >= 4 && p.endsWith('y') && pila.startsWith(p.slice(0, -1)))));
  if (!nombrado) return false;
  return /sueld|nomina|salario|\[sueldo\]/.test(desc) || Math.abs(Math.abs(Number(m.monto)) - debido) < 0.5;
}

/**
 * Nómina de la semana que empieza en `lunes`. Los pagos se buscan desde el lunes en que se paga
 * (el siguiente) durante 7 días, para no confundirlos con los de otra semana.
 */
export function semanaNomina(lunes: Date, empleados: Empleado[], horas: Map<number, number>, movs: MovBoveda[]): SemanaNomina {
  const domingo = mas(lunes, 6), pago = mas(lunes, 7);
  const desde = aIso(pago), hasta = aIso(mas(pago, 7));
  const enVentana = movs.filter(m => { const d = String(m.fecha).slice(0, 10); return d >= desde && d < hasta; });
  const usados = new Set<MovBoveda>();

  const lineas = empleados
    .map(e => ({ e, horas: horas.get(e.idUsuario) ?? 0 }))
    .filter(x => x.horas > 0 && x.e.sueldoHora > 0)
    .map(({ e, horas: h }): LineaNomina => {
      const monto = c2(h * e.sueldoHora);
      let pagado = 0;
      for (const m of enVentana) {
        if (usados.has(m) || !esPagoDe(m, e.nombre, monto)) continue;
        usados.add(m);
        pagado += Math.abs(Number(m.monto));
      }
      pagado = c2(pagado);
      return { idUsuario: e.idUsuario, nombre: e.nombre, horas: c2(h), monto, pagado, pendiente: c2(Math.max(0, monto - pagado)) };
    })
    .sort((a, b) => b.monto - a.monto);

  const suma = (k: 'monto' | 'pagado' | 'pendiente') => c2(lineas.reduce((s, l) => s + l[k], 0));
  return {
    lunes, domingo, pago, rango: `${corto(lunes)} al ${corto(domingo)}`,
    pagoTxt: pago.toLocaleDateString('es-MX', { weekday: 'long', day: 'numeric', month: 'short' }),
    lineas, total: suma('monto'), pagado: suma('pagado'), pendiente: suma('pendiente'),
  };
}

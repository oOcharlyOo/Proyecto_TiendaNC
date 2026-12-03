import { computed, ref } from 'vue';
import { resumenMensual } from '../../Corte/logica/corteReportes';
import type { VentaDetalleDTO } from '../../Corte/logica/useCorte';
import { lunesDe, semanaNomina, type Empleado } from './nomina';
import { parsearCajas } from './empaques';
import { calcularSurtido, parsearDias, type Asignacion, type ProductoStock, type ProveedorDias, type Venta } from './surtido';
import { aIso, calcularPlan, sueldoSemanalUsuario, type DiaVenta, type MovBoveda } from './finanzasPlan';

const API_BASE = import.meta.env.VITE_API_URL || 'https://api.laleyendadeldulce.com';
/** Semanas de historial que se usan para el promedio por día. */
const SEMANAS = 8;
/** Semanas de asistencia para estimar el sueldo real. */
const SEMANAS_SUELDO = 4;
/** Movimientos del libro de bóveda a traer (alcanza para ~un mes aun con muchas ventas por día). */
const MOV_BOVEDA = 4500;

export type UsuarioSueldo = { idUsuario: number; nombre: string; sueldoSemanal: number; sueldoHora: number; horas4Sem: number; porAsistencia: boolean };

export type ConfigFinanzas = {
  traspasoMensual: number; otrosSemanales: number; metaSurtido: number;
  prestamoInicial: number; prestamoDesde: string | null; cuotaPrestamo: number;
};
export type MovPrestamo = { fecha: string; tipo: 'PRESTAMO' | 'ABONO'; monto: number; descripcion: string };
export type Prestamo = { inicial: number; prestado: number; abonado: number; saldo: number; movimientos: MovPrestamo[] };

const CONFIG_VACIA: ConfigFinanzas = { traspasoMensual: 0, otrosSemanales: 0, metaSurtido: 0, prestamoInicial: 0, prestamoDesde: null, cuotaPrestamo: 0 };

const config = ref<ConfigFinanzas>({ ...CONFIG_VACIA });
/** false si el servidor aún no tiene la configuración de finanzas (falta actualizar el backend). */
const configDisponible = ref(true);
const prestamo = ref<Prestamo>({ inicial: 0, prestado: 0, abonado: 0, saldo: 0, movimientos: [] });
const tarifas = ref<Empleado[]>([]);
const horasSemanaPasada = ref(new Map<number, number>());
const horasSemanaActual = ref(new Map<number, number>());

/** La semana (lunes a domingo) se paga el lunes siguiente. */
const nomina = computed(() => ({
  porPagar: semanaNomina(lunesDe(new Date(), -1), tarifas.value, horasSemanaPasada.value, movimientos.value),
  enCurso: semanaNomina(lunesDe(new Date(), 0), tarifas.value, horasSemanaActual.value, movimientos.value),
}));

const ventasProducto = ref<Venta[]>([]);
const productosStock = ref<ProductoStock[]>([]);
const asignaciones = ref<Asignacion[]>([]);
const proveedoresDias = ref<ProveedorDias[]>([]);

const cargandoPlan = ref(false);
const errorPlan = ref('');
const vista = ref<'diario' | 'semanal' | 'reparto'>('diario');

const dias = ref<DiaVenta[]>([]);
const rentaMensual = ref(0);
const usuarios = ref<UsuarioSueldo[]>([]);
const movimientos = ref<MovBoveda[]>([]);
const saldoBoveda = ref(0);
const ultimaCarga = ref<Date | null>(null);

const sueldoSemanal = computed(() => usuarios.value.reduce((s, u) => s + u.sueldoSemanal, 0));

const plan = computed(() => calcularPlan({
  dias: dias.value, rentaMensual: rentaMensual.value, sueldoSemanal: sueldoSemanal.value,
  traspasoMensual: config.value.traspasoMensual, otrosSemanales: config.value.otrosSemanales,
  sueldosPendientes: nomina.value.porPagar.pendiente,
  saldoBoveda: saldoBoveda.value, movimientos: movimientos.value, hoy: new Date(),
}));

/** Productos, proveedores (con sus días) y a quién se le compra cada cosa: base de "qué surtir hoy". */
async function cargarCatalogoSurtido() {
  const [prods, asig, provs] = await Promise.all([
    getJson<{ datos?: any[] }>('/productos/listarProductos'),
    getJson<{ datos?: any[] }>('/producto-proveedor/listar'),
    getJson<{ datos?: any[] }>('/proveedores/listar'),
  ]);
  productosStock.value = (prods?.datos ?? []).map((p: any) => ({
    idProducto: p.idProducto, nombre: String(p.nombre ?? ''), stock: Math.max(0, Number(p.stock || 0)),
    costo: Number(p.precio_costo || 0), gramaje: Boolean(p.is_gramaje), activo: String(p.estatus ?? 'A') !== 'I',
    cajas: parsearCajas(p.presentacion_caja),
  }));
  asignaciones.value = (asig?.datos ?? []).map((a: any) => ({ idProducto: a.idProducto, idProveedor: a.idProveedor }));
  proveedoresDias.value = (provs?.datos ?? []).map((p: any) => ({
    idProveedor: p.idProveedor, nombre: String(p.nombre ?? ''), tipo: String(p.tipoProveedor ?? ''),
    diasPedido: parsearDias(p.diasPedido), diasEntrega: parsearDias(p.diasEntrega), activo: String(p.estatus ?? 'A') !== 'I',
  }));
}

/** Guarda en cuántas piezas por caja vende el proveedor (mismo dato que "compra por caja" en Productos). */
async function guardarCajas(idProducto: number, cajas: number[]): Promise<boolean> {
  const llamar = async (ruta: string, method: string, body?: unknown) => {
    const res = await fetch(`${API_BASE}${ruta}`, { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
    const data = await res.json().catch(() => null);
    return res.ok && (!data?.codigo || data.codigo === 200);
  };
  try {
    if (!(await llamar(`/productos/actualizarProducto/${idProducto}`, 'PUT', { presentacion_caja: cajas.join(',') }))) return false;
    await llamar(`/producto-presentacion-caja/eliminar-por-producto/${idProducto}`, 'DELETE');
    for (const piezas of cajas) {
      if (!(await llamar('/producto-presentacion-caja/asignar', 'POST', { id: null, id_producto: idProducto, piezas }))) return false;
    }
    productosStock.value = productosStock.value.map(p => (p.idProducto === idProducto ? { ...p, cajas: [...cajas] } : p));
    return true;
  } catch { return false; }
}

async function getJson<T>(ruta: string): Promise<T | null> {
  try {
    const res = await fetch(`${API_BASE}${ruta}`);
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch { return null; }
}

/**
 * Horas realmente trabajadas por usuario en las últimas semanas (módulo de asistencias).
 * Devuelve idUsuario → horas. Si no hay datos, el mapa queda vacío.
 */
async function horasTrabajadas(desde: Date, hoy: Date): Promise<Map<number, number>> {
  const meses = new Map<string, [number, number]>();
  for (const d of [desde, hoy]) meses.set(`${d.getFullYear()}-${d.getMonth() + 1}`, [d.getMonth() + 1, d.getFullYear()]);
  const horas = new Map<number, number>();
  const corte = aIso(hoy);
  for (const [mes, anio] of meses.values()) {
    const r = await getJson<{ datos?: { usuarios?: any[] } }>(`/asistencias/dias-trabajados?mes=${mes}&anio=${anio}`);
    for (const u of r?.datos?.usuarios ?? []) {
      const porDia = (u.horasPorDia ?? {}) as Record<string, number>;
      for (const [dia, h] of Object.entries(porDia)) {
        const iso = `${anio}-${String(mes).padStart(2, '0')}-${String(dia).padStart(2, '0')}`;
        if (iso < aIso(desde) || iso >= corte) continue; // sin el día de hoy (turno abierto)
        horas.set(u.idUsuario, (horas.get(u.idUsuario) ?? 0) + Number(h || 0));
      }
    }
  }
  return horas;
}

async function cargarConfig() {
  const [c, p] = await Promise.all([
    getJson<{ codigo?: number; datos?: Partial<ConfigFinanzas> }>('/configFinanzas'),
    getJson<{ codigo?: number; datos?: Prestamo }>('/configFinanzas/prestamo'),
  ]);
  configDisponible.value = c?.codigo === 200 && !!c.datos;
  const d = c?.datos ?? {};
  config.value = {
    traspasoMensual: Number(d.traspasoMensual || 0), otrosSemanales: Number(d.otrosSemanales || 0),
    metaSurtido: Number(d.metaSurtido || 0), prestamoInicial: Number(d.prestamoInicial || 0),
    prestamoDesde: d.prestamoDesde ?? null, cuotaPrestamo: Number(d.cuotaPrestamo || 0),
  };
  const pr = p?.datos;
  prestamo.value = {
    inicial: Number(pr?.inicial || 0), prestado: Number(pr?.prestado || 0), abonado: Number(pr?.abonado || 0),
    saldo: Number(pr?.saldo || 0), movimientos: pr?.movimientos ?? [],
  };
}

async function guardarConfig(cambios: Partial<ConfigFinanzas>): Promise<boolean> {
  try {
    const res = await fetch(`${API_BASE}/configFinanzas`, {
      method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cambios),
    });
    const data = await res.json();
    if (data?.codigo !== 200) return false;
    await cargarConfig();
    return true;
  } catch { return false; }
}

/** Entrada o salida de la bóveda (misma operación que los botones de Finanzas). */
async function moverBoveda(tipo: 'entrada' | 'salida', monto: number, descripcion: string): Promise<boolean> {
  try {
    const res = await fetch(`${API_BASE}/caja/${tipo}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ montoEoS: monto, descripcion, idUsuario: Number(localStorage.getItem('idUsuario') || 0) }),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok || (data?.codigo && data.codigo !== 200)) return false;
    await cargarPlan();
    return true;
  } catch { return false; }
}

/** Ganancia y sueldos reales de una semana (lunes a domingo) para prellenar el reparto. */
async function datosSemana(lunes: Date): Promise<{ ganancia: number; ventas: number; sueldos: number }> {
  const fin = new Date(lunes.getFullYear(), lunes.getMonth(), lunes.getDate() + 7);
  const desde = aIso(lunes), hasta = aIso(fin);
  const semana = dias.value.filter(d => d.iso >= desde && d.iso < hasta);
  const horas = await horasTrabajadas(lunes, fin);
  const sueldos = tarifas.value.reduce((s, t) => s + t.sueldoHora * (horas.get(t.idUsuario) ?? 0), 0);
  return {
    ganancia: Math.round(semana.reduce((s, d) => s + d.ganancia, 0) * 100) / 100,
    ventas: semana.reduce((s, d) => s + d.ventas, 0),
    sueldos: Math.round(sueldos * 100) / 100,
  };
}

async function cargarPlan() {
  cargandoPlan.value = true;
  errorPlan.value = '';
  try {
    const hoy = new Date();
    const desde = new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate() - SEMANAS * 7);
    const desdeSueldo = new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate() - SEMANAS_SUELDO * 7);

    const [det, renta, usr, bov, est, horasReales, hPasada, hActual] = await Promise.all([
      getJson<VentaDetalleDTO[] | { datos?: VentaDetalleDTO[] }>(`/ventasDetalle/porPeriodo?fechaInicio=${aIso(desde)}&fechaFin=${aIso(hoy)}`),
      getJson<{ datos?: number }>('/rentaLocal'),
      getJson<{ datos?: any[] }>('/usuarios/listarUsuarios'),
      getJson<{ datos?: { contenido?: any[] } }>(`/boveda/historial?page=0&size=${MOV_BOVEDA}`),
      getJson<{ datos?: { montoTotal?: number } }>('/boveda/estado'),
      horasTrabajadas(desdeSueldo, hoy),
      horasTrabajadas(lunesDe(hoy, -1), lunesDe(hoy, 0)),
      horasTrabajadas(lunesDe(hoy, 0), lunesDe(hoy, 1)),
      cargarConfig(),
      cargarCatalogoSurtido(),
    ]);

    if (!det) throw new Error('No se pudieron cargar las ventas.');
    const lista = Array.isArray(det) ? det : (det.datos ?? []);
    dias.value = resumenMensual(lista, () => '').dias.map(d => ({ iso: d.iso, ventas: d.ventas, costo: d.costo, ganancia: d.ganancia }));

    ventasProducto.value = lista.map((d: any) => ({
      fecha: String((d.venta ?? d.Venta)?.fechaVenta ?? ''), estatus: String((d.venta ?? d.Venta)?.estatus ?? ''),
      idProducto: Number(d.idProducto ?? 0), cantidad: Number(d.cantidad || 0), categoria: String(d.productoCategoria ?? ''),
    }));
    rentaMensual.value = Number(renta?.datos || 0);
    tarifas.value = (usr?.datos ?? []).map((u: any) => ({
      idUsuario: u.idUsuario, nombre: `${u.nombre ?? ''} ${u.apellido_p ?? ''}`.trim(), sueldoHora: Number(u.sueldo_hora || 0),
    }));
    horasSemanaPasada.value = hPasada;
    horasSemanaActual.value = hActual;
    usuarios.value = (usr?.datos ?? [])
      .map((u: any): UsuarioSueldo => {
        const sueldoHora = Number(u.sueldo_hora || 0);
        const h4 = horasReales.get(u.idUsuario) ?? 0;
        // Con asistencia registrada se paga lo que realmente se trabajó (promedio semanal de las últimas semanas);
        // si no hay registro se usa la configuración de Usuarios (días × horas).
        const porAsistencia = horasReales.size > 0;
        return {
          idUsuario: u.idUsuario, nombre: `${u.nombre ?? ''} ${u.apellido_p ?? ''}`.trim() || u.usuario || `Usuario ${u.idUsuario}`,
          sueldoHora, horas4Sem: h4, porAsistencia,
          sueldoSemanal: porAsistencia ? (sueldoHora * h4) / SEMANAS_SUELDO : sueldoSemanalUsuario(u),
        };
      })
      .filter(u => u.sueldoHora > 0 && (u.sueldoSemanal > 0 || !u.porAsistencia));
    movimientos.value = (bov?.datos?.contenido ?? []).map((m: any) => ({
      fecha: String(m.fechaMovimiento ?? ''), monto: Number(m.montoAjuste || 0), tipo: String(m.tipoMovimiento ?? ''),
      descripcion: String(m.descripcion ?? ''), saldo: Number(m.montoTotal || 0),
    }));
    saldoBoveda.value = Number(est?.datos?.montoTotal || 0);
    ultimaCarga.value = new Date();
  } catch (e) {
    errorPlan.value = e instanceof Error ? e.message : 'Error al calcular el plan.';
  } finally {
    cargandoPlan.value = false;
  }
}

async function guardarRenta(monto: number): Promise<boolean> {
  try {
    const res = await fetch(`${API_BASE}/rentaLocal`, {
      method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ montoMensual: monto }),
    });
    if (!res.ok) return false;
    rentaMensual.value = monto;
    return true;
  } catch { return false; }
}

const surtido = computed(() => calcularSurtido({
  ventas: ventasProducto.value, productos: productosStock.value, asignaciones: asignaciones.value,
  proveedores: proveedoresDias.value, hoy: new Date(), dinero: plan.value.compra.puedeHoy,
}));

export function useFinanzasPlan() {
  return {
    cargandoPlan, errorPlan, vista, plan, rentaMensual, usuarios, sueldoSemanal, ultimaCarga, cargarPlan, guardarRenta,
    config, configDisponible, prestamo, guardarConfig, moverBoveda, datosSemana, nomina, surtido, guardarCajas,
  };
}

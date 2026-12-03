<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useInteligenciaInventario, type ProductoInteligencia } from '../logica/useInteligenciaInventario';

/**
 * Validación rápida de existencias: pasa de producto en producto los que llevan días sin venderse y
 * pregunta cuántos hay realmente. "Sí hay" confirma, "No hay" deja el stock en 0 y un conteo distinto
 * lo corrige. Todo queda en la bitácora de inventario y marca el producto como resuelto.
 */
const API_BASE = import.meta.env.VITE_API_URL || 'https://api.laleyendadeldulce.com';

const props = defineProps<{
  open: boolean;
  items: ProductoInteligencia[];
  formatoMoneda: (v: number) => string;
  formatoCantidad: (v: number, gramaje?: boolean) => string;
}>();
const emit = defineEmits<{ (e: 'close'): void; (e: 'cambio'): void }>();

const { guardarRevision, reiniciarRevision } = useInteligenciaInventario();

type Orden = 'prioridad' | 'dias' | 'nombre';
const orden = ref<Orden>('prioridad');
const minDias = ref(30);
const busqueda = ref('');
const salto = ref<Set<number>>(new Set());   // los que se dejan "para después"
const fijado = ref<number | null>(null);      // producto elegido de la lista o escaneado: pasa al frente
const hechos = ref(0);
const resumen = ref({ confirmados: 0, ajustados: 0, sinExistencia: 0, valorAjustado: 0 });
const guardando = ref(false);
const aviso = ref('');
const conteo = ref<number>(0);
const ultimo = ref<{ item: ProductoInteligencia; stockAntes: number; cambioStock: boolean; tipo: 'ok' | 'aj' | 'cero' } | null>(null);
const inputConteo = ref<HTMLInputElement | null>(null);
const huboCambios = ref(false);
/** Al cerrar se refresca el reporte una sola vez (no tras cada producto, para no recargar todo a cada clic). */
function cerrar() { if (huboCambios.value) emit('cambio'); huboCambios.value = false; emit('close'); }

const diasDe = (p: ProductoInteligencia) => p.diasSinMovimiento ?? 9999;
/** Prioridad: dinero parado × antigüedad del último movimiento (tope 3×): lo más probable de ser "stock fantasma". */
const puntaje = (p: ProductoInteligencia) => p.valorInmovilizado * Math.min(diasDe(p) / 30, 3);

const cola = computed(() => {
  const q = busqueda.value.trim().toLowerCase();
  let l = props.items.filter(p => p.revisionEstado !== 'RESUELTO' && p.stock > 0 && diasDe(p) >= minDias.value);
  if (q && !/^\d{6,}$/.test(q)) l = l.filter(p => `${p.nombre} ${p.categoria ?? ''} ${p.proveedor ?? ''}`.toLowerCase().includes(q));
  l = [...l].sort((a, b) =>
    orden.value === 'dias' ? diasDe(b) - diasDe(a)
      : orden.value === 'nombre' ? `${a.categoria ?? ''}${a.nombre}`.localeCompare(`${b.categoria ?? ''}${b.nombre}`, 'es')
        : puntaje(b) - puntaje(a));
  const ordenada = [...l.filter(p => !salto.value.has(p.idProducto)), ...l.filter(p => salto.value.has(p.idProducto))];
  const f = fijado.value === null ? undefined : ordenada.find(p => p.idProducto === fijado.value);
  return f ? [f, ...ordenada.filter(p => p !== f)] : ordenada;
});
const actual = computed(() => cola.value[0] ?? null);
const pendientes = computed(() => cola.value.length);
const dineroPendiente = computed(() => cola.value.reduce((s, p) => s + p.valorInmovilizado, 0));
const progreso = computed(() => {
  const total = hechos.value + pendientes.value;
  return total ? Math.round((hechos.value / total) * 100) : 100;
});
const altaPrioridad = computed(() => {
  const p = actual.value;
  if (!p || puntaje(p) <= 0) return false;
  const top = [...cola.value].sort((a, b) => puntaje(b) - puntaje(a)).slice(0, Math.max(1, Math.ceil(cola.value.length * 0.2)));
  return top.some(x => x.idProducto === p.idProducto);
});

watch(actual, (p) => { conteo.value = p ? p.stock : 0; aviso.value = ''; if (p) void nextTick(() => inputConteo.value?.select()); }, { immediate: true });
watch(() => props.open, (a) => {
  if (!a) return;
  hechos.value = 0; resumen.value = { confirmados: 0, ajustados: 0, sinExistencia: 0, valorAjustado: 0 };
  salto.value = new Set(); fijado.value = null; ultimo.value = null; busqueda.value = '';
});

const cambia = computed(() => !!actual.value && Number(conteo.value) !== actual.value.stock);
const conteoValido = computed(() => Number.isFinite(Number(conteo.value)) && Number(conteo.value) >= 0);
const paso = (d: number) => { conteo.value = Math.max(0, Math.round((Number(conteo.value) || 0) + d)); };

async function ponerStock(p: ProductoInteligencia, valor: number): Promise<boolean> {
  try {
    const res = await fetch(`${API_BASE}/productos/actualizarProducto/${p.idProducto}`, {
      method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ stock: Math.max(0, Math.round(valor)) }),
    });
    const data = await res.json();
    return data?.codigo === 200;
  } catch { return false; }
}

async function resolver(tipo: 'ok' | 'aj' | 'cero') {
  const p = actual.value;
  if (!p || guardando.value) return;
  if (tipo === 'aj' && !conteoValido.value) return;
  const real = tipo === 'cero' ? 0 : tipo === 'ok' ? p.stock : Math.max(0, Math.round(Number(conteo.value)));
  guardando.value = true; aviso.value = '';
  const antes = p.stock;
  const cambioStock = real !== antes;
  if (cambioStock && !(await ponerStock(p, real))) { aviso.value = 'No se pudo actualizar el stock. Intenta de nuevo.'; guardando.value = false; return; }
  const fecha = new Date().toLocaleDateString('es-MX');
  p.revisionEstado = 'RESUELTO';
  p.revisionMotivo = 'STOCK_FISICO';
  p.revisionNota = tipo === 'ok' ? `Conteo físico ${fecha}: coincide (${antes})`
    : tipo === 'cero' ? `Conteo físico ${fecha}: no había existencia (el sistema decía ${antes})`
      : `Conteo físico ${fecha}: sistema ${antes} → real ${real}`;
  const marcado = await guardarRevision(p);
  if (cambioStock) { p.stock = real; p.valorInmovilizado = real * p.precioCosto; }
  if (!marcado) aviso.value = 'El stock se guardó, pero no se pudo marcar como resuelto.';
  ultimo.value = { item: p, stockAntes: antes, cambioStock, tipo };
  hechos.value++;
  if (tipo === 'ok') resumen.value.confirmados++; else if (tipo === 'cero') resumen.value.sinExistencia++; else resumen.value.ajustados++;
  if (cambioStock) resumen.value.valorAjustado += (antes - real) * p.precioCosto;
  fijado.value = null;
  guardando.value = false;
  huboCambios.value = true;
}

async function deshacer() {
  const u = ultimo.value;
  if (!u || guardando.value) return;
  guardando.value = true;
  if (u.cambioStock) { await ponerStock(u.item, u.stockAntes); u.item.stock = u.stockAntes; u.item.valorInmovilizado = u.stockAntes * u.item.precioCosto; }
  await reiniciarRevision(u.item);
  hechos.value = Math.max(0, hechos.value - 1);
  if (u.tipo === 'ok') resumen.value.confirmados--; else if (u.tipo === 'cero') resumen.value.sinExistencia--; else resumen.value.ajustados--;
  if (u.cambioStock) resumen.value.valorAjustado -= (u.stockAntes - (u.tipo === 'cero' ? 0 : Math.round(Number(conteo.value)))) * u.item.precioCosto;
  fijado.value = u.item.idProducto;
  ultimo.value = null; guardando.value = false;
  huboCambios.value = true;
}

function saltar() { const p = actual.value; if (p) { salto.value = new Set(salto.value).add(p.idProducto); fijado.value = null; } }
function irA(p: ProductoInteligencia) {
  const s = new Set(salto.value); s.delete(p.idProducto); salto.value = s;
  busqueda.value = ''; fijado.value = p.idProducto;
}

// --- escáner: código de barras -> producto de la lista ---
async function buscarCodigo() {
  const q = busqueda.value.trim();
  if (!/^\d{6,}$/.test(q)) return;
  aviso.value = '';
  try {
    const res = await fetch(`${API_BASE}/productos/buscarPorCodigoBarras/${encodeURIComponent(q)}`);
    const data = await res.json();
    const id = data?.datos?.idProducto as number | undefined;
    const p = props.items.find(x => x.idProducto === id);
    if (p && p.revisionEstado !== 'RESUELTO') irA(p);
    else aviso.value = id ? 'Ese producto no está por revisar (ya se resolvió, no tiene stock o se vende bien).' : 'No se encontró ese código.';
  } catch { aviso.value = 'No se pudo buscar el código.'; }
}

function descargarCsv() {
  const filas = [['Producto', 'Categoría', 'Proveedor', 'Stock en sistema', 'Conteo real', 'Días sin venta', 'Dinero parado'],
    ...cola.value.map(p => [p.nombre, p.categoria ?? '', p.proveedor ?? '', String(p.stock), '', p.diasSinMovimiento == null ? 'sin ventas' : String(p.diasSinMovimiento), p.valorInmovilizado.toFixed(2)])];
  const csv = '﻿' + filas.map(f => f.map(c => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n');
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url; a.download = `conteo-existencias-${new Date().toISOString().slice(0, 10)}.csv`; a.click();
  URL.revokeObjectURL(url);
}

function onKey(e: KeyboardEvent) { if (props.open && e.key === 'Escape') cerrar(); }
onMounted(() => window.addEventListener('keydown', onKey));
onBeforeUnmount(() => window.removeEventListener('keydown', onKey));
</script>

<template>
  <Teleport to="body">
    <div v-if="open" class="ve-overlay" @click.self="cerrar">
      <section class="ve-card" role="dialog" aria-modal="true" aria-labelledby="ve-titulo">
        <header class="ve-head">
          <div>
            <h3 id="ve-titulo">⚡ Validar existencias</h3>
            <p>¿Lo que dice el sistema es lo que hay en el anaquel?</p>
          </div>
          <button type="button" class="ve-x" aria-label="Cerrar" @click="cerrar">✕</button>
        </header>

        <div class="ve-progress" :title="`${hechos} revisados`"><i :style="{ width: progreso + '%' }"></i></div>
        <div class="ve-stats">
          <span><b>{{ hechos }}</b> revisados</span>
          <span><b>{{ pendientes }}</b> por revisar</span>
          <span><b>{{ formatoMoneda(dineroPendiente) }}</b> pendiente</span>
        </div>

        <div class="ve-tools">
          <label>Sin venta desde
            <select v-model.number="minDias">
              <option :value="30">30 días</option><option :value="45">45 días</option><option :value="60">60 días</option><option :value="90">90 días</option>
            </select>
          </label>
          <label>Orden
            <select v-model="orden">
              <option value="prioridad">Más dinero parado</option><option value="dias">Más días sin venta</option><option value="nombre">Por categoría y nombre</option>
            </select>
          </label>
          <input v-model="busqueda" type="search" class="ve-buscar" placeholder="Escanea un código o busca…" data-escaner autocomplete="off" @keydown.enter.prevent="buscarCodigo" />
          <button type="button" class="ve-csv" @click="descargarCsv" title="Descargar la lista para contar con papel">⬇ Lista</button>
        </div>

        <p v-if="aviso" class="ve-aviso">{{ aviso }}</p>

        <!-- producto actual -->
        <article v-if="actual" class="ve-item" :class="{ alta: altaPrioridad }">
          <div class="ve-badges">
            <span v-if="altaPrioridad" class="ve-b rojo">🔴 Revisar primero</span>
            <span class="ve-b">{{ actual.diasSinMovimiento == null ? 'Sin ventas registradas' : `Sin venta hace ${actual.diasSinMovimiento} días` }}</span>
          </div>
          <h4>{{ actual.nombre }}</h4>
          <p class="ve-meta">{{ actual.categoria || 'Sin categoría' }}<template v-if="actual.proveedor"> · {{ actual.proveedor }}</template></p>
          <div class="ve-datos">
            <div><span>El sistema dice</span><strong>{{ formatoCantidad(actual.stock, actual.gramaje) }}</strong></div>
            <div><span>Dinero parado</span><strong>{{ formatoMoneda(actual.valorInmovilizado) }}</strong></div>
            <div><span>Se vendió (30 días)</span><strong>{{ actual.ventas30d }}</strong></div>
          </div>

          <label class="ve-label" for="ve-conteo">¿Cuántas hay realmente?{{ actual.gramaje ? ' (en gramos)' : '' }}</label>
          <div class="ve-contador">
            <button type="button" aria-label="Menos" :disabled="guardando" @click="paso(actual.gramaje ? -100 : -1)">−</button>
            <input id="ve-conteo" ref="inputConteo" v-model.number="conteo" type="number" inputmode="numeric" min="0" step="1" @keydown.enter.prevent="resolver(cambia ? 'aj' : 'ok')" />
            <button type="button" aria-label="Más" :disabled="guardando" @click="paso(actual.gramaje ? 100 : 1)">＋</button>
          </div>

          <div class="ve-acciones">
            <button type="button" class="ve-btn ok" :disabled="guardando || !conteoValido" @click="resolver(cambia ? 'aj' : 'ok')">
              {{ guardando ? 'Guardando…' : cambia ? `💾 Guardar conteo (${conteo})` : '✔ Sí hay, coincide' }}
            </button>
            <button type="button" class="ve-btn cero" :disabled="guardando" @click="resolver('cero')">✖ No hay (poner en 0)</button>
            <button type="button" class="ve-btn sec" :disabled="guardando" @click="saltar">Saltar →</button>
          </div>
        </article>

        <!-- fin -->
        <div v-else class="ve-fin">
          <p class="ve-fin-ico">🎉</p>
          <h4>{{ hechos ? '¡Revisión terminada!' : 'No hay productos por validar con ese filtro' }}</h4>
          <p v-if="hechos" class="ve-fin-res">
            ✔ {{ resumen.confirmados }} cuadraban · 💾 {{ resumen.ajustados }} ajustados · ✖ {{ resumen.sinExistencia }} sin existencia<br />
            <template v-if="resumen.valorAjustado > 0">Stock fantasma corregido: <b>{{ formatoMoneda(resumen.valorAjustado) }}</b> a costo.</template>
          </p>
        </div>

        <button v-if="ultimo" type="button" class="ve-undo" :disabled="guardando" @click="deshacer">↶ Deshacer: {{ ultimo.item.nombre }}</button>

        <!-- siguientes -->
        <div v-if="cola.length > 1" class="ve-sig">
          <h5>Siguientes</h5>
          <button v-for="p in cola.slice(1, 6)" :key="p.idProducto" type="button" class="ve-sig-item" @click="irA(p)">
            <span class="ve-sig-n">{{ p.nombre }}</span>
            <span class="ve-sig-d">{{ formatoCantidad(p.stock, p.gramaje) }} · {{ formatoMoneda(p.valorInmovilizado) }}</span>
          </button>
        </div>
      </section>
    </div>
  </Teleport>
</template>

<style scoped>
.ve-overlay { position: fixed; inset: 0; z-index: 500; display: grid; place-items: center; padding: 1rem; background: rgba(0,0,0,.5); backdrop-filter: blur(4px); }
.ve-card { width: min(100%, 36rem); max-height: 94vh; max-height: 94dvh; overflow-y: auto; overscroll-behavior: contain; display: flex; flex-direction: column; gap: .75rem; padding: 1.1rem; background: var(--color-bg-panel); color: var(--color-text-primary); border-radius: 18px; box-shadow: 8px 8px 24px rgba(0,0,0,.4); animation: veIn .2s ease-out; }
@keyframes veIn { from { opacity: 0; transform: translateY(12px); } to { opacity: 1; transform: none; } }
.ve-head { display: flex; justify-content: space-between; align-items: flex-start; gap: .6rem; }
.ve-head h3 { margin: 0; font-size: 1.1rem; color: var(--color-accent); }
.ve-head p { margin: .2rem 0 0; font-size: .8rem; color: var(--color-text-secondary); }
.ve-x { flex-shrink: 0; width: 2.4rem; height: 2.4rem; border: none; border-radius: 50%; background: var(--color-bg-secondary); color: var(--color-text-secondary); cursor: pointer; }
.ve-progress { height: .5rem; border-radius: 999px; background: var(--color-bg-primary); overflow: hidden; }
.ve-progress i { display: block; height: 100%; background: var(--color-success); transition: width .3s; }
.ve-stats { display: flex; flex-wrap: wrap; gap: .3rem .9rem; font-size: .78rem; color: var(--color-text-secondary); }
.ve-stats b { color: var(--color-text-primary); }
.ve-tools { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: .45rem; }
.ve-tools label { display: flex; flex-direction: column; gap: .15rem; font-size: .66rem; font-weight: 700; text-transform: uppercase; color: var(--color-text-secondary); min-width: 0; }
.ve-tools select, .ve-buscar { min-height: 2.5rem; padding: .35rem .6rem; border: 1px solid var(--color-border); border-radius: 10px; background: var(--color-bg-primary); color: var(--color-text-primary); font: inherit; font-size: .9rem; min-width: 0; width: 100%; box-sizing: border-box; }
.ve-buscar { grid-column: 1 / 2; }
.ve-csv { min-height: 2.5rem; border: 1px solid var(--color-border); border-radius: 10px; background: var(--color-bg-secondary); color: var(--color-text-primary); font: inherit; font-weight: 700; font-size: .82rem; cursor: pointer; }
.ve-aviso { margin: 0; padding: .5rem .7rem; border-radius: 8px; background: color-mix(in srgb, #c99234 14%, var(--color-bg-secondary)); font-size: .8rem; }

.ve-item { display: flex; flex-direction: column; gap: .55rem; padding: .9rem; border-radius: 14px; background: var(--color-bg-secondary); border: 1px solid var(--color-border); }
.ve-item.alta { border-color: var(--color-error); }
.ve-badges { display: flex; flex-wrap: wrap; gap: .35rem; }
.ve-b { padding: .1rem .55rem; border-radius: 999px; background: var(--color-bg-primary); font-size: .7rem; font-weight: 700; }
.ve-b.rojo { background: color-mix(in srgb, var(--color-error) 18%, var(--color-bg-primary)); color: var(--color-error); }
.ve-item h4 { margin: 0; font-size: 1.2rem; line-height: 1.25; overflow-wrap: anywhere; }
.ve-meta { margin: 0; font-size: .78rem; color: var(--color-text-secondary); }
.ve-datos { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: .4rem; }
.ve-datos > div { display: flex; flex-direction: column; gap: .1rem; padding: .45rem .55rem; border-radius: 9px; background: var(--color-bg-primary); min-width: 0; }
.ve-datos span { font-size: .6rem; font-weight: 700; text-transform: uppercase; color: var(--color-text-secondary); }
.ve-datos strong { font-size: .95rem; overflow-wrap: anywhere; }
.ve-label { font-size: .72rem; font-weight: 700; text-transform: uppercase; color: var(--color-text-secondary); margin-top: .2rem; }
.ve-contador { display: grid; grid-template-columns: 3.4rem minmax(0, 1fr) 3.4rem; gap: .5rem; }
.ve-contador button { min-height: 3.4rem; border: 1px solid var(--color-border); border-radius: 12px; background: var(--color-bg-primary); color: var(--color-text-primary); font-size: 1.6rem; font-weight: 700; cursor: pointer; }
.ve-contador input { min-width: 0; min-height: 3.4rem; text-align: center; font: inherit; font-size: 1.8rem; font-weight: 800; border: 2px solid var(--color-accent); border-radius: 12px; background: var(--color-bg-primary); color: var(--color-text-primary); }
.ve-acciones { display: flex; flex-direction: column; gap: .45rem; margin-top: .2rem; }
.ve-btn { min-height: 3rem; border: none; border-radius: 12px; font: inherit; font-weight: 800; font-size: .95rem; cursor: pointer; }
.ve-btn.ok { background: var(--color-success); color: #fff; }
.ve-btn.cero { background: var(--color-error); color: #fff; }
.ve-btn.sec { background: var(--color-bg-primary); color: var(--color-text-secondary); border: 1px solid var(--color-border); min-height: 2.6rem; font-weight: 700; }
.ve-btn:disabled, .ve-contador button:disabled { opacity: .5; cursor: not-allowed; }
.ve-undo { align-self: flex-start; min-height: 2.4rem; padding: .3rem .8rem; border: 1px dashed var(--color-border); border-radius: 10px; background: transparent; color: var(--color-accent); font: inherit; font-size: .8rem; font-weight: 700; cursor: pointer; text-align: left; overflow-wrap: anywhere; }
.ve-fin { text-align: center; padding: 1.2rem .5rem; }
.ve-fin-ico { font-size: 2.4rem; margin: 0; }
.ve-fin h4 { margin: .3rem 0; }
.ve-fin-res { font-size: .85rem; color: var(--color-text-secondary); line-height: 1.6; }
.ve-sig h5 { margin: 0 0 .3rem; font-size: .72rem; text-transform: uppercase; color: var(--color-text-secondary); }
.ve-sig { display: flex; flex-direction: column; gap: .3rem; }
.ve-sig-item { display: flex; justify-content: space-between; align-items: baseline; gap: .6rem; min-height: 2.5rem; padding: .35rem .6rem; border: 1px solid var(--color-border); border-radius: 9px; background: var(--color-bg-secondary); color: var(--color-text-primary); font: inherit; font-size: .8rem; text-align: left; cursor: pointer; }
.ve-sig-n { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 600; }
.ve-sig-d { flex-shrink: 0; color: var(--color-text-secondary); font-size: .72rem; }

@media (max-width: 520px) {
  .ve-overlay { padding: 0; align-items: end; }
  .ve-card { width: 100%; max-height: 96dvh; border-radius: 18px 18px 0 0; padding: .9rem .85rem calc(.9rem + env(safe-area-inset-bottom, 0px)); }
  .ve-datos strong { font-size: .85rem; }
  .ve-tools { grid-template-columns: 1fr 1fr; }
  .ve-buscar { grid-column: 1 / -1; }
  .ve-csv { grid-column: 1 / -1; }
}
</style>

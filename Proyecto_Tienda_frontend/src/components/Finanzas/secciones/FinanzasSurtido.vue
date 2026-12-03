<script setup lang="ts">
import { computed, ref } from 'vue';
import CorteTabla, { type Columna } from '../../Corte/secciones/CorteTabla.vue';
import { useFinanzasPlan } from '../logica/useFinanzasPlan';
import type { GrupoProveedor, ItemSurtido } from '../logica/surtido';
import { TAMANOS_COMUNES } from '../logica/empaques';

const props = defineProps<{ formatoMoneda: (v: number) => string }>();
const emit = defineEmits<{ 'mensaje': [texto: string, tipo: 'ok' | 'error'] }>();
const m = props.formatoMoneda;

const { surtido, plan, ultimaCarga, guardarCajas } = useFinanzasPlan();

// --- definir en cuántas piezas vende el proveedor ---
const editando = ref<number | null>(null);
const elegidas = ref<number[]>([]);
const guardando = ref(false);
function abrirCajas(i: ItemSurtido) {
  editando.value = i.idProducto;
  elegidas.value = [...(i.cajas.length ? i.cajas : i.sugerencia?.cajas ?? [])];
}
function alternar(t: number) {
  elegidas.value = elegidas.value.includes(t) ? elegidas.value.filter(x => x !== t) : [...elegidas.value, t].sort((a, b) => a - b);
}
const otra = ref<number | ''>('');
function agregarOtra() {
  const t = Math.round(Number(otra.value));
  if (t >= 2 && !elegidas.value.includes(t)) alternar(t);
  otra.value = '';
}
async function guardar(i: ItemSurtido, cajas: number[]) {
  if (guardando.value) return;
  guardando.value = true;
  const ok = await guardarCajas(i.idProducto, cajas);
  guardando.value = false;
  if (ok) editando.value = null;
  emit('mensaje', ok ? (cajas.length ? `${i.nombre}: caja de ${cajas.join(' o ')}.` : `${i.nombre}: se pide por pieza.`) : 'No se pudo guardar la caja.', ok ? 'ok' : 'error');
}
const modo = ref<'proveedor' | 'categoria'>('proveedor');

const dinero = computed(() => plan.value.compra.puedeHoy);
const grupos = computed(() => [
  { id: 'paga', titulo: '💵 Hoy llegan (se pagan hoy)', lista: surtido.value.pagaHoy, vacio: 'Hoy no tienes entregas programadas.' },
  { id: 'pide', titulo: '📝 Hoy levantas pedido (se paga al llegar)', lista: surtido.value.pideHoy, vacio: 'Hoy no toca levantar pedidos.' },
]);

const conCompra = (l: GrupoProveedor[]) => l.filter(g => g.items.length || g.esperan.length);
const sinCompra = (l: GrupoProveedor[]) => l.filter(g => !g.items.length && !g.esperan.length).map(g => g.nombre).join(', ');

const colCat: Columna[] = [
  { key: 'categoria', label: 'Categoría' },
  { key: 'hoy', label: 'Se vende hoy', tipo: 'moneda', tono: 'costo' },
  { key: 'porcentaje', label: '% de hoy', tipo: 'pct' },
  { key: 'reparto', label: 'De tu dinero', tipo: 'moneda', tono: 'info' },
  { key: 'semana', label: 'En la semana', tipo: 'moneda' },
];
const pieCat = computed(() => ({
  categoria: 'Total',
  hoy: surtido.value.categorias.reduce((s, c) => s + c.hoy, 0),
  porcentaje: 100,
  reparto: surtido.value.categorias.reduce((s, c) => s + c.reparto, 0),
  semana: surtido.value.categorias.reduce((s, c) => s + c.semana, 0),
}));

const cantidad = (i: ItemSurtido) => i.empaque || (i.gramaje ? `${i.cantidad} g` : `${i.cantidad} pz`);
const stockTxt = (i: ItemSurtido) => (i.gramaje ? `${i.stock} g` : `${i.stock}`);

async function copiar(g: GrupoProveedor) {
  const texto = [`Pedido ${g.nombre}`, ...g.items.map(i => `• ${cantidad(i)} ${i.nombre}`), `Aprox. ${m(g.necesidad)}`].join('\n');
  try {
    await navigator.clipboard.writeText(texto);
    emit('mensaje', 'Lista copiada.', 'ok');
  } catch {
    window.prompt('Copia la lista:', texto);
  }
}
</script>

<template>
  <section v-if="ultimaCarga" class="fs">
    <header class="fs-head">
      <div>
        <h4>🧺 ¿Qué surtir hoy? · {{ surtido.dia }}</h4>
        <p>Según lo que se vende cada día (últimas 8 semanas) y el stock del sistema.</p>
      </div>
      <div class="fs-seg">
        <button type="button" :class="{ on: modo === 'proveedor' }" @click="modo = 'proveedor'">Por proveedor</button>
        <button type="button" :class="{ on: modo === 'categoria' }" @click="modo = 'categoria'">Por categoría</button>
      </div>
    </header>

    <div class="fs-res">
      <div><span>Entregas de hoy</span><strong>{{ m(surtido.totalPagaHoy) }}</strong></div>
      <div><span>Pedidos de hoy</span><strong>{{ m(surtido.totalPideHoy) }}</strong></div>
      <div :class="dinero > 0 ? 'ok' : 'cero'"><span>Puedes pagar hoy</span><strong>{{ m(dinero) }}</strong></div>
    </div>
    <p v-if="surtido.totalPagaHoy > dinero" class="fs-aviso">
      ⚠️ Lo que llega hoy suma más de lo que puedes pagar. Pide menos: abajo ves cuánto darle a cada uno, o recorta lo de menor venta.
    </p>

    <template v-if="modo === 'proveedor'">
      <div v-for="bloque in grupos" :key="bloque.id" class="fs-bloque">
        <h5>{{ bloque.titulo }}</h5>
        <p v-if="!bloque.lista.length" class="fs-nota">{{ bloque.vacio }}</p>
        <p v-if="sinCompra(bloque.lista)" class="fs-nota">✔ Con stock suficiente: {{ sinCompra(bloque.lista) }}.</p>
        <details v-for="g in conCompra(bloque.lista)" :key="g.idProveedor" class="fs-prov">
          <summary>
            <span class="fs-nombre">{{ g.nombre }}<small>{{ g.detalle }}</small></span>
            <span class="fs-monto"><b>{{ m(g.necesidad) }}</b>
              <small v-if="bloque.id === 'paga' && g.conTuDinero < g.necesidad">con tu dinero: {{ m(g.conTuDinero) }}</small>
              <small v-else>{{ g.items.length }} producto{{ g.items.length === 1 ? '' : 's' }}</small>
            </span>
          </summary>
          <p v-if="!g.items.length" class="fs-nota">El stock alcanza hasta la próxima entrega. Vende ~{{ m(g.semana) }} a la semana.</p>
          <template v-else>
            <ul>
              <li v-for="i in g.items" :key="i.idProducto" class="fs-item" :class="{ fuera: bloque.id === 'paga' && dinero > 0 && !i.alcanza }">
                <div class="fs-linea">
                  <span><b>{{ cantidad(i) }}</b> {{ i.nombre }}
                    <small>quedan {{ stockTxt(i) }}<template v-if="i.empaque"> · {{ i.cantidad }} pz (te faltan {{ i.necesita }})</template><template v-if="bloque.id === 'paga' && dinero > 0"> · {{ i.alcanza ? '✔ te alcanza' : 'no alcanza hoy' }}</template></small>
                  </span>
                  <span class="fs-costo">{{ m(i.costo) }}</span>
                </div>
                <template v-if="!i.gramaje">
                  <div v-if="editando !== i.idProducto" class="fs-caja">
                    <button v-if="i.sugerencia" type="button" class="fs-sug" :disabled="guardando" @click="guardar(i, i.sugerencia.cajas)">✔ Usar caja de {{ i.sugerencia.cajas.join(' o ') }}</button>
                    <small v-if="i.sugerencia">{{ i.sugerencia.origen }}</small>
                    <button type="button" class="fs-link" @click="abrirCajas(i)">{{ i.cajas.length ? 'Cambiar caja' : '¿Se vende por caja?' }}</button>
                  </div>
                  <div v-else class="fs-editor">
                    <button v-for="t in [...new Set([...TAMANOS_COMUNES, ...elegidas])].sort((a, b) => a - b)" :key="t" type="button" class="fs-chip" :class="{ on: elegidas.includes(t) }" @click="alternar(t)">{{ t }}</button>
                    <input v-model.number="otra" type="number" inputmode="numeric" min="2" placeholder="otra" aria-label="Otro número de piezas" @keydown.enter.prevent="agregarOtra" @change="agregarOtra" />
                    <div class="fs-editor-acc">
                      <button type="button" class="fs-sug" :disabled="guardando || !elegidas.length" @click="guardar(i, elegidas)">Guardar</button>
                      <button type="button" class="fs-link" :disabled="guardando" @click="guardar(i, [])">Se pide por pieza</button>
                      <button type="button" class="fs-link" @click="editando = null">Cancelar</button>
                    </div>
                  </div>
                </template>
              </li>
            </ul>
            <button type="button" class="fs-copiar" @click="copiar(g)">📋 Copiar lista</button>
          </template>
          <p v-if="g.esperan.length" class="fs-nota">⏳ Pueden esperar (aún queda y falta muy poco para una caja): {{ g.esperan.map(i => `${i.nombre} (quedan ${i.stock})`).join(', ') }}.</p>
        </details>
      </div>

      <details v-if="surtido.sinProveedor.items.length" class="fs-prov">
        <summary>
          <span class="fs-nombre">Sin proveedor asignado<small>Se acaban en 3 días o menos</small></span>
          <span class="fs-monto"><b>{{ m(surtido.sinProveedor.necesidad) }}</b><small>{{ surtido.sinProveedor.items.length }} productos</small></span>
        </summary>
        <ul>
          <li v-for="i in surtido.sinProveedor.items.slice(0, 40)" :key="i.idProducto">
            <span><b>{{ cantidad(i) }}</b> {{ i.nombre }}<small>quedan {{ stockTxt(i) }}</small></span>
            <span class="fs-costo">{{ m(i.costo) }}</span>
          </li>
        </ul>
        <p class="fs-nota">Asígnales proveedor en Proveedores para que salgan en su día.</p>
      </details>
      <details v-if="surtido.sinDia.length" class="fs-prov">
        <summary><span class="fs-nombre">Proveedores sin día registrado<small>Captura sus días en Proveedores</small></span><span class="fs-monto"><b>{{ surtido.sinDia.length }}</b></span></summary>
        <ul>
          <li v-for="g in surtido.sinDia" :key="g.idProveedor"><span>{{ g.nombre }}<small>vende ~{{ m(g.semana) }} a la semana</small></span><span class="fs-costo">faltan {{ m(g.necesidad) }}</span></li>
        </ul>
      </details>
    </template>

    <template v-else>
      <CorteTabla :columnas="colCat" :filas="surtido.categorias" :pie="pieCat" :limite="8" :formato-moneda="m" max-alto-desktop="none" />
      <p class="fs-nota">"De tu dinero" reparte lo que puedes comprar hoy según el peso de cada categoría en las ventas de este día.</p>
    </template>
    <p class="fs-nota">Los montos son a costo. Si el stock del sistema no es real, la cantidad sugerida tampoco: valida en Inteligencia los productos dudosos.</p>
  </section>
</template>

<style scoped>
.fs { display: flex; flex-direction: column; gap: .65rem; padding: .9rem; border-radius: 14px; background: var(--color-bg-secondary); min-width: 0; }
.fs-head { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: .6rem; }
.fs-head h4 { margin: 0; font-size: 1rem; color: var(--color-accent); }
.fs-head p { margin: .15rem 0 0; font-size: .75rem; color: var(--color-text-secondary); }
.fs-seg { display: inline-flex; padding: .2rem; border-radius: 10px; background: var(--color-bg-primary); }
.fs-seg button { min-height: 2.35rem; padding: .3rem .8rem; border: none; border-radius: 8px; background: transparent; color: var(--color-text-secondary); font: inherit; font-size: .78rem; font-weight: 700; cursor: pointer; }
.fs-seg button.on { background: var(--color-accent); color: var(--color-on-brand, #fff); }
.fs-res { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: .45rem; }
.fs-res > div { display: flex; flex-direction: column; gap: .1rem; padding: .5rem .6rem; border-radius: 10px; background: var(--color-bg-primary); min-width: 0; }
.fs-res span { font-size: .62rem; font-weight: 700; text-transform: uppercase; color: var(--color-text-secondary); }
.fs-res strong { font-size: 1.05rem; overflow-wrap: anywhere; }
.fs-res .ok strong { color: var(--color-success); }
.fs-res .cero strong { color: #c99234; }
.fs-aviso { margin: 0; padding: .5rem .7rem; border-radius: 10px; border-left: 4px solid #c99234; background: color-mix(in srgb, #c99234 12%, var(--color-bg-secondary)); font-size: .78rem; line-height: 1.4; }
.fs-bloque { display: flex; flex-direction: column; gap: .35rem; }
.fs-bloque h5 { margin: .3rem 0 0; font-size: .8rem; }
.fs-prov { border-radius: 10px; background: var(--color-bg-primary); overflow: hidden; }
.fs-prov summary { display: flex; justify-content: space-between; align-items: center; gap: .75rem; min-height: 2.9rem; padding: .5rem .7rem; cursor: pointer; }
.fs-nombre { display: flex; flex-direction: column; min-width: 0; font-weight: 700; font-size: .9rem; }
.fs-nombre small, .fs-monto small { font-size: .7rem; font-weight: 400; line-height: 1.35; color: var(--color-text-secondary); }
.fs-monto { display: flex; flex-direction: column; align-items: flex-end; flex-shrink: 0; text-align: right; }
.fs-monto b { font-size: 1.02rem; color: var(--color-accent); }
.fs-prov ul { list-style: none; margin: 0; padding: 0 .55rem .5rem; display: flex; flex-direction: column; gap: .2rem; }
.fs-prov li { display: flex; justify-content: space-between; gap: .6rem; padding: .35rem .5rem; border-radius: 8px; background: var(--color-bg-secondary); font-size: .8rem; }
.fs-prov li > span:first-child { min-width: 0; overflow-wrap: anywhere; }
.fs-prov li small { display: block; font-size: .68rem; color: var(--color-text-secondary); }
.fs-costo { white-space: nowrap; font-weight: 700; }
.fs-prov li.fs-item { flex-direction: column; gap: .3rem; }
.fs-item.fuera { opacity: .62; }
.fs-linea { display: flex; justify-content: space-between; gap: .6rem; }
.fs-linea > span:first-child { min-width: 0; overflow-wrap: anywhere; }
.fs-caja, .fs-editor { display: flex; flex-wrap: wrap; align-items: center; gap: .35rem; }
.fs-prov li .fs-caja small { display: inline; }
.fs-sug { min-height: 2.1rem; padding: .2rem .65rem; border: none; border-radius: 8px; background: var(--color-accent); color: var(--color-on-brand, #fff); font: inherit; font-size: .72rem; font-weight: 800; cursor: pointer; }
.fs-link { min-height: 2.1rem; padding: .2rem .5rem; border: 1px dashed var(--color-border); border-radius: 8px; background: transparent; color: var(--color-accent); font: inherit; font-size: .7rem; font-weight: 700; cursor: pointer; }
.fs-chip { min-width: 2.4rem; min-height: 2.2rem; border: 1px solid var(--color-border); border-radius: 8px; background: var(--color-bg-primary); color: var(--color-text-primary); font: inherit; font-weight: 700; font-size: .8rem; cursor: pointer; }
.fs-chip.on { border-color: var(--color-accent); background: var(--color-accent); color: var(--color-on-brand, #fff); }
.fs-editor input { width: 4.2rem; min-height: 2.2rem; padding: .2rem .4rem; border: 1px solid var(--color-border); border-radius: 8px; background: var(--color-bg-primary); color: var(--color-text-primary); font: inherit; font-size: .9rem; }
.fs-editor-acc { display: flex; flex-wrap: wrap; gap: .35rem; width: 100%; }
.fs-sug:disabled { opacity: .45; cursor: not-allowed; }
.fs-copiar { margin: 0 .55rem .55rem; min-height: 2.4rem; padding: .3rem .8rem; border: 1px dashed var(--color-border); border-radius: 9px; background: transparent; color: var(--color-accent); font: inherit; font-size: .78rem; font-weight: 700; cursor: pointer; }
.fs-nota { margin: 0; padding: 0 .1rem; font-size: .72rem; line-height: 1.4; color: var(--color-text-secondary); }
.fs-prov .fs-nota { padding: 0 .7rem .55rem; }
@media (max-width: 480px) {
  .fs-seg { width: 100%; } .fs-seg button { flex: 1; }
  .fs-res strong { font-size: .9rem; }
}
</style>

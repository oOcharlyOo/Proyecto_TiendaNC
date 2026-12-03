<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { CATEGORIAS, etiquetar, type Categoria } from '../logica/finanzasPlan';

/**
 * Salida de dinero de la bóveda con categoría (sueldos, proveedor, renta, otros).
 * La categoría viaja como etiqueta en la descripción: "[SUELDO] Ana — semana 48".
 */
const props = defineProps<{
  open: boolean;
  categoriaInicial?: Categoria;
  usuarios: { idUsuario: number; nombre: string; sueldoSemanal: number }[];
  rentaMensual: number;
  saldo: number;
  formatoMoneda: (v: number) => string;
}>();
const emit = defineEmits<{
  (e: 'close'): void;
  (e: 'submit', payload: { montoEoS: number; descripcion: string }): void;
}>();

const categoria = ref<Categoria>('OTRO');
const monto = ref('');
const nota = ref('');
const idUsuario = ref<number | ''>('');

watch(() => props.open, (abierto) => {
  if (!abierto) return;
  categoria.value = props.categoriaInicial ?? 'OTRO';
  monto.value = ''; nota.value = ''; idUsuario.value = '';
  sugerirMonto();
});
watch(categoria, () => { idUsuario.value = ''; sugerirMonto(); });
watch(idUsuario, sugerirMonto);

const usuarioSel = computed(() => props.usuarios.find(u => u.idUsuario === idUsuario.value));

/** Rellena el monto con el sueldo semanal del empleado o la renta mensual. */
function sugerirMonto() {
  if (categoria.value === 'SUELDO' && usuarioSel.value) monto.value = String(Math.round(usuarioSel.value.sueldoSemanal * 100) / 100);
  else if (categoria.value === 'RENTA' && props.rentaMensual > 0) monto.value = String(props.rentaMensual);
}

const montoNum = computed(() => Number(monto.value));
const valido = computed(() => Number.isFinite(montoNum.value) && montoNum.value > 0 && (categoria.value !== 'SUELDO' || idUsuario.value !== ''));
const excede = computed(() => montoNum.value > props.saldo);
const saldoTras = computed(() => props.saldo - (Number.isFinite(montoNum.value) ? montoNum.value : 0));

function confirmar() {
  if (!valido.value) return;
  const partes = [usuarioSel.value?.nombre, nota.value.trim()].filter(Boolean);
  const texto = partes.join(' — ') || CATEGORIAS.find(c => c.id === categoria.value)!.nombre;
  emit('submit', { montoEoS: montoNum.value, descripcion: etiquetar(categoria.value, texto) });
}
</script>

<template>
  <div v-if="open" class="fsm-overlay" @click.self="emit('close')">
    <section class="fsm-card" role="dialog" aria-modal="true" aria-labelledby="fsm-titulo">
      <header class="fsm-header">
        <h3 id="fsm-titulo">📤 Salida de la bóveda</h3>
        <button type="button" class="fsm-close" aria-label="Cerrar" @click="emit('close')">✕</button>
      </header>

      <div class="fsm-body">
        <label class="fsm-label">¿Para qué es?</label>
        <div class="fsm-cats">
          <button v-for="c in CATEGORIAS" :key="c.id" type="button" class="fsm-cat" :class="{ on: categoria === c.id }" @click="categoria = c.id">
            <span class="fsm-cat-ico">{{ c.icono }}</span>{{ c.nombre }}
          </button>
        </div>

        <template v-if="categoria === 'SUELDO'">
          <label class="fsm-label" for="fsm-user">Empleado</label>
          <select id="fsm-user" v-model="idUsuario" class="fsm-input">
            <option value="">Selecciona…</option>
            <option v-for="u in usuarios" :key="u.idUsuario" :value="u.idUsuario">
              {{ u.nombre }} · {{ formatoMoneda(u.sueldoSemanal) }} pendiente
            </option>
          </select>
          <p v-if="!usuarios.length" class="fsm-hint">No hay sueldos pendientes de la semana pasada.</p>
        </template>

        <label class="fsm-label" for="fsm-monto">Monto</label>
        <div class="fsm-money">
          <span>$</span>
          <input id="fsm-monto" v-model="monto" type="number" inputmode="decimal" step="0.01" min="0" placeholder="0.00" />
        </div>
        <p v-if="categoria === 'SUELDO' && usuarioSel" class="fsm-hint">Lo que falta de su semana pasada (horas registradas × sueldo por hora). Puedes cambiarlo.</p>
        <p v-if="categoria === 'RENTA' && rentaMensual > 0" class="fsm-hint">Renta mensual registrada: {{ formatoMoneda(rentaMensual) }}.</p>

        <label class="fsm-label" for="fsm-nota">Nota (opcional)</label>
        <input id="fsm-nota" v-model="nota" type="text" class="fsm-input" placeholder="Ej. semana del 24 al 30" maxlength="120" />

        <div class="fsm-resumen" :class="{ peligro: excede }">
          <span>Quedaría en bóveda</span>
          <strong>{{ formatoMoneda(saldoTras) }}</strong>
        </div>
        <p v-if="excede" class="fsm-hint fsm-warn">⚠️ El monto supera lo que hay en la bóveda ({{ formatoMoneda(saldo) }}).</p>
      </div>

      <footer class="fsm-actions">
        <button type="button" class="fsm-btn sec" @click="emit('close')">Cancelar</button>
        <button type="button" class="fsm-btn danger" :disabled="!valido" @click="confirmar">Registrar salida</button>
      </footer>
    </section>
  </div>
</template>

<style scoped>
.fsm-overlay { position: fixed; inset: 0; z-index: 300; display: grid; place-items: center; padding: 1rem; background: rgba(0,0,0,.45); backdrop-filter: blur(5px); }
.fsm-card {
  width: min(100%, 28rem); max-height: 94vh; max-height: 94dvh; overflow-y: auto; overscroll-behavior: contain;
  display: flex; flex-direction: column; gap: 1rem; padding: 1.4rem; background: var(--color-bg-panel); border-radius: 18px;
  box-shadow: 8px 8px 24px rgba(0,0,0,.35), -4px -4px 16px rgba(255,255,255,.03); animation: fsmIn .25s ease-out;
}
@keyframes fsmIn { from { opacity: 0; transform: translateY(14px); } to { opacity: 1; transform: none; } }
.fsm-header { display: flex; align-items: center; justify-content: space-between; }
.fsm-header h3 { margin: 0; font-size: 1.1rem; color: var(--color-accent); }
.fsm-close { width: 2.25rem; height: 2.25rem; border: none; border-radius: 50%; background: var(--color-bg-secondary); color: var(--color-text-secondary); cursor: pointer; }
.fsm-close:hover { background: var(--color-error); color: #fff; }
.fsm-body { display: flex; flex-direction: column; gap: .5rem; }
.fsm-label { font-size: .72rem; font-weight: 700; text-transform: uppercase; letter-spacing: .04em; color: var(--color-text-secondary); margin-top: .4rem; }
.fsm-cats { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: .45rem; }
.fsm-cat { display: flex; align-items: center; gap: .45rem; min-height: 2.75rem; padding: .4rem .6rem; border: 1px solid var(--color-border); border-radius: 10px; background: var(--color-bg-secondary); color: var(--color-text-primary); font: inherit; font-size: .82rem; font-weight: 600; text-align: left; cursor: pointer; }
.fsm-cat.on { border-color: var(--color-accent); background: color-mix(in srgb, var(--color-accent) 14%, var(--color-bg-secondary)); color: var(--color-accent); }
.fsm-cat-ico { font-size: 1.1rem; }
.fsm-input, .fsm-money { width: 100%; box-sizing: border-box; min-height: 2.75rem; border: 1px solid var(--color-border); border-radius: 10px; background: var(--color-bg-primary); color: var(--color-text-primary); font: inherit; font-size: 1rem; }
.fsm-input { padding: .5rem .75rem; }
.fsm-money { display: flex; align-items: center; gap: .4rem; padding: 0 .75rem; }
.fsm-money input { flex: 1; min-width: 0; border: none; background: transparent; color: inherit; font: inherit; font-size: 1.15rem; font-weight: 700; padding: .5rem 0; outline: none; }
.fsm-input:focus, .fsm-money:focus-within { border-color: var(--color-accent); outline: none; }
.fsm-hint { margin: 0; font-size: .72rem; color: var(--color-text-secondary); }
.fsm-warn { color: var(--color-warning, #c99234); font-weight: 700; }
.fsm-resumen { display: flex; justify-content: space-between; align-items: baseline; gap: .5rem; padding: .6rem .8rem; margin-top: .4rem; border-radius: 10px; background: var(--color-bg-primary); font-size: .85rem; }
.fsm-resumen strong { font-size: 1.15rem; }
.fsm-resumen.peligro strong { color: var(--color-error); }
.fsm-actions { display: flex; gap: .6rem; }
.fsm-btn { flex: 1; min-height: 2.9rem; border: none; border-radius: 10px; font: inherit; font-weight: 700; font-size: .9rem; cursor: pointer; }
.fsm-btn.sec { background: var(--color-bg-secondary); color: var(--color-text-primary); }
.fsm-btn.danger { background: var(--color-error); color: #fff; }
.fsm-btn:disabled { opacity: .45; cursor: not-allowed; }
@media (max-width: 480px) {
  .fsm-overlay { padding: 0; align-items: end; }
  .fsm-card { max-width: none; width: 100%; border-radius: 18px 18px 0 0; padding: 1.1rem 1rem calc(1rem + env(safe-area-inset-bottom, 0px)); }
  .fsm-actions { flex-direction: column-reverse; }
}
</style>

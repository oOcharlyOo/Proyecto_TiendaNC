<script setup lang="ts">
import { ref } from 'vue';
import { useFinanzasPlan } from '../logica/useFinanzasPlan';
import { etiquetar } from '../logica/finanzasPlan';
import type { LineaNomina } from '../logica/nomina';

const props = defineProps<{ formatoMoneda: (v: number) => string }>();
const emit = defineEmits<{ 'mensaje': [texto: string, tipo: 'ok' | 'error'] }>();
const m = props.formatoMoneda;

const { nomina, moverBoveda, cargandoPlan, ultimaCarga } = useFinanzasPlan();

const pagando = ref<number | null>(null);
async function pagar(l: LineaNomina) {
  if (pagando.value !== null || l.pendiente <= 0) return;
  const rango = nomina.value.porPagar.rango;
  if (!window.confirm(`Registrar el pago de ${m(l.pendiente)} a ${l.nombre}\nSemana del ${rango}\n\n¿Continuar?`)) return;
  pagando.value = l.idUsuario;
  const ok = await moverBoveda('salida', l.pendiente, etiquetar('SUELDO', `${l.nombre} — semana ${rango}`));
  pagando.value = null;
  emit('mensaje', ok ? 'Sueldo registrado.' : 'No se pudo registrar el sueldo.', ok ? 'ok' : 'error');
}
</script>

<template>
  <section class="fn" v-if="ultimaCarga">
    <header class="fn-head">
      <div>
        <h4>👷 Sueldos de la semana pasada</h4>
        <p>Del {{ nomina.porPagar.rango }} · se pagan el {{ nomina.porPagar.pagoTxt }}</p>
      </div>
      <div class="fn-total" :class="{ listo: nomina.porPagar.pendiente === 0 }">
        <span>{{ nomina.porPagar.pendiente === 0 ? 'Pagados' : 'Falta pagar' }}</span>
        <strong>{{ m(nomina.porPagar.pendiente === 0 ? nomina.porPagar.total : nomina.porPagar.pendiente) }}</strong>
      </div>
    </header>

    <p v-if="!nomina.porPagar.lineas.length" class="fn-nota">No hay asistencias registradas esa semana.</p>
    <ul v-else class="fn-lista">
      <li v-for="l in nomina.porPagar.lineas" :key="l.idUsuario">
        <div class="fn-quien">
          <strong>{{ l.nombre }}</strong>
          <small>{{ l.horas }} h · {{ m(l.monto) }}<template v-if="l.pagado > 0 && l.pendiente > 0"> · pagado {{ m(l.pagado) }}</template></small>
        </div>
        <span v-if="l.pendiente === 0" class="fn-ok">✔ Pagado</span>
        <button v-else type="button" :disabled="pagando !== null || cargandoPlan" @click="pagar(l)">
          {{ pagando === l.idUsuario ? 'Guardando…' : `Pagar ${m(l.pendiente)}` }}
        </button>
      </li>
    </ul>

    <details class="fn-curso">
      <summary>Esta semana ({{ nomina.enCurso.rango }}): llevan <b>{{ m(nomina.enCurso.total) }}</b> · se pagan el {{ nomina.enCurso.pagoTxt }}</summary>
      <ul class="fn-lista">
        <li v-for="l in nomina.enCurso.lineas" :key="l.idUsuario">
          <div class="fn-quien"><strong>{{ l.nombre }}</strong><small>{{ l.horas }} h hasta ahora</small></div>
          <span>{{ m(l.monto) }}</span>
        </li>
      </ul>
      <p class="fn-nota">Se apartan de la ganancia el domingo en la noche.</p>
    </details>
    <p class="fn-nota">Un pago se reconoce si la salida lleva el nombre y la palabra "sueldo", o el nombre y el importe exacto.</p>
  </section>
</template>

<style scoped>
.fn { display: flex; flex-direction: column; gap: .6rem; padding: .85rem; border-radius: 14px; background: var(--color-bg-secondary); min-width: 0; }
.fn-head { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: .6rem; }
.fn-head h4 { margin: 0; font-size: .95rem; color: var(--color-accent); }
.fn-head p { margin: .15rem 0 0; font-size: .76rem; color: var(--color-text-secondary); }
.fn-total { display: flex; flex-direction: column; align-items: flex-end; }
.fn-total span { font-size: .66rem; font-weight: 700; text-transform: uppercase; color: var(--color-text-secondary); }
.fn-total strong { font-size: 1.35rem; color: var(--color-error); }
.fn-total.listo strong { color: var(--color-success); }
.fn-lista { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: .3rem; }
.fn-lista li { display: flex; justify-content: space-between; align-items: center; gap: .6rem; padding: .45rem .65rem; border-radius: 10px; background: var(--color-bg-primary); font-size: .84rem; }
.fn-quien { display: flex; flex-direction: column; min-width: 0; }
.fn-quien strong { overflow-wrap: anywhere; }
.fn-quien small { font-size: .72rem; color: var(--color-text-secondary); }
.fn-ok { color: var(--color-success); font-weight: 700; white-space: nowrap; }
.fn-lista button { flex-shrink: 0; min-height: 2.5rem; padding: .35rem .8rem; border: none; border-radius: 9px; background: var(--color-accent); color: var(--color-on-brand, #fff); font: inherit; font-weight: 800; font-size: .78rem; cursor: pointer; }
.fn-lista button:disabled { opacity: .5; cursor: not-allowed; }
.fn-curso summary { cursor: pointer; font-size: .8rem; line-height: 1.45; padding: .35rem 0; }
.fn-curso .fn-lista { margin-top: .35rem; }
.fn-nota { margin: .2rem 0 0; font-size: .72rem; line-height: 1.4; color: var(--color-text-secondary); }
</style>

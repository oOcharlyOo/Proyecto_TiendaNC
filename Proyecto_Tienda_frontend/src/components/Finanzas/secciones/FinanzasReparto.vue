<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue';
import { useFinanzasPlan } from '../logica/useFinanzasPlan';
import { aIso, etiquetar, inicioSemana } from '../logica/finanzasPlan';
import { calcularReparto, proyeccionPrestamo } from '../logica/finanzasReparto';

const props = defineProps<{ formatoMoneda: (v: number) => string }>();
const emit = defineEmits<{ 'mensaje': [texto: string, tipo: 'ok' | 'error'] }>();
const m = props.formatoMoneda;

const { config, configDisponible, prestamo, rentaMensual, ultimaCarga, guardarConfig, moverBoveda, datosSemana } = useFinanzasPlan();

// El lunes normalmente se reparte la semana que acaba de terminar.
const semana = ref<'actual' | 'pasada'>(new Date().getDay() === 1 ? 'pasada' : 'actual');
const lunes = computed(() => {
  const l = inicioSemana(new Date());
  if (semana.value === 'pasada') l.setDate(l.getDate() - 7);
  return l;
});
const rangoTxt = computed(() => {
  const f = new Date(lunes.value.getFullYear(), lunes.value.getMonth(), lunes.value.getDate() + 6);
  const o: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short' };
  return `${lunes.value.toLocaleDateString('es-MX', o)} al ${f.toLocaleDateString('es-MX', o)}`;
});

const pagoTxt = computed(() => {
  const p = new Date(lunes.value.getFullYear(), lunes.value.getMonth(), lunes.value.getDate() + 7);
  return p.toLocaleDateString('es-MX', { weekday: 'long', day: 'numeric', month: 'short' });
});

const form = reactive({ contado: '' as number | '', ganancia: 0, sueldos: 0, renta: 0, traspaso: 0, otros: 0 });
const cargandoSemana = ref(false);

async function prellenar() {
  cargandoSemana.value = true;
  const d = await datosSemana(lunes.value);
  form.ganancia = d.ganancia;
  form.sueldos = d.sueldos;
  form.renta = Math.round((rentaMensual.value / 4) * 100) / 100;
  form.traspaso = Math.round((config.value.traspasoMensual / 4) * 100) / 100;
  form.otros = config.value.otrosSemanales;
  cargandoSemana.value = false;
}
watch([semana, ultimaCarga], prellenar, { immediate: true });

const prestadoSemana = computed(() => {
  const desde = aIso(lunes.value);
  return prestamo.value.movimientos.filter(x => x.tipo === 'PRESTAMO' && x.fecha.slice(0, 10) >= desde).reduce((s, x) => s + Number(x.monto), 0);
});
const abonadoSemana = computed(() => {
  const desde = aIso(inicioSemana(new Date()));
  return prestamo.value.movimientos.filter(x => x.tipo === 'ABONO' && x.fecha.slice(0, 10) >= desde).reduce((s, x) => s + Number(x.monto), 0);
});

const hayConteo = computed(() => form.contado !== '' && Number(form.contado) > 0);
const reparto = computed(() => calcularReparto({
  contado: Number(form.contado || 0), ganancia: Number(form.ganancia), sueldos: Number(form.sueldos), renta: Number(form.renta),
  traspaso: Number(form.traspaso), otros: Number(form.otros), metaSurtido: config.value.metaSurtido, cuota: config.value.cuotaPrestamo,
  saldoPrestamo: prestamo.value.saldo, prestadoSemana: prestadoSemana.value,
}));

// --- movimientos ---
const guardando = ref(false);
async function registrar(tipo: 'entrada' | 'salida', monto: number, descripcion: string, exito: string): Promise<boolean> {
  if (guardando.value || !(monto > 0)) return false;
  if (!window.confirm(`${tipo === 'entrada' ? 'Registrar entrada' : 'Registrar salida'} de ${m(monto)}\n"${descripcion}"\n\n¿Continuar?`)) return false;
  guardando.value = true;
  const ok = await moverBoveda(tipo, monto, descripcion);
  guardando.value = false;
  emit('mensaje', ok ? exito : 'No se pudo registrar el movimiento.', ok ? 'ok' : 'error');
  return ok;
}
const cobrarAbono = () => registrar('salida', reparto.value.abono, etiquetar('OTRO', 'ABONO DUEÑO'), 'Abono registrado.');
const cobrarRetiro = () => registrar('salida', reparto.value.retiro, etiquetar('OTRO', 'Retiro de ganancia'), 'Retiro registrado.');

const prestamoNuevo = reactive({ monto: '' as number | '', nota: '' });
async function prestar() {
  const texto = ['PRESTAMO DUEÑO', prestamoNuevo.nota.trim()].filter(Boolean).join(' - ');
  if (await registrar('entrada', Number(prestamoNuevo.monto || 0), texto, 'Préstamo registrado.')) { prestamoNuevo.monto = ''; prestamoNuevo.nota = ''; }
}

const proyeccion = computed(() => proyeccionPrestamo(prestamo.value.saldo, config.value.cuotaPrestamo, new Date()));
const totalDeuda = computed(() => prestamo.value.inicial + prestamo.value.prestado);
const pctPagado = computed(() => (totalDeuda.value > 0 ? Math.min(100, (prestamo.value.abonado / totalDeuda.value) * 100) : 0));
const fechaFin = computed(() => proyeccion.value.fecha?.toLocaleDateString('es-MX', { month: 'long', year: 'numeric' }) ?? '—');

// --- ajustes ---
const editando = ref(false);
const aj = reactive({ traspasoMensual: 0, otrosSemanales: 0, metaSurtido: 0, cuotaPrestamo: 0, prestamoInicial: 0, prestamoDesde: '' });
function abrirAjustes() {
  Object.assign(aj, { ...config.value, prestamoDesde: config.value.prestamoDesde ?? aIso(new Date()) });
  editando.value = true;
}
async function guardarAjustes() {
  if (await guardarConfig({ ...aj, prestamoDesde: aj.prestamoDesde || null })) {
    editando.value = false; emit('mensaje', 'Ajustes guardados.', 'ok'); await prellenar();
  } else emit('mensaje', 'No se pudieron guardar los ajustes.', 'error');
}
</script>

<template>
  <div class="fr">
    <p v-if="!configDisponible" class="fr-aviso">⚠️ El servidor todavía no tiene la configuración de finanzas (falta actualizar el backend). Los montos de traspaso y préstamo no se pueden guardar.</p>

    <section class="fr-card">
      <div class="fr-top">
        <h4>1. Reparte la semana <small>{{ rangoTxt }}</small></h4>
        <div class="fr-seg">
          <button type="button" :class="{ on: semana === 'pasada' }" @click="semana = 'pasada'">Semana pasada</button>
          <button type="button" :class="{ on: semana === 'actual' }" @click="semana = 'actual'">Esta semana</button>
        </div>
      </div>

      <label class="fr-grande">Efectivo contado
        <input v-model.number="form.contado" type="number" inputmode="decimal" min="0" step="0.01" placeholder="0.00" />
      </label>
      <div class="fr-grid">
        <label>Ganancia (aplicación)<input v-model.number="form.ganancia" type="number" inputmode="decimal" min="0" step="0.01" /></label>
        <label>Sueldos de la semana<input v-model.number="form.sueldos" type="number" inputmode="decimal" min="0" step="0.01" /></label>
        <label>Renta (¼ del mes)<input v-model.number="form.renta" type="number" inputmode="decimal" min="0" step="0.01" /></label>
        <label>Traspaso (¼ del mes)<input v-model.number="form.traspaso" type="number" inputmode="decimal" min="0" step="0.01" /></label>
        <label>Otros gastos<input v-model.number="form.otros" type="number" inputmode="decimal" min="0" step="0.01" /></label>
      </div>
      <p class="fr-nota">{{ cargandoSemana ? 'Calculando la semana…' : `Ganancia y sueldos de lunes a domingo (${rangoTxt}). Esos sueldos se pagan el ${pagoTxt}. Puedes corregirlos.` }}</p>

      <template v-if="hayConteo">
        <div class="fr-res surtido" :class="{ mal: reparto.faltaSurtido > 0 }">
          <span>🛒 Surtido que se queda en la tienda</span>
          <strong>{{ m(reparto.surtidoFinal) }}</strong>
          <small v-if="reparto.faltaSurtido > 0">Faltan {{ m(reparto.faltaSurtido) }} para el mínimo de {{ m(config.metaSurtido) }}: compra menos esta semana.</small>
          <small v-else>No lo toques para retiros.</small>
        </div>
        <ul class="fr-lista">
          <li><span>Ganancia de la semana</span><b>{{ m(Number(form.ganancia)) }}</b></li>
          <li><span>− Sueldos</span><b>{{ m(Number(form.sueldos)) }}</b></li>
          <li><span>− Renta (sobre aparte)</span><b>{{ m(Number(form.renta)) }}</b></li>
          <li><span>− Traspaso (sobre aparte)</span><b>{{ m(Number(form.traspaso)) }}</b></li>
          <li><span>− Otros gastos</span><b>{{ m(Number(form.otros)) }}</b></li>
        </ul>
        <p v-if="reparto.faltante > 0" class="fr-aviso">⚠️ La ganancia no cubre los pagos: faltan {{ m(reparto.faltante) }}, que saldrían del surtido. No retires nada.</p>
        <div class="fr-dos">
          <div class="fr-res">
            <span>👤 Retiro libre para ti</span><strong>{{ m(reparto.retiro) }}</strong>
            <button type="button" :disabled="guardando || reparto.retiro <= 0" @click="cobrarRetiro">Registrar retiro</button>
          </div>
          <div class="fr-res">
            <span>🔁 Abono a tu préstamo</span><strong>{{ m(reparto.abono) }}</strong>
            <small v-if="reparto.motivoSinAbono">{{ reparto.motivoSinAbono }}</small>
            <small v-else-if="abonadoSemana > 0">Ya registraste {{ m(abonadoSemana) }} en abonos esta semana.</small>
            <button type="button" :disabled="guardando || reparto.abono <= 0 || abonadoSemana > 0" @click="cobrarAbono">Registrar abono</button>
          </div>
        </div>
      </template>
      <p v-else class="fr-nota">Cuenta el efectivo y captúralo para ver el reparto.</p>
    </section>

    <section class="fr-card">
      <h4>2. Lo que la tienda te debe</h4>
      <div class="fr-res deuda">
        <span>Te falta recuperar</span><strong>{{ m(prestamo.saldo) }}</strong>
        <div class="fr-bar"><i :style="{ width: pctPagado + '%' }"></i></div>
        <small>Recuperado {{ m(prestamo.abonado) }} de {{ m(totalDeuda) }}<template v-if="proyeccion.semanas"> · a {{ m(config.cuotaPrestamo) }} por semana faltan {{ proyeccion.semanas }} semanas ({{ fechaFin }})</template></small>
      </div>
      <form class="fr-prestar" @submit.prevent="prestar">
        <input v-model.number="prestamoNuevo.monto" type="number" inputmode="decimal" min="0" step="0.01" placeholder="Monto que prestas" aria-label="Monto que prestas" />
        <input v-model="prestamoNuevo.nota" type="text" maxlength="80" placeholder="¿Para qué? (ej. coca)" aria-label="Motivo del préstamo" />
        <button type="submit" :disabled="guardando || !(Number(prestamoNuevo.monto) > 0)">Presté dinero</button>
      </form>
      <ul v-if="prestamo.movimientos.length" class="fr-lista mov">
        <li v-for="(x, i) in prestamo.movimientos.slice(0, 12)" :key="i">
          <span>{{ x.tipo === 'PRESTAMO' ? '➕' : '➖' }} {{ new Date(x.fecha).toLocaleDateString('es-MX', { day: 'numeric', month: 'short' }) }} · {{ x.descripcion.replace(/^\[OTRO\]\s*/, '') }}</span>
          <b :class="x.tipo === 'PRESTAMO' ? 'debe' : 'pago'">{{ m(Number(x.monto)) }}</b>
        </li>
      </ul>
      <p v-else class="fr-nota">Sin préstamos ni abonos desde {{ config.prestamoDesde ?? 'hoy' }}. También se reconocen las entradas con "PRESTAMO DUEÑO" y las salidas con "ABONO DUEÑO".</p>
    </section>

    <section class="fr-card">
      <div class="fr-top">
        <h4>3. Ajustes</h4>
        <button v-if="!editando" type="button" class="fr-link" :disabled="!configDisponible" @click="abrirAjustes">Editar</button>
      </div>
      <ul v-if="!editando" class="fr-lista">
        <li><span>Traspaso al mes</span><b>{{ m(config.traspasoMensual) }}</b></li>
        <li><span>Otros gastos por semana</span><b>{{ m(config.otrosSemanales) }}</b></li>
        <li><span>Surtido mínimo para cobrarte</span><b>{{ m(config.metaSurtido) }}</b></li>
        <li><span>Tu cuota semanal</span><b>{{ m(config.cuotaPrestamo) }}</b></li>
        <li><span>Saldo inicial del préstamo ({{ config.prestamoDesde ?? 'sin fecha' }})</span><b>{{ m(config.prestamoInicial) }}</b></li>
      </ul>
      <form v-else class="fr-grid" @submit.prevent="guardarAjustes">
        <label>Traspaso al mes<input v-model.number="aj.traspasoMensual" type="number" inputmode="decimal" min="0" step="0.01" /></label>
        <label>Otros por semana<input v-model.number="aj.otrosSemanales" type="number" inputmode="decimal" min="0" step="0.01" /></label>
        <label>Surtido mínimo<input v-model.number="aj.metaSurtido" type="number" inputmode="decimal" min="0" step="0.01" /></label>
        <label>Cuota semanal<input v-model.number="aj.cuotaPrestamo" type="number" inputmode="decimal" min="0" step="0.01" /></label>
        <label>Saldo inicial<input v-model.number="aj.prestamoInicial" type="number" inputmode="decimal" min="0" step="0.01" /></label>
        <label>Contar desde<input v-model="aj.prestamoDesde" type="date" /></label>
        <div class="fr-acciones"><button type="submit">Guardar</button><button type="button" class="sec" @click="editando = false">Cancelar</button></div>
      </form>
    </section>
  </div>
</template>

<style scoped>
.fr { display: flex; flex-direction: column; gap: .8rem; min-width: 0; }
.fr-card { display: flex; flex-direction: column; gap: .65rem; padding: .9rem; border-radius: 14px; background: var(--color-bg-secondary); }
.fr-card h4 { margin: 0; font-size: .95rem; color: var(--color-accent); }
.fr-card h4 small { display: block; font-size: .72rem; font-weight: 400; color: var(--color-text-secondary); }
.fr-top { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: .5rem; }
.fr-seg { display: inline-flex; padding: .2rem; border-radius: 10px; background: var(--color-bg-primary); }
.fr-seg button { min-height: 2.3rem; padding: .3rem .75rem; border: none; border-radius: 8px; background: transparent; color: var(--color-text-secondary); font: inherit; font-size: .78rem; font-weight: 700; cursor: pointer; }
.fr-seg button.on { background: var(--color-accent); color: var(--color-on-brand, #fff); }
.fr label { display: flex; flex-direction: column; gap: .2rem; min-width: 0; font-size: .68rem; font-weight: 700; text-transform: uppercase; color: var(--color-text-secondary); }
.fr input { width: 100%; box-sizing: border-box; min-width: 0; min-height: 2.6rem; padding: .4rem .65rem; border: 1px solid var(--color-border); border-radius: 10px; background: var(--color-bg-primary); color: var(--color-text-primary); font: inherit; font-size: 1rem; }
.fr input:focus { outline: none; border-color: var(--color-accent); }
.fr-grande input { min-height: 3.4rem; font-size: 1.6rem; font-weight: 800; border: 2px solid var(--color-accent); text-align: center; }
.fr-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(9.5rem, 1fr)); gap: .5rem; }
.fr-nota { margin: 0; font-size: .76rem; line-height: 1.4; color: var(--color-text-secondary); }
.fr-aviso { margin: 0; padding: .55rem .75rem; border-radius: 10px; border-left: 4px solid #c99234; background: color-mix(in srgb, #c99234 12%, var(--color-bg-secondary)); font-size: .8rem; line-height: 1.4; }
.fr-res { display: flex; flex-direction: column; align-items: center; gap: .3rem; text-align: center; padding: .75rem; border-radius: 12px; background: var(--color-bg-primary); min-width: 0; }
.fr-res > span { font-size: .7rem; font-weight: 700; text-transform: uppercase; color: var(--color-text-secondary); }
.fr-res > strong { font-size: 1.5rem; overflow-wrap: anywhere; }
.fr-res small { font-size: .72rem; line-height: 1.35; color: var(--color-text-secondary); }
.fr-res.surtido > strong { font-size: 2rem; color: var(--color-success); }
.fr-res.surtido.mal > strong { color: #c99234; }
.fr-res.deuda > strong { font-size: 1.9rem; color: var(--color-accent); }
.fr-dos { display: grid; grid-template-columns: repeat(auto-fit, minmax(12rem, 1fr)); gap: .5rem; }
.fr button[type="submit"], .fr-res button, .fr-acciones button { min-height: 2.7rem; padding: .4rem .9rem; border: none; border-radius: 10px; background: var(--color-accent); color: var(--color-on-brand, #fff); font: inherit; font-weight: 800; font-size: .82rem; cursor: pointer; }
.fr-res button { width: 100%; margin-top: auto; }
.fr button:disabled { opacity: .45; cursor: not-allowed; }
.fr-acciones { grid-column: 1 / -1; display: flex; gap: .5rem; }
.fr-acciones button { flex: 1; }
.fr-acciones button.sec { background: var(--color-bg-primary); color: var(--color-text-secondary); }
.fr-link { min-height: 2.3rem; padding: .3rem .8rem; border: 1px solid var(--color-border); border-radius: 8px; background: transparent; color: var(--color-accent); font: inherit; font-size: .78rem; font-weight: 700; cursor: pointer; }
.fr-lista { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: .25rem; }
.fr-lista li { display: flex; justify-content: space-between; gap: .75rem; padding: .4rem .65rem; border-radius: 8px; background: var(--color-bg-primary); font-size: .82rem; }
.fr-lista li span { min-width: 0; overflow-wrap: anywhere; }
.fr-lista li b { white-space: nowrap; }
.fr-lista .debe { color: var(--color-error); }
.fr-lista .pago { color: var(--color-success); }
.fr-bar { width: 100%; height: .55rem; border-radius: 999px; background: var(--color-bg-secondary); overflow: hidden; }
.fr-bar i { display: block; height: 100%; background: var(--color-success); }
.fr-prestar { display: grid; grid-template-columns: repeat(auto-fit, minmax(10rem, 1fr)); gap: .5rem; }
@media (max-width: 480px) {
  .fr-seg { width: 100%; } .fr-seg button { flex: 1; }
  .fr-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
</style>

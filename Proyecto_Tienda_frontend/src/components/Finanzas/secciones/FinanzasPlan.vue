<script setup lang="ts">
import { computed, ref } from 'vue';
import CorteTabla, { type Columna } from '../../Corte/secciones/CorteTabla.vue';
import { useFinanzasPlan } from '../logica/useFinanzasPlan';
import FinanzasReparto from './FinanzasReparto.vue';
import FinanzasNomina from './FinanzasNomina.vue';
import FinanzasSurtido from './FinanzasSurtido.vue';

const props = defineProps<{
  formatoMoneda: (v: number) => string;
}>();
const emit = defineEmits<{ 'salida': [categoria: 'SUELDO' | 'PROVEEDOR' | 'RENTA' | 'OTRO']; 'mensaje': [texto: string, tipo: 'ok' | 'error'] }>();

const { cargandoPlan, errorPlan, vista, plan, usuarios, ultimaCarga, cargarPlan, guardarRenta } = useFinanzasPlan();

const NIVEL_TXT = { fuerte: '🔥 Día fuerte', normal: 'Día normal', flojo: '🧊 Día flojo' } as const;
const filasDia = computed(() => plan.value.porDia.map(d => ({
  ...d, participacionPct: d.participacion * 100,
  etiqueta: `${d.esHoy ? 'Hoy · ' : ''}${NIVEL_TXT[d.nivel]}`,
})));
const colDias: Columna[] = [
  { key: 'nombre', label: 'Día', subKey: 'etiqueta' },
  { key: 'ventas', label: 'Ventas prom.', tipo: 'moneda', tono: 'info' },
  { key: 'comprarMax', label: 'Comprar máx.', tipo: 'moneda', tono: 'info' },
  { key: 'reponer', label: 'Reponer', tipo: 'moneda', tono: 'costo' },
  { key: 'guardar', label: 'Guardar', tipo: 'moneda' },
  { key: 'libre', label: 'Libre', tipo: 'moneda', tono: 'ok' },
  { key: 'participacionPct', label: '% semana', tipo: 'pct' },
];
const colCategorias: Columna[] = [
  { key: 'categoria', label: 'Salidas por categoría' },
  { key: 'semana', label: 'Esta semana', tipo: 'moneda', tono: 'costo' },
  { key: 'mes', label: 'Este mes', tipo: 'moneda', tono: 'costo' },
];
const categoriasConIcono = computed(() => plan.value.categorias.map(c => ({ ...c, categoria: `${c.icono} ${c.categoria}` })));
const piesCategorias = computed(() => ({
  categoria: 'Total salidas',
  semana: plan.value.categorias.reduce((s, c) => s + c.semana, 0),
  mes: plan.value.categorias.reduce((s, c) => s + c.mes, 0),
}));

const falta = computed(() => Math.max(0, plan.value.boveda.colchon - plan.value.boveda.saldo));
const sobra = computed(() => Math.max(0, plan.value.boveda.saldo - plan.value.boveda.colchon));
const colchonSolo = computed(() => Math.max(0, plan.value.boveda.colchon - plan.value.boveda.apartadoFijos));
const pctCobertura = computed(() => Math.max(0, Math.min(100, plan.value.boveda.cobertura)));
const pctSurtido = computed(() => Math.max(0, Math.min(100, plan.value.boveda.pctSurtido)));
const clasePctSurtido = computed(() => (plan.value.boveda.pctSurtido > 100 ? 'rojo' : plan.value.boveda.pctSurtido > 80 ? 'ambar' : 'verde'));
const claseCobertura = computed(() => (plan.value.boveda.cobertura < 60 ? 'rojo' : plan.value.boveda.cobertura < 100 ? 'ambar' : 'verde'));

// --- renta editable ---
const editandoRenta = ref(false);
const rentaTxt = ref('');
function abrirRenta() { rentaTxt.value = String(plan.value.fijos.renta || ''); editandoRenta.value = true; }
async function confirmarRenta() {
  const v = Number(rentaTxt.value);
  if (!Number.isFinite(v) || v < 0) return;
  if (await guardarRenta(v)) { editandoRenta.value = false; emit('mensaje', 'Renta actualizada.', 'ok'); }
  else emit('mensaje', 'No se pudo guardar la renta.', 'error');
}

const horaCarga = computed(() => ultimaCarga.value?.toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' }) ?? '');
const m = props.formatoMoneda;
</script>

<template>
  <section class="fp">
    <div class="fp-top">
      <div class="fp-seg" role="tablist" aria-label="Vista del plan">
        <button type="button" role="tab" :aria-selected="vista === 'diario'" :class="{ on: vista === 'diario' }" @click="vista = 'diario'">📅 Diario</button>
        <button type="button" role="tab" :aria-selected="vista === 'semanal'" :class="{ on: vista === 'semanal' }" @click="vista = 'semanal'">🗓️ Semanal</button>
        <button type="button" role="tab" :aria-selected="vista === 'reparto'" :class="{ on: vista === 'reparto' }" @click="vista = 'reparto'">💵 Reparto</button>
      </div>
      <button type="button" class="fp-refresh" :disabled="cargandoPlan" @click="cargarPlan">
        {{ cargandoPlan ? 'Calculando…' : '↻ Actualizar' }}<small v-if="horaCarga && !cargandoPlan"> · {{ horaCarga }}</small>
      </button>
    </div>

    <p v-if="errorPlan" class="fp-alerta danger">❌ {{ errorPlan }}</p>

    <ul class="fp-alertas" v-if="vista !== 'reparto' && plan.alertas.length">
      <li v-for="(a, i) in plan.alertas" :key="i" class="fp-alerta" :class="a.nivel">
        <span class="fp-alerta-ico">{{ a.nivel === 'danger' ? '🚨' : a.nivel === 'warn' ? '⚠️' : a.nivel === 'ok' ? '✅' : '💡' }}</span>{{ a.texto }}
      </li>
    </ul>


    <!-- ¿cuánto puedo gastar? -->
    <section v-if="vista !== 'reparto'" class="fp-dinero" :class="falta > 0 ? 'falta' : 'bien'">
      <header>
        <span class="fp-veredicto-ico">{{ falta > 0 ? '⚠️' : '✅' }}</span>
        <div>
          <h3 v-if="falta > 0">Te faltan {{ m(falta) }} para tu mínimo</h3>
          <h3 v-else>Vas bien: te sobran {{ m(sobra) }} arriba del mínimo</h3>
          <p>{{ falta > 0 ? 'No es una deuda ni es lo que tienes que surtir: es dinero que conviene juntar antes de volver a comprar.' : 'Lo que sobra arriba del mínimo es lo que puedes usar para comprar.' }}</p>
        </div>
      </header>

      <ul class="fp-cuenta">
        <li class="fuerte"><span>💰 Tienes en la bóveda</span><b>{{ m(plan.boveda.saldo) }}</b></li>
        <li class="fuerte"><span>🔒 Mínimo que debes dejar guardado</span><b>{{ m(plan.boveda.colchon) }}</b></li>
        <li class="sub"><span>👷 Sueldos de la semana pasada sin pagar<small>Es dinero que ya debes a tus empleados.</small></span><b>{{ m(plan.boveda.apartadoFijos) }}</b></li>
        <li class="sub"><span>🛡️ Colchón de seguridad<small>{{ plan.boveda.peorCaida > 0 ? 'Lo más que ha bajado tu dinero en una semana antes de que entren las ventas fuertes.' : 'Lo que cuesta surtir un día fuerte.' }}</small></span><b>{{ m(colchonSolo) }}</b></li>
        <li class="resultado"><span>{{ falta > 0 ? 'Te falta' : 'Te sobra' }}</span><b>{{ m(falta > 0 ? falta : sobra) }}</b></li>
      </ul>
      <div class="fp-bar grande" :class="claseCobertura" role="img" :aria-label="`Tienes ${Math.round(plan.boveda.cobertura)}% del mínimo`"><i :style="{ width: pctCobertura + '%' }"></i></div>
      <p class="fp-nota">Tienes el {{ Math.round(plan.boveda.cobertura) }}% de tu mínimo.</p>

      <div class="fp-hoycompra" :class="{ cero: plan.compra.puedeHoy <= 0 }">
        <span>🛒 Hoy puedes comprar a proveedores</span>
        <strong>{{ m(plan.compra.puedeHoy) }}</strong>
        <small v-if="plan.compra.puedeHoy <= 0 && falta > 0">Hoy no compres, o solo lo urgente. Lo que vendas primero completa tu mínimo.</small>
        <small v-else-if="plan.compra.puedeHoy <= 0">Ya usaste el presupuesto de surtido de la semana ({{ m(plan.compra.techoSemana) }}).</small>
        <small v-else-if="plan.compra.limitadoPorSaldo">Menos que el tope del día ({{ m(plan.compra.techoHoy) }}) para no tocar el mínimo.</small>
        <small v-else>Es el tope de hoy. Llevas {{ m(plan.boveda.comprasSemana) }} de {{ m(plan.compra.techoSemana) }} en la semana.</small>
      </div>
    </section>

    <FinanzasNomina :formato-moneda="m" @mensaje="(t: string, tipo: 'ok' | 'error') => emit('mensaje', t, tipo)" />

    <!-- ===== DIARIO ===== -->
    <template v-if="vista === 'diario'">
      <article class="fp-hoy" :class="plan.hoy.nivel">
        <header>
          <h3>Hoy · {{ plan.hoy.nombre }}</h3>
          <span class="fp-nivel">{{ NIVEL_TXT[plan.hoy.nivel] }}</span>
        </header>
        <div class="fp-guardar">
          <span>Guarda hoy</span>
          <strong>{{ m(plan.hoy.guardar) }}</strong>
          <small>para sueldos, renta, traspaso y otros, sin tocarlo para surtir</small>
        </div>
        <div class="fp-mini">
          <div><span>Ventas esperadas</span><strong>{{ m(plan.hoy.ventas) }}</strong></div>
          <div><span>Reponer surtido</span><strong>{{ m(plan.hoy.reponer) }}</strong></div>
          <div><span>Ganancia libre</span><strong :class="plan.hoy.libre >= 0 ? 'pos' : 'neg'">{{ m(plan.hoy.libre) }}</strong></div>
        </div>
      </article>

      <FinanzasSurtido :formato-moneda="m" @mensaje="(t: string, tipo: 'ok' | 'error') => emit('mensaje', t, tipo)" />

      <h4 class="fp-h">Cómo se reparte la semana</h4>
      <p class="fp-nota">Promedio de las últimas {{ plan.semana.semanasObservadas || 0 }} semanas. Los días fuertes aportan más, así que guardan una parte mayor de los fijos y repones más surtido.</p>
      <CorteTabla :columnas="colDias" :filas="filasDia" :formato-moneda="m" max-alto-desktop="none" />
    </template>

    <!-- ===== REPARTO ===== -->
    <FinanzasReparto v-else-if="vista === 'reparto'" :formato-moneda="m" @mensaje="(t: string, tipo: 'ok' | 'error') => emit('mensaje', t, tipo)" />

    <!-- ===== SEMANAL ===== -->
    <template v-else>
      <div class="fp-kpis fp-kpis-3">
        <div class="fp-kpi"><span>Ventas por semana (prom.)</span><strong>{{ m(plan.semana.ventas) }}</strong></div>
        <div class="fp-kpi"><span>Ganancia bruta</span><strong class="pos">{{ m(plan.semana.ganancia) }}</strong><small>Margen {{ plan.semana.margen.toFixed(1) }}%</small></div>
        <div class="fp-kpi"><span>Sueldos por semana</span><strong>{{ m(plan.fijos.sueldoSemanal) }}</strong></div>
        <div class="fp-kpi"><span>Renta por semana</span><strong>{{ m(plan.fijos.rentaDiaria * 7) }}</strong><small>{{ m(plan.fijos.renta) }} al mes</small></div>
        <div class="fp-kpi"><span>Traspaso por semana</span><strong>{{ m(plan.fijos.traspaso / 4) }}</strong><small>{{ m(plan.fijos.traspaso) }} al mes</small></div>
        <div class="fp-kpi"><span>Otros gastos por semana</span><strong>{{ m(plan.fijos.otros) }}</strong></div>
        <div class="fp-kpi" :class="plan.semana.utilidadNeta >= 0 ? 'pos' : 'neg'"><span>Utilidad neta semanal</span><strong>{{ m(plan.semana.utilidadNeta) }}</strong></div>
        <div class="fp-kpi"><span>Punto de equilibrio</span><strong>{{ m(plan.semana.equilibrioDiario) }}/día</strong><small>Ventas mínimas diarias para cubrir sueldos y renta</small></div>
      </div>

      <div class="fp-presupuesto">
        <div class="fp-pres-top">
          <h4 class="fp-h">Presupuesto de surtido de la semana</h4>
          <strong>{{ m(plan.boveda.comprasSemana) }} <small>de {{ m(plan.boveda.presupuestoSurtido) }}</small></strong>
        </div>
        <div class="fp-bar grande" :class="clasePctSurtido"><i :style="{ width: pctSurtido + '%' }"></i></div>
        <p class="fp-nota">
          Es lo que cuesta reponer lo que normalmente vendes en una semana. Quedan
          <strong :class="plan.boveda.restanteSurtido >= 0 ? 'pos' : 'neg'">{{ m(plan.boveda.restanteSurtido) }}</strong>
          para compras a proveedores ({{ Math.round(plan.boveda.pctSurtido) }}% usado).
        </p>
      </div>

      <CorteTabla :columnas="colCategorias" :filas="categoriasConIcono" :pie="piesCategorias" :formato-moneda="m" />

      <h4 class="fp-h">Sueldos y renta que se están considerando</h4>
      <div class="fp-fijos">
        <div class="fp-fijo">
          <div><strong>🏠 Renta mensual</strong>
            <template v-if="!editandoRenta"><span>{{ m(plan.fijos.renta) }}</span></template>
            <form v-else class="fp-renta-form" @submit.prevent="confirmarRenta">
              <input v-model="rentaTxt" type="number" inputmode="decimal" min="0" step="0.01" aria-label="Renta mensual" />
              <button type="submit">Guardar</button><button type="button" class="sec" @click="editandoRenta = false">✕</button>
            </form>
          </div>
          <button v-if="!editandoRenta" type="button" class="fp-link" @click="abrirRenta">Editar</button>
        </div>
        <div class="fp-fijo" v-for="u in usuarios" :key="u.idUsuario">
          <div><strong>👷 {{ u.nombre }}</strong><span>{{ m(u.sueldoSemanal) }} / semana<template v-if="u.porAsistencia"> · {{ Math.round(u.horas4Sem) }} h en 4 semanas</template><template v-else> · según configuración</template></span></div>
          <button type="button" class="fp-link" @click="emit('salida', 'SUELDO')">Pagar</button>
        </div>
        <p v-if="!usuarios.length" class="fp-nota">Ningún usuario tiene sueldo por hora configurado (módulo Usuarios).</p>
      </div>
    </template>

    <div class="fp-atajos">
      <button type="button" @click="emit('salida', 'SUELDO')">👷 Pagar sueldo</button>
      <button type="button" @click="emit('salida', 'PROVEEDOR')">🚚 Pago a proveedor</button>
      <button type="button" @click="emit('salida', 'RENTA')">🏠 Pagar renta</button>
    </div>
  </section>
</template>

<style scoped>
.fp { display: flex; flex-direction: column; gap: .9rem; min-width: 0; }
.fp-top { display: flex; flex-wrap: wrap; gap: .6rem; align-items: center; justify-content: space-between; }
.fp-seg { display: inline-flex; padding: .2rem; border-radius: 12px; background: var(--color-bg-secondary); }
.fp-seg button { min-height: 2.4rem; padding: .35rem 1rem; border: none; border-radius: 10px; background: transparent; color: var(--color-text-secondary); font: inherit; font-weight: 700; font-size: .85rem; cursor: pointer; }
.fp-seg button.on { background: var(--color-accent); color: var(--color-on-brand, #fff); }
.fp-refresh { min-height: 2.4rem; padding: .35rem .9rem; border: 1px solid var(--color-border); border-radius: 10px; background: var(--color-bg-secondary); color: var(--color-text-primary); font: inherit; font-size: .8rem; font-weight: 600; cursor: pointer; }
.fp-refresh small { color: var(--color-text-secondary); font-weight: 400; }

.fp-alertas { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: .4rem; }
.fp-alerta { display: flex; gap: .55rem; align-items: flex-start; margin: 0; padding: .6rem .8rem; border-radius: 10px; font-size: .82rem; line-height: 1.4; background: var(--color-bg-secondary); border-left: 4px solid var(--color-border); }
.fp-alerta.danger { border-left-color: var(--color-error); background: color-mix(in srgb, var(--color-error) 10%, var(--color-bg-secondary)); }
.fp-alerta.warn { border-left-color: #c99234; background: color-mix(in srgb, #c99234 10%, var(--color-bg-secondary)); }
.fp-alerta.ok { border-left-color: var(--color-success); background: color-mix(in srgb, var(--color-success) 9%, var(--color-bg-secondary)); }
.fp-alerta.info { border-left-color: var(--color-accent); }
.fp-alerta-ico { flex-shrink: 0; }

.fp-kpis { display: grid; grid-template-columns: repeat(auto-fit, minmax(11.5rem, 1fr)); gap: .6rem; }
.fp-kpis-3 { grid-template-columns: repeat(auto-fit, minmax(10.5rem, 1fr)); }
.fp-kpi { display: flex; flex-direction: column; gap: .2rem; min-width: 0; padding: .75rem .85rem; border-radius: 14px; background: var(--color-bg-secondary); box-shadow: 3px 3px 8px rgba(0,0,0,.1); }
.fp-kpi > span { font-size: .68rem; font-weight: 700; text-transform: uppercase; letter-spacing: .03em; color: var(--color-text-secondary); }
.fp-kpi > strong { font-size: 1.3rem; overflow-wrap: anywhere; }
.fp-kpi small { font-size: .68rem; color: var(--color-text-secondary); line-height: 1.3; }
.fp-kpi.pos > strong, .pos { color: var(--color-success); }
.fp-kpi.neg > strong, .neg { color: var(--color-error); }

.fp-dinero { display: flex; flex-direction: column; gap: .7rem; padding: .95rem; border-radius: 16px; background: var(--color-bg-secondary); border: 2px solid var(--color-success); min-width: 0; }
.fp-dinero.falta { border-color: #c99234; }
.fp-dinero header { display: flex; gap: .7rem; align-items: flex-start; }
.fp-veredicto-ico { font-size: 1.6rem; line-height: 1.2; }
.fp-dinero h3 { margin: 0; font-size: 1.15rem; line-height: 1.3; color: var(--color-success); }
.fp-dinero.falta h3 { color: #c99234; }
.fp-dinero header p { margin: .25rem 0 0; font-size: .8rem; line-height: 1.4; color: var(--color-text-secondary); }
.fp-cuenta { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: .3rem; }
.fp-cuenta li { display: flex; justify-content: space-between; align-items: center; gap: .75rem; padding: .5rem .7rem; border-radius: 10px; background: var(--color-bg-primary); font-size: .85rem; }
.fp-cuenta li span { min-width: 0; }
.fp-cuenta li b { white-space: nowrap; font-size: 1rem; }
.fp-cuenta li.fuerte { font-weight: 700; }
.fp-cuenta li.fuerte b { font-size: 1.15rem; }
.fp-cuenta li.sub { margin-left: 1.1rem; background: transparent; border-left: 3px solid var(--color-border); border-radius: 0; }
.fp-cuenta small { display: block; font-size: .7rem; line-height: 1.35; color: var(--color-text-secondary); }
.fp-cuenta li.resultado { font-weight: 800; border-top: 2px solid var(--color-border); }
.fp-cuenta li.resultado b { font-size: 1.25rem; color: var(--color-success); }
.fp-dinero.falta .fp-cuenta li.resultado b { color: #c99234; }
.fp-hoycompra { display: flex; flex-direction: column; align-items: center; text-align: center; gap: .15rem; padding: .75rem; border-radius: 12px; background: color-mix(in srgb, var(--color-success) 12%, var(--color-bg-primary)); }
.fp-hoycompra.cero { background: color-mix(in srgb, #c99234 14%, var(--color-bg-primary)); }
.fp-hoycompra span { font-size: .74rem; font-weight: 700; text-transform: uppercase; color: var(--color-text-secondary); }
.fp-hoycompra strong { font-size: 2rem; color: var(--color-success); }
.fp-hoycompra.cero strong { color: #c99234; }
.fp-hoycompra small { font-size: .76rem; line-height: 1.4; color: var(--color-text-secondary); }
.fp-bar { height: .5rem; border-radius: 999px; background: var(--color-bg-primary); overflow: hidden; margin: .25rem 0; }
.fp-bar.grande { height: .8rem; }
.fp-bar i { display: block; height: 100%; border-radius: inherit; transition: width .3s; background: var(--color-success); }
.fp-bar.ambar i { background: #c99234; } .fp-bar.rojo i { background: var(--color-error); }

.fp-hoy { display: flex; flex-direction: column; gap: .8rem; padding: 1rem; border-radius: 16px; background: linear-gradient(145deg, var(--color-bg-panel), var(--color-bg-secondary)); border: 1px solid var(--color-border); }
.fp-hoy.fuerte { border-color: var(--color-success); }
.fp-hoy.flojo { border-color: #c99234; }
.fp-hoy header { display: flex; justify-content: space-between; align-items: center; gap: .5rem; flex-wrap: wrap; }
.fp-hoy h3 { margin: 0; font-size: 1.05rem; color: var(--color-accent); }
.fp-nivel { padding: .15rem .6rem; border-radius: 999px; background: var(--color-bg-primary); font-size: .72rem; font-weight: 700; }
.fp-guardar { display: flex; flex-direction: column; align-items: center; text-align: center; padding: .8rem; border-radius: 12px; background: color-mix(in srgb, var(--color-accent) 10%, var(--color-bg-primary)); }
.fp-guardar span { font-size: .75rem; font-weight: 700; text-transform: uppercase; color: var(--color-text-secondary); }
.fp-guardar strong { font-size: 2rem; color: var(--color-accent); }
.fp-guardar small { font-size: .72rem; color: var(--color-text-secondary); }
.fp-mini { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: .5rem; }
.fp-mini > div { display: flex; flex-direction: column; gap: .15rem; padding: .5rem .6rem; border-radius: 10px; background: var(--color-bg-primary); min-width: 0; }
.fp-mini span { font-size: .64rem; font-weight: 700; text-transform: uppercase; color: var(--color-text-secondary); }
.fp-mini strong { font-size: 1rem; overflow-wrap: anywhere; }

.fp-h { margin: .4rem 0 0; font-size: .95rem; color: var(--color-text-primary); }
.fp-nota { margin: 0; font-size: .78rem; line-height: 1.45; color: var(--color-text-secondary); }
.fp-presupuesto { padding: .85rem; border-radius: 14px; background: var(--color-bg-secondary); }
.fp-pres-top { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: baseline; gap: .4rem; }
.fp-pres-top small { font-weight: 400; color: var(--color-text-secondary); }

.fp-fijos { display: flex; flex-direction: column; gap: .4rem; }
.fp-fijo { display: flex; justify-content: space-between; align-items: center; gap: .6rem; padding: .6rem .8rem; border-radius: 10px; background: var(--color-bg-secondary); }
.fp-fijo > div { display: flex; flex-direction: column; gap: .1rem; min-width: 0; }
.fp-fijo span { font-size: .8rem; color: var(--color-text-secondary); }
.fp-link { min-height: 2.25rem; padding: .3rem .8rem; border: 1px solid var(--color-border); border-radius: 8px; background: transparent; color: var(--color-accent); font: inherit; font-size: .78rem; font-weight: 700; cursor: pointer; flex-shrink: 0; }
.fp-renta-form { display: flex; flex-wrap: wrap; gap: .35rem; align-items: center; }
.fp-renta-form input { width: 8rem; max-width: 100%; min-height: 2.25rem; padding: .3rem .5rem; border: 1px solid var(--color-border); border-radius: 8px; background: var(--color-bg-primary); color: var(--color-text-primary); font: inherit; }
.fp-renta-form button { min-height: 2.25rem; padding: .3rem .7rem; border: none; border-radius: 8px; background: var(--color-accent); color: var(--color-on-brand, #fff); font: inherit; font-weight: 700; font-size: .78rem; cursor: pointer; }
.fp-renta-form button.sec { background: var(--color-bg-primary); color: var(--color-text-secondary); }

.fp-atajos { display: grid; grid-template-columns: repeat(auto-fit, minmax(10rem, 1fr)); gap: .5rem; }
.fp-atajos button { min-height: 2.9rem; padding: .5rem .8rem; border: 1px solid var(--color-border); border-radius: 12px; background: var(--color-bg-secondary); color: var(--color-text-primary); font: inherit; font-weight: 700; font-size: .85rem; cursor: pointer; }
.fp-atajos button:hover { border-color: var(--color-accent); color: var(--color-accent); }

@media (max-width: 480px) {
  .fp-seg { width: 100%; } .fp-seg button { flex: 1; }
  .fp-refresh { width: 100%; }
  .fp-guardar strong { font-size: 1.7rem; }
  .fp-mini { grid-template-columns: 1fr; }
  .fp-kpi > strong { font-size: 1.15rem; }
}
</style>

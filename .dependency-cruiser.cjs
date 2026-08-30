/**
 * Las tres reglas del README 3, convertidas en error de CI.
 *
 * Una regla que depende de que alguien la note en una revision se viola en la
 * tercera semana. Estas no: rompen el build.
 */
const FEATURES = '^apps/kiosk/src/features/([^/]+)/';

module.exports = {
  forbidden: [
    {
      name: 'sin-ciclos',
      severity: 'error',
      comment:
        'Un ciclo entre modulos es lo que produjo el problema que app/uploadHandlers.ts ' +
        'existe para evitar: la cola necesitaria a ordenes y ordenes a la cola.',
      from: {},
      to: { circular: true }
    },
    {
      name: 'feature-no-importa-feature',
      severity: 'error',
      comment:
        'Regla 1 del README 3. Lo que dos rebanadas necesitan sube a @agk/core, ' +
        'shared/ui o el shell. Es la condicion del reparto entre tres del README 9.',
      from: { path: FEATURES },
      to: { path: '^apps/kiosk/src/features/(?!$1/)[^/]+/' }
    },
    {
      name: 'feature-solo-por-su-index',
      severity: 'error',
      comment:
        'Regla 3 del README 3. El barrel es el contrato publico de la rebanada; ' +
        'lo que no esta ahi no existe para afuera.',
      from: { pathNot: FEATURES },
      to: {
        path: '^apps/kiosk/src/features/[^/]+/.+',
        pathNot: '^apps/kiosk/src/features/[^/]+/index[.]ts$'
      }
    },
    {
      name: 'core-es-puro',
      severity: 'error',
      comment:
        '@agk/core no sabe de React, de Electron, de Supabase ni del motor de sync. ' +
        'Es lo que lo hace testeable con una funcion y un expect (README 4).',
      from: { path: '^packages/core/' },
      to: {
        // zod y date-fns SI puede usarlos: son librerias puras (README 2).
        // Lo prohibido es cualquier cosa con entorno propio.
        path:
          '^(node_modules/)?(react|react-dom|electron|better-sqlite3|@supabase/|@powersync/)'
      }
    },
    {
      name: 'ui-glass-no-sabe-de-negocio',
      severity: 'error',
      comment:
        'El kit no sabe que es una orden. Si necesita saberlo, el componente ' +
        'pertenece a features/*/components o a shared/ui (README 3).',
      from: { path: '^packages/ui-glass/' },
      to: { path: '^(apps/kiosk/src/features/|packages/core/)' }
    },
    {
      name: 'shared-no-importa-features',
      severity: 'error',
      comment:
        'shared/ es de donde bajan las cosas, no adonde suben las dependencias. ' +
        'Si shared necesita una feature, la direccion esta al reves.',
      from: { path: '^apps/kiosk/src/shared/' },
      to: { path: '^apps/kiosk/src/features/' }
    }
  ],
  options: {
    doNotFollow: { path: 'node_modules' },
    tsPreCompilationDeps: true,
    tsConfig: { fileName: 'tsconfig.base.json' },
    exclude: { path: '([.]test[.]ts$|/dist/)' }
  }
};

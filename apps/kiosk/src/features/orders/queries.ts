// Interior de la rebanada. NADIE de afuera importa este archivo:
// se importa por el index.ts, que es el contrato publico (README 3, regla 3).
export type OrderRow = { id: string; deviceId: string; seq: number };

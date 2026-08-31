-- ============================================================================
-- SE TIRAN LAS TABLAS DEL SPIKE.
--
-- SPIKE.md lo manda desde que se escribio: "todo lo que lleva prefijo spike_
-- en la base es desechable y se tira antes de F1". Los cinco criterios estan
-- cumplidos, F2 quedo desbloqueada, y la evidencia —los numeros y los
-- tropiezos— vive en el documento, no en estas cinco tablas.
--
-- El DDL se rescato antes en spike/powersync/tablas.sql. Hacia falta: ningun
-- script de spike/powersync/ creaba estas tablas, se hicieron a mano en F0, asi
-- que borrarlas sin guardar el DDL habria hecho imposible reproducir un
-- criterio si algun dia hiciera falta.
-- ============================================================================

drop table if exists public.spike_order_payments cascade;
drop table if exists public.spike_order_items cascade;
drop table if exists public.spike_orders cascade;
drop table if exists public.spike_products cascade;
drop table if exists public.spike_categories cascade;

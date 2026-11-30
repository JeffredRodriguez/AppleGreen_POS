create policy fotos_lee_bucket_products on storage.objects
  for select to authenticated
  using (bucket_id = 'products' and public.es_empleado());

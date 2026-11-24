alter table public.patient_invoices
  add column is_chart_batch boolean not null default false;

create unique index patient_invoices_legacy_patient_day_unique
  on public.patient_invoices (patient_id, invoice_date)
  where not is_chart_batch;

alter table public.patient_invoices
  drop constraint patient_invoices_patient_day_unique;

-- Preserve the installed RPC bodies and grants while changing invoice routing.
do $migration$
declare
  v_signature text;
  v_function regprocedure;
  v_original text;
  v_updated text;
  v_old text;
begin
  v_function := 'public.add_chart_findings_to_patient_invoice(uuid,uuid[],date)'::regprocedure;
  v_original := pg_get_functiondef(v_function);

  v_old := $old$  select chart_state
    into v_chart$old$;
  if strpos(v_original, v_old) = 0 then
    raise exception 'Unexpected chart invoice patient lookup';
  end if;
  v_updated := replace(v_original, v_old, $new$  -- Serialize chart invoice submissions for the same patient.
  perform pg_advisory_xact_lock(hashtextextended('chart_invoice:' || p_patient_id::text, 0));

  select chart_state
    into v_chart$new$);

  v_old := $old$    if v_invoice_id is null then
      insert into public.patient_invoices (patient_id, invoice_date, created_by)
      values (p_patient_id, coalesce(p_invoice_date, current_date), auth.uid())
      on conflict (patient_id, invoice_date)
      do update set updated_at = now()
      returning id into v_invoice_id;
    end if;$old$;
  if strpos(v_updated, v_old) = 0 then
    raise exception 'Unexpected chart invoice insert';
  end if;
  v_updated := replace(v_updated, v_old, $new$    if exists (select 1 from public.patient_invoice_items where finding_id = v_finding_id) then
      continue;
    end if;

    if v_invoice_id is null then
      insert into public.patient_invoices (patient_id, invoice_date, created_by, is_chart_batch)
      values (p_patient_id, coalesce(p_invoice_date, current_date), auth.uid(), true)
      returning id into v_invoice_id;
    end if;$new$);

  v_old := $old$  return query
  select v_invoice_id, v_added_count, v_total_amount;$old$;
  if strpos(v_updated, v_old) = 0 then
    raise exception 'Unexpected chart invoice result';
  end if;
  execute replace(v_updated, v_old, $new$  -- A different billing workflow can still win the finding uniqueness check.
  if v_invoice_id is not null and v_added_count = 0 then
    delete from public.patient_invoices where id = v_invoice_id;
    v_invoice_id := null;
  end if;

  return query
  select v_invoice_id, v_added_count, v_total_amount;$new$);

  foreach v_signature in array array[
    'public.add_diagnosis_fee_to_patient_invoice(uuid,numeric)',
    'public.add_operation_to_patient_invoice(uuid,uuid,text,text[],date)',
    'private.import_dentolize_patient_procedures()'
  ] loop
    v_function := to_regprocedure(v_signature);
    if v_function is null then
      continue;
    end if;
    v_original := pg_get_functiondef(v_function);
    v_old := 'on conflict (patient_id, invoice_date)';
    if strpos(v_original, v_old) = 0 then
      raise exception 'Unexpected daily invoice insert in %', v_signature;
    end if;
    v_updated := replace(v_original, v_old, v_old || ' where not is_chart_batch');
    if v_signature = 'private.import_dentolize_patient_procedures()' then
      v_old := 'and invoice.invoice_date = stage.invoice_date';
      if strpos(v_updated, v_old) = 0 then
        raise exception 'Unexpected daily invoice lookup in %', v_signature;
      end if;
      v_updated := replace(v_updated, v_old, v_old || ' and not invoice.is_chart_batch');
    end if;
    execute v_updated;
  end loop;

  v_function := to_regprocedure('public.merge_patients(uuid,uuid,jsonb,bigint[],text)');
  if v_function is not null then
    v_original := pg_get_functiondef(v_function);
    v_old := 'and invoice.invoice_date = v_source_invoice.invoice_date';
    if strpos(v_original, v_old) = 0 or strpos(v_original, 'select invoice.id, invoice.invoice_date') = 0 then
      raise exception 'Unexpected patient merge invoice lookup';
    end if;
    v_updated := replace(v_original, 'select invoice.id, invoice.invoice_date',
      'select invoice.id, invoice.invoice_date, invoice.is_chart_batch');
    execute replace(v_updated, v_old, v_old || E'\n       and not invoice.is_chart_batch\n       and not v_source_invoice.is_chart_batch');
  end if;
end;
$migration$;

begin;
select public.put_print_transfer('af000000-0000-4000-8000-000000000001', repeat('Z', 44));
select public.put_print_transfer('af000000-0000-4000-8000-000000000002', repeat('Z', 44));
update wms_private.print_transfers set expires_at = now() - interval '1 second'
where id = 'af000000-0000-4000-8000-000000000002';

set local role authenticated;
do $$
begin
  begin
    perform public.take_print_transfer('af000000-0000-4000-8000-000000000001');
    raise exception 'Browser must not read the relay directly';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.put_print_transfer('af000000-0000-4000-8000-000000000003', repeat('Z', 44));
    raise exception 'Browser must not write the relay directly';
  exception when insufficient_privilege then null;
  end;
end;
$$;
reset role;
set local role service_role;
do $$
begin
  if public.take_print_transfer('af000000-0000-4000-8000-000000000001') is distinct from repeat('Z', 44)
    or public.take_print_transfer('af000000-0000-4000-8000-000000000001') is not null
    or public.take_print_transfer('af000000-0000-4000-8000-000000000002') is not null then
    raise exception 'Print transfers must be single-use and expire';
  end if;
end;
$$;
rollback;

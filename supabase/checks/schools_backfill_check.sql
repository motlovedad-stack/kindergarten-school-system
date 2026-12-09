-- After applying 20261209000000_schools.sql: every count in "rows_without_school" must be 0,
-- and "rows_in_school_1" must equal the table's total row count.
select t.table_name,
       (xpath('/row/total/text()', query_to_xml(format('select count(*) as total from public.%I', t.table_name), false, true, '')))[1]::text::bigint as total_rows,
       (xpath('/row/n/text()', query_to_xml(format('select count(*) as n from public.%I where school_id is null', t.table_name), false, true, '')))[1]::text::bigint as rows_without_school,
       (xpath('/row/n/text()', query_to_xml(format('select count(*) as n from public.%I where school_id = %L', t.table_name, 'SCH-1'), false, true, '')))[1]::text::bigint as rows_in_school_1
from (values ('users'), ('staff'), ('attendance'), ('attendance_audit_log'), ('admin_audit_log'), ('students'),
             ('classes'), ('student_attendance'), ('invoices'), ('school_settings'), ('payroll_summary')) as t(table_name)
order by 1;

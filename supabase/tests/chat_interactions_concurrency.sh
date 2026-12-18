#!/usr/bin/env bash
set -euo pipefail

export PGPASSWORD="${PGPASSWORD:-postgres}"
PSQL=(psql -h localhost -U postgres -d facturapp_test -v ON_ERROR_STOP=1 -At)

"${PSQL[@]}" -c "
  insert into public.emisores (id, cuit, razon_social, punto_venta, condicion_iva)
  values ('44444444-4444-4444-8444-444444444444', '27222222220', 'Concurrencia test', 1, 'Monotributista');
  insert into public.conversaciones (id, emisor_id, telefono, canal, estado)
  values ('55555555-5555-4555-8555-555555555555',
          '44444444-4444-4444-8444-444444444444',
          'web:concurrency-test', 'web', 'abierta');
"

first_output="$(mktemp)"
trap 'rm -f "$first_output"' EXIT

# Session A owns the conversation row lock while claiming the first interaction.
"${PSQL[@]}" >"$first_output" <<'SQL' &
begin;
select public.claim_chat_interaction(
  '55555555-5555-4555-8555-555555555555',
  '44444444-4444-4444-8444-444444444444',
  'aaaaaaaa-0000-4000-8000-000000000010',
  repeat('a', 64),
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
);
select pg_sleep(2);
commit;
SQL
first_pid=$!

# Session B starts while A is holding the lock and must serialize behind it.
sleep 0.25
same_key_result="$("${PSQL[@]}" -c "select public.claim_chat_interaction(
  '55555555-5555-4555-8555-555555555555',
  '44444444-4444-4444-8444-444444444444',
  'aaaaaaaa-0000-4000-8000-000000000010',
  repeat('a', 64),
  'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
);")"
different_key_result="$("${PSQL[@]}" -c "select public.claim_chat_interaction(
  '55555555-5555-4555-8555-555555555555',
  '44444444-4444-4444-8444-444444444444',
  'aaaaaaaa-0000-4000-8000-000000000011',
  repeat('b', 64),
  'cccccccc-cccc-4ccc-8ccc-cccccccccccc'
);")"
wait "$first_pid"

grep -q '"status": "claimed"' "$first_output"
grep -q '"status": "processing"' <<<"$same_key_result"
grep -q '"status": "busy"' <<<"$different_key_result"

echo "Concurrent idempotency checks passed: same key=processing, distinct key=busy."

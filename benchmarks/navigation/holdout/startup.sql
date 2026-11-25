SELECT
  ts,
  EXTRACT_ARG(arg_set_id, 'debug.phase') AS phase,
  EXTRACT_ARG(arg_set_id, 'debug.press') AS press,
  EXTRACT_ARG(arg_set_id, 'debug.key') AS key,
  EXTRACT_ARG(arg_set_id, 'debug.inputPhase') AS input_phase,
  EXTRACT_ARG(arg_set_id, 'debug.id') AS target,
  EXTRACT_ARG(arg_set_id, 'debug.origin') AS origin,
  EXTRACT_ARG(arg_set_id, 'debug.generation') AS generation
FROM slice
WHERE name = 'rnr.holdout.start'
ORDER BY ts;

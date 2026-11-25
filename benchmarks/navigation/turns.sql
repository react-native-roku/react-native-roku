SELECT slice.ts, slice.name, key, display_value
FROM slice JOIN args USING (arg_set_id)
WHERE slice.name IN ('rnr.shelf.turn', 'rnr.shelf.delivery')
ORDER BY slice.ts, key;

# Indexing & Constraints

From model Meta / field options (not a live `pg_indexes` dump — **schema as declared in Django**).

## Observed patterns

- UUID primary keys on `BaseModel` descendants.
- Soft-delete flag `is_deleted` often `db_index=True`.
- Status / type fields commonly indexed via `db_index=True` on business documents (see inventory for per-model detail).
- Unique constraints: inventory extract found **no** `unique_together` and **no** explicit `UniqueConstraint` Meta on those model modules; uniqueness for codes is often enforced in services/sequences (**verify** per model `unique=` on CharFields in inventory).

## Soft delete

`SoftDeleteManager` filters `is_deleted=False` by default; `all_objects` bypasses.

## Not verified here

- Actual PostgreSQL index bloat / EXPLAIN plans
- Migration-only constraints not mirrored in current model files

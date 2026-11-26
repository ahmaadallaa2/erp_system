# Django Models Inventory — Wethaq ERP

> Source: `/agent/repos/erp_system/backend/apps/*/models/`  
> Extracted from source only. Fields/options not present in source are omitted or marked **Unknown**.  
> No `ManyToManyField`, no `unique_together`, no `db_table` found under `backend/apps/*/models/`.

## Coverage summary

| App | Model classes | Module paths |
|---|---|---|
| core | BaseModel, SoftDeleteModel, Company, Branch, FiscalYear, Attachment, AuditLog, Sequence, SystemSetting | `apps.core.models.*` |
| users | User | `apps.users.models.user` |
| partners | Partner | `apps.partners.models.partner` |
| accounting | Account, Journal, JournalEntry, JournalItem, Payment, PaymentAllocation | `apps.accounting.models.*` |
| inventory | Category, Product, Unit, Warehouse, StockBalance, StockMovement, StockTransaction | `apps.inventory.models.*` |
| sales | SalesInvoice, SalesInvoiceItem | `apps.sales.models.*` |
| purchases | PurchaseInvoice, PurchaseInvoiceItem | `apps.purchases.models.*` |
| ai_assistant | Document, DocumentChunk | `apps.ai_assistant.models.document` |

**Concrete model count:** 28 (excluding abstract BaseModel / SoftDeleteModel)  
**Abstract bases:** 2

---

## 0. Abstract bases — `apps.core.models.base`

### 0.1 BaseModel

| Item | Value |
|---|---|
| App | core |
| Module | `apps.core.models.base` |
| Class | `BaseModel` |
| Bases | `django.db.models.Model` |
| Abstract | yes (`Meta.abstract = True`) |

**Fields (own):**

| Field | Type | null | blank | related_name / notes |
|---|---|---|---|---|
| `id` | `UUIDField(primary_key=True, default=uuid.uuid4, editable=False)` | — | — | PK |
| `created_at` | `DateTimeField(auto_now_add=True)` | — | — | |
| `updated_at` | `DateTimeField(auto_now=True)` | — | — | |
| `created_by` | `ForeignKey(settings.AUTH_USER_MODEL, on_delete=SET_NULL)` | True | True | `related_name='%(class)s_created'` |
| `updated_by` | `ForeignKey(settings.AUTH_USER_MODEL, on_delete=SET_NULL)` | True | True | `related_name='%(class)s_updated'` |

**Meta:** `abstract = True`, `ordering = ['-created_at']`

**Important methods:**
- `__init__` — caches `_original_state` via `_get_current_state()`
- `_get_current_state()` — maps `field.attname` → value
- `_log_audit(action, changes=None)` — creates `AuditLog`
- `save()` — sets `created_by` / `updated_by` from middleware user; logs CREATE/UPDATE audit

---

### 0.2 SoftDeleteModel

| Item | Value |
|---|---|
| App | core |
| Module | `apps.core.models.base` |
| Class | `SoftDeleteModel` |
| Bases | `BaseModel` |
| Abstract | yes |

**Fields (own, in addition to BaseModel):**

| Field | Type | null | blank | related_name / notes |
|---|---|---|---|---|
| `is_deleted` | `BooleanField(default=False, db_index=True)` | — | — | |
| `deleted_at` | `DateTimeField` | True | True | |
| `deleted_by` | `ForeignKey(settings.AUTH_USER_MODEL, on_delete=SET_NULL)` | True | True | `related_name='%(class)s_deleted'` |

**Managers:** `objects = SoftDeleteManager()`, `all_objects = models.Manager()`

**Meta:** `abstract = True`

**Important methods:**
- `delete()` — delegates to `soft_delete()`
- `soft_delete()` — sets `is_deleted`/`deleted_at`/`deleted_by`; audits `ACTION_DELETE`; saves via `super(BaseModel, self).save(...)`
- `restore()` — clears soft-delete fields; audits `ACTION_RESTORE`

---

## 1. App: `core`

### 1.1 Company

| Item | Value |
|---|---|
| Module | `apps.core.models.company` |
| Class | `Company` |
| Bases | `SoftDeleteModel` |

**Fields:**

| Field | Type | null | blank | related_name |
|---|---|---|---|---|
| `name` | `CharField(max_length=255)` | — | — | |
| `logo` | `ImageField(upload_to='companies/logos/')` | True | True | |
| `tax_number` | `CharField(max_length=50)` | True | True | |
| `commercial_record` | `CharField(max_length=50)` | True | True | |
| `email` | `EmailField` | True | True | |
| `phone` | `CharField(max_length=50)` | True | True | |
| `website` | `URLField` | True | True | |
| `address` | `TextField` | True | True | |

(+ SoftDeleteModel / BaseModel fields)

**Relationships:** none declared as FK/O2O/M2M on this class (other models FK → Company).

**Meta:** `verbose_name`, `verbose_name_plural` only. No ordering override beyond BaseModel. No `db_table`.

**Methods:** `__str__` → `self.name`

---

### 1.2 Branch

| Item | Value |
|---|---|
| Module | `apps.core.models.company` |
| Class | `Branch` |
| Bases | `SoftDeleteModel` |

**Fields:**

| Field | Type | null | blank | related_name |
|---|---|---|---|---|
| `company` | `ForeignKey('core.Company', on_delete=CASCADE)` | — | — | `branches` |
| `name` | `CharField(max_length=255)` | — | — | |
| `code` | `CharField(max_length=50)` | — | True | auto via Sequence if blank |
| `address` | `TextField` | True | True | |
| `phone` | `CharField(max_length=50)` | True | True | |
| `is_active` | `BooleanField(default=True)` | — | — | |

**Meta:**
- `ordering = ['company', 'name']`
- `constraints`: `UniqueConstraint(fields=['company', 'code'], condition=Q(is_deleted=False), name='unique_branch_code_per_company_active')`

**Methods:** `save()` auto-generates `code` via `Sequence.next_number(seq_key, prefix='BR-', padding=3)` when blank.

---

### 1.3 FiscalYear

| Item | Value |
|---|---|
| Module | `apps.core.models.fisical_year` |
| Class | `FiscalYear` |
| Bases | `SoftDeleteModel` |

**Fields:**

| Field | Type | null | blank | related_name |
|---|---|---|---|---|
| `company` | `ForeignKey('core.Company', on_delete=CASCADE)` | — | — | `fiscal_years` |
| `name` | `CharField(max_length=100)` | — | — | |
| `start_date` | `DateField` | — | — | |
| `end_date` | `DateField` | — | — | |
| `is_active` | `BooleanField(default=False)` | — | — | |
| `is_closed` | `BooleanField(default=False)` | — | — | |

**Meta:**
- `ordering = ['-start_date']`
- `constraints`: `UniqueConstraint(fields=['company', 'name'], condition=Q(is_deleted=False), name='unique_active_fiscal_year_name_per_company')`

**Methods:** `clean()` validates date order and single active year per company; `save()` calls `clean()`.

---

### 1.4 Attachment

| Item | Value |
|---|---|
| Module | `apps.core.models.attachments` |
| Class | `Attachment` |
| Bases | `BaseModel` |

**Fields:**

| Field | Type | null | blank | related_name |
|---|---|---|---|---|
| `content_type` | `ForeignKey(ContentType, on_delete=CASCADE)` | — | — | default |
| `object_id` | `CharField(max_length=50)` | — | — | |
| `content_object` | `GenericForeignKey('content_type', 'object_id')` | — | — | GFK |
| `file` | `FileField(upload_to=get_attachment_upload_path)` | — | — | |
| `name` | `CharField(max_length=255)` | — | True | |
| `note` | `TextField` | True | True | |
| `file_type` | `CharField(max_length=10)` | — | True | |

**Meta:**
- `ordering = ['-created_at']`
- `indexes`: `Index(fields=["content_type", "object_id"])`

**Methods:** `save()` replaces old file on change; derives `name` / `file_type` from filename.

---

### 1.5 AuditLog

| Item | Value |
|---|---|
| Module | `apps.core.models.audit` |
| Class | `AuditLog` |
| Bases | `models.Model` (not BaseModel) |

**Choices / constants:**

```
ACTION_CREATE = 'create'
ACTION_UPDATE = 'update'
ACTION_DELETE = 'delete'
ACTION_RESTORE = 'restore'
ACTION_CHOICES = (
  (ACTION_CREATE, 'إضافة'),
  (ACTION_UPDATE, 'تعديل'),
  (ACTION_DELETE, 'حذف'),
  (ACTION_RESTORE, 'استرجاع'),
)
```

**Fields:**

| Field | Type | null | blank | related_name |
|---|---|---|---|---|
| `user` | `ForeignKey(settings.AUTH_USER_MODEL, on_delete=SET_NULL)` | True | True | default |
| `action` | `CharField(max_length=15, choices=ACTION_CHOICES)` | — | — | |
| `content_type` | `ForeignKey(ContentType, on_delete=CASCADE)` | — | — | default |
| `object_id` | `CharField(max_length=50)` | — | — | |
| `content_object` | `GenericForeignKey('content_type', 'object_id')` | — | — | GFK |
| `changes` | `JSONField` | True | True | |
| `timestamp` | `DateTimeField(auto_now_add=True)` | — | — | |
| `ip_address` | `GenericIPAddressField` | True | True | |
| `browser_info` | `TextField` | True | True | |

**Meta:**
- `ordering = ['-timestamp']`
- `indexes`: `(content_type, object_id, -timestamp)`, `(user)`, `(action)`

**Note:** No custom PK — Django default AutoField. Comment in source: do not override `save`.

---

### 1.6 Sequence

| Item | Value |
|---|---|
| Module | `apps.core.models.sequences` |
| Class | `Sequence` |
| Bases | `models.Model` |

**Fields:**

| Field | Type | null | blank | notes |
|---|---|---|---|---|
| `key` | `CharField(max_length=100, unique=True)` | — | — | |
| `prefix` | `CharField(max_length=20, default="")` | — | True | |
| `current_value` | `PositiveIntegerField(default=0)` | — | — | |
| `padding` | `PositiveIntegerField(default=5)` | — | — | |

**Meta:** verbose names only. Default AutoField PK.

**Methods:** `@classmethod next_number(cls, key, prefix="DOC-", padding=5)` — atomic `select_for_update` increment; returns `f"{prefix}{zfill}"`.

---

### 1.7 SystemSetting

| Item | Value |
|---|---|
| Module | `apps.core.models.system_settings` |
| Class | `SystemSetting` |
| Bases | `BaseModel` |

**Fields:**

| Field | Type | null | blank | notes |
|---|---|---|---|---|
| `system_name` | `CharField(max_length=100, default="وثاق")` | — | — | |
| `is_maintenance_mode` | `BooleanField(default=False)` | — | — | |
| `allow_registration` | `BooleanField(default=False)` | — | — | |
| `default_currency` | `CharField(max_length=10, default="EGP")` | — | — | |
| `default_vat_percentage` | `DecimalField(max_digits=5, decimal_places=2, default=Decimal("14.00"))` | — | — | |
| `decimal_places` | `PositiveSmallIntegerField(default=2)` | — | — | |
| `session_timeout_minutes` | `PositiveIntegerField(default=60)` | — | — | |

**Meta:** verbose names only (singleton pattern via `clean`).

**Methods:** `clean()` prevents >1 row; `save()` invalidates cache key `core_system_settings`; `@classmethod get_settings()` cache-or-create.

---

## 2. App: `users`

### 2.1 User

| Item | Value |
|---|---|
| Module | `apps.users.models.user` |
| Class | `User` |
| Bases | `django.contrib.auth.models.AbstractUser` |

**Declared on this class (quoted from source):**

| Field | Type | null | blank | related_name |
|---|---|---|---|---|
| `id` | `UUIDField(primary_key=True, default=uuid.uuid4, editable=False)` | — | — | overrides AbstractUser PK |
| `username` | set to `None` | — | — | removed |
| `email` | `EmailField(unique=True)` | — | — | `USERNAME_FIELD` |
| `full_name` | `CharField(max_length=255)` | — | True | |
| `phone` | `CharField(max_length=20)` | True | True | |
| `job_title` | `CharField(max_length=100)` | True | True | |
| `user_type` | `CharField(max_length=20, choices=USER_TYPE_CHOICES, default='employee')` | — | — | |
| `company` | `ForeignKey(Company, on_delete=CASCADE)` | True | True | `users` |
| `branch` | `ForeignKey(Branch, on_delete=SET_NULL)` | True | True | `users` |

**Choices:**

```
USER_TYPE_CHOICES = (
  ('system_admin', 'مدير نظام (System Admin)'),
  ('company_admin', 'مدير شركة (Company Admin)'),
  ('branch_manager', 'مدير فرع (Branch Manager)'),
  ('employee', 'موظف (Employee)'),
)
```

**Also set:** `USERNAME_FIELD = 'email'`, `REQUIRED_FIELDS = ['full_name']`, `objects = CustomUserManager()`

**Inherited from AbstractUser (not redefined in this file — Django framework fields):**  
`password`, `last_login`, `is_superuser`, `first_name`, `last_name`, `is_staff`, `is_active`, `date_joined`, groups/permissions M2M — exact definitions live in Django source, not this repo. Marked **Unknown** for repo-local field kwargs beyond inheritance.

**Meta:** `ordering = ['-date_joined']`

**Methods:**
- `clean()` — company/branch consistency; company_admin requires company; branch_manager requires company+branch
- `save()` — `full_clean()` when `update_fields` intersects `VALIDATED_FIELDS = {email, user_type, company, branch}` or is None
- `soft_delete()` — sets `is_active = False` (not SoftDeleteModel)

---

## 3. App: `partners`

### 3.1 Partner

| Item | Value |
|---|---|
| Module | `apps.partners.models.partner` |
| Class | `Partner` |
| Bases | `SoftDeleteModel` |

**Choices (TextChoices):**

```
class PartnerType(models.TextChoices):
  CUSTOMER = 'customer', 'عميل'
  SUPPLIER = 'supplier', 'مورد'
  BOTH = 'both', 'عميل ومورد'
```

**Fields:**

| Field | Type | null | blank | related_name |
|---|---|---|---|---|
| `company` | `ForeignKey(Company, on_delete=CASCADE)` | — | — | `partners` |
| `code` | `CharField(max_length=50)` | — | True | auto Sequence |
| `partner_type` | `CharField(max_length=20, choices=PartnerType.choices, default=CUSTOMER)` | — | — | |
| `name` | `CharField(max_length=150)` | — | — | |
| `phone` | `CharField(max_length=20)` | True | True | |
| `mobile` | `CharField(max_length=20)` | True | True | |
| `email` | `EmailField` | True | True | |
| `website` | `URLField` | True | True | |
| `address` | `TextField` | — | True | |
| `city` | `CharField(max_length=50)` | True | True | |
| `tax_number` | `CharField(max_length=50)` | True | True | |
| `commercial_record` | `CharField(max_length=50)` | True | True | |
| `credit_limit` | `DecimalField(max_digits=12, decimal_places=2, default=0.00)` | — | — | |
| `initial_balance` | `DecimalField(max_digits=12, decimal_places=2, default=0.00)` | — | — | |
| `is_active` | `BooleanField(default=True)` | — | — | |
| `notes` | `TextField` | True | True | |
| `responsible` | `ForeignKey(settings.AUTH_USER_MODEL, on_delete=SET_NULL)` | True | True | `partners` |

**Meta:**
- `ordering = ['name']`
- `constraints`: `UniqueConstraint(fields=['company', 'code'], condition=Q(is_deleted=False), name='unique_partner_code_per_company')`

**Important properties/methods:**
- `save()` — auto code: `CUST-` / `SUP-` / `PRT-` via Sequence
- `@property current_balance` — from posted `journal_items`:  
  - customer: `initial_balance + debit - credit`  
  - supplier/both: `initial_balance + credit - debit`

---

## 4. App: `accounting`

### 4.1 Account

| Item | Value |
|---|---|
| Module | `apps.accounting.models.account` |
| Class | `Account` |
| Bases | `SoftDeleteModel` |

**Choices / maps:**

```
ACCOUNT_TYPES = [
  ('asset', ...), ('liability', ...), ('equity', ...),
  ('income', ...), ('expense', ...),
]
NORMAL_BALANCE_CHOICES = [('debit', ...), ('credit', ...)]
NATURAL_BALANCE_MAP = {
  'asset': 'debit', 'expense': 'debit',
  'liability': 'credit', 'equity': 'credit', 'income': 'credit',
}
```

**Fields:**

| Field | Type | null | blank | related_name |
|---|---|---|---|---|
| `company` | `ForeignKey('core.Company', on_delete=CASCADE)` | — | — | `accounts` |
| `code` | `CharField(max_length=50)` | — | — | |
| `name` | `CharField(max_length=255)` | — | — | |
| `parent` | `ForeignKey('self', on_delete=RESTRICT)` | True | True | `children` |
| `account_type` | `CharField(max_length=20, choices=ACCOUNT_TYPES)` | — | — | |
| `normal_balance` | `CharField(max_length=10, choices=NORMAL_BALANCE_CHOICES)` | — | — | |
| `is_postable` | `BooleanField(default=True)` | — | — | |
| `allow_reconciliation` | `BooleanField(default=False)` | — | — | |
| `is_active` | `BooleanField(default=True)` | — | — | |

**Meta:**
- `ordering = ['company', 'code']`
- `constraints`: `UniqueConstraint(fields=['company', 'code'], condition=Q(is_deleted=False), name='unique_account_code_per_company')`
- `indexes`: `(company, code)`, `(company, parent)`, `(company, account_type)`, `(company, is_active)`

**Properties:**
- `level` — tree depth via parent walk
- `current_balance` — for postable accounts only: aggregate posted `journal_items` debit/credit; debit-normal → debit−credit else credit−debit; non-postable returns `0.00`

**Methods:** `clean()` tree/company/type/circular rules; `save()` → `full_clean()`; `_check_circular_reference()`

---

### 4.2 Journal

| Item | Value |
|---|---|
| Module | `apps.accounting.models.journal` |
| Class | `Journal` |
| Bases | `SoftDeleteModel` |

**Choices / maps:**

```
JOURNAL_TYPES = [
  ('sale', ...), ('purchase', ...), ('cash', ...),
  ('bank', ...), ('general', ...),
]
JOURNAL_ACCOUNT_TYPE_MAP = {
  'sale': 'income', 'purchase': 'expense',
  'cash': 'asset', 'bank': 'asset', 'general': None,
}
```

**Fields:**

| Field | Type | null | blank | related_name |
|---|---|---|---|---|
| `company` | `ForeignKey('core.Company', on_delete=CASCADE)` | — | — | `journals` |
| `name` | `CharField(max_length=100)` | — | — | |
| `code` | `CharField(max_length=10)` | — | — | |
| `type` | `CharField(max_length=20, choices=JOURNAL_TYPES)` | — | — | |
| `default_account` | `ForeignKey('accounting.Account', on_delete=RESTRICT)` | True | True | `default_journals` |
| `is_active` | `BooleanField(default=True)` | — | — | |

**Meta:**
- `ordering = ['company', 'type', 'code']`
- `constraints`: `UniqueConstraint(fields=['company', 'code'], condition=Q(is_deleted=False), name='unique_journal_code_per_company')`
- `indexes`: `(company, code)`, `(company, type)`, `(company, is_active)`

**Methods:** `clean()` validates default_account company/postable/type map; `save()` → `full_clean()`

---

### 4.3 JournalEntry

| Item | Value |
|---|---|
| Module | `apps.accounting.models.entry` |
| Class | `JournalEntry` |
| Bases | `SoftDeleteModel` |

**Status choices / transitions:**

```
STATUS_CHOICES = [
  ('draft', ...), ('posted', ...), ('cancelled', ...),
]
```

| Method | From | To | Rules (from source) |
|---|---|---|---|
| `post()` | `draft` | `posted` | only drafts; `validate_balanced()` via `full_clean` |
| `cancel()` | `draft` | `cancelled` | cannot cancel if already cancelled; cannot cancel posted (must reverse first) |
| `clean()` when saving posted/cancelled unchanged | — | — | blocks edit of posted/cancelled data |

**Fields:**

| Field | Type | null | blank | related_name |
|---|---|---|---|---|
| `company` | `ForeignKey('core.Company', on_delete=CASCADE)` | — | — | `journal_entries` |
| `journal` | `ForeignKey('accounting.Journal', on_delete=RESTRICT)` | — | — | `entries` |
| `entry_number` | `CharField(max_length=50)` | — | True | Sequence auto |
| `date` | `DateField(default=timezone.now)` | — | — | |
| `reference` | `CharField(max_length=100)` | True | True | |
| `status` | `CharField(max_length=20, choices=STATUS_CHOICES, default='draft')` | — | — | |
| `notes` | `TextField` | — | True | |

**Meta:**
- `ordering = ['-date', '-id']`
- `constraints`: `UniqueConstraint(fields=['company', 'entry_number'], condition=Q(is_deleted=False), name='unique_journal_entry_number_per_company')`
- `indexes`: `(company, date)`, `(company, status)`, `(company, reference)`

**Properties:** `total_debit`, `total_credit`, `is_balanced` (debit==credit and debit>0)

**Methods:** `validate_balanced()`, `post()`, `cancel()`, `save()` auto `entry_number` via Sequence `prefix=f"{journal.code}-"` padding 4

---

### 4.4 JournalItem

| Item | Value |
|---|---|
| Module | `apps.accounting.models.entry` |
| Class | `JournalItem` |
| Bases | `BaseModel` |

**Fields:**

| Field | Type | null | blank | related_name |
|---|---|---|---|---|
| `entry` | `ForeignKey(JournalEntry, on_delete=CASCADE)` | — | — | `items` |
| `account` | `ForeignKey('accounting.Account', on_delete=RESTRICT)` | — | — | `journal_items` |
| `partner` | `ForeignKey('partners.Partner', on_delete=SET_NULL)` | True | True | `journal_items` |
| `description` | `CharField(max_length=255)` | — | — | |
| `debit` | `DecimalField(max_digits=12, decimal_places=2, default=0.00)` | — | — | |
| `credit` | `DecimalField(max_digits=12, decimal_places=2, default=0.00)` | — | — | |

**Meta:** `ordering = ['id']`

**Methods:** `clean()` — no edit if entry posted/cancelled; debit XOR credit; postable account; company match; reconciliation partner rules; `save()` → `full_clean()`

---

### 4.5 Payment

| Item | Value |
|---|---|
| Module | `apps.accounting.models.payment` |
| Class | `Payment` |
| Bases | `SoftDeleteModel` |

**Choices:**

```
PAYMENT_TYPES = [('inbound', ...), ('outbound', ...)]
PAYMENT_METHODS = [('cash', ...), ('bank', ...)]
STATUS_CHOICES = [('draft', ...), ('posted', ...), ('cancelled', ...)]
```

**Fields:**

| Field | Type | null | blank | related_name |
|---|---|---|---|---|
| `company` | `ForeignKey('core.Company', on_delete=RESTRICT)` | — | — | `payments` |
| `branch` | `ForeignKey('core.Branch', on_delete=RESTRICT)` | — | — | `payments` |
| `voucher_number` | `CharField(max_length=50)` | — | True | Sequence REC-/PAY- |
| `partner` | `ForeignKey('partners.Partner', on_delete=RESTRICT)` | — | — | `payments` |
| `payment_type` | `CharField(max_length=20, choices=PAYMENT_TYPES)` | — | — | |
| `payment_method` | `CharField(max_length=20, choices=PAYMENT_METHODS)` | — | — | |
| `account` | `ForeignKey('accounting.Account', on_delete=RESTRICT)` | — | — | `payments` |
| `amount` | `DecimalField(max_digits=12, decimal_places=2, default=0.00)` | — | — | |
| `date` | `DateField(default=timezone.now)` | — | — | |
| `status` | `CharField(max_length=20, choices=STATUS_CHOICES, default='draft')` | — | — | |
| `reference` | `CharField(max_length=100)` | — | True | |
| `notes` | `TextField` | — | True | |
| `journal_entry` | `OneToOneField('accounting.JournalEntry', on_delete=SET_NULL)` | True | True | `linked_payment` |
| `posted_by` | `ForeignKey("users.User", on_delete=SET_NULL)` | True | True | `posted_payments` |
| `posted_at` | `DateTimeField` | True | True | |
| `cancelled_by` | `ForeignKey("users.User", on_delete=SET_NULL)` | True | True | `cancelled_payments` |
| `cancelled_at` | `DateTimeField` | True | True | |
| `cancellation_reason` | `TextField` | — | True | |

**Meta:**
- `ordering = ['-date', '-id']`
- `constraints`: `UniqueConstraint(fields=['branch', 'voucher_number'], condition=Q(is_deleted=False), name='unique_payment_voucher_number_per_branch')`
- `indexes`: `(company, date)`, `(company, payment_type)`, `(company, status)`

**Properties:** `allocated_amount` (Sum of allocations or annotation `allocated_total`), `unallocated_amount = amount - allocated_amount`

**Methods:** `clean()` company consistency, amount>0, account postable+asset, partner type vs payment_type; `save()` auto voucher.  
**Note:** No `post()` / `cancel()` methods on the model class itself — status fields exist; transition logic **Unknown** at model layer (likely services).

---

### 4.6 PaymentAllocation

| Item | Value |
|---|---|
| Module | `apps.accounting.models.payment_allocation` |
| Class | `PaymentAllocation` |
| Bases | `SoftDeleteModel` |

**Fields:**

| Field | Type | null | blank | related_name |
|---|---|---|---|---|
| `payment` | `ForeignKey(Payment, on_delete=PROTECT)` | — | — | `allocations` |
| `invoice_content_type` | `ForeignKey(ContentType, on_delete=PROTECT, limit_choices_to=sales.SalesInvoice\|purchases.PurchaseInvoice)` | — | — | default |
| `invoice_object_id` | `UUIDField` | — | — | |
| `invoice` | `GenericForeignKey("invoice_content_type", "invoice_object_id")` | — | — | GFK |
| `amount` | `DecimalField(max_digits=12, decimal_places=2)` | — | — | |

**Meta:**
- `ordering = ["-created_at"]`
- `indexes`: `(invoice_content_type, invoice_object_id)`
- `constraints`: `CheckConstraint(condition=Q(amount__gt=0), name="payment_allocation_amount_positive")`

**Methods:** `clean()` amount > 0

---

## 5. App: `inventory`

### 5.1 Category

| Item | Value |
|---|---|
| Module | `apps.inventory.models.category` |
| Class | `Category` |
| Bases | `SoftDeleteModel` |

**Fields:**

| Field | Type | null | blank | related_name |
|---|---|---|---|---|
| `company` | `ForeignKey(Company, on_delete=CASCADE)` | — | — | `categories` |
| `name` | `CharField(max_length=100)` | — | — | |
| `parent` | `ForeignKey('self', on_delete=SET_NULL)` | True | True | `subcategories` |
| `description` | `TextField` | True | True | |
| `is_active` | `BooleanField(default=True)` | — | — | |
| `icon` | `ImageField(upload_to='categories/')` | True | True | |

**Meta:**
- `ordering = ['company', 'parent__name', 'name']`
- `constraints`: `UniqueConstraint(fields=['company', 'name', 'parent'], condition=Q(is_deleted=False), name='unique_category_name_per_parent_per_company')`

---

### 5.2 Unit

| Item | Value |
|---|---|
| Module | `apps.inventory.models.unit` |
| Class | `Unit` |
| Bases | `SoftDeleteModel` |

**Fields:**

| Field | Type | null | blank | notes |
|---|---|---|---|---|
| `name` | `CharField(max_length=50)` | — | — | |
| `short_name` | `CharField(max_length=10)` | — | — | |
| `is_active` | `BooleanField(default=True)` | — | — | |

**Meta:**
- `ordering = ['name']`
- `constraints`: unique active `name`; unique active `short_name`

**Note:** No company FK — global units.

---

### 5.3 Product

| Item | Value |
|---|---|
| Module | `apps.inventory.models.product` |
| Class | `Product` |
| Bases | `SoftDeleteModel` |

**Choices:**

```
PRODUCT_TYPES = (
  ('storable', ...), ('service', ...), ('consumable', ...),
)
```

**Fields:**

| Field | Type | null | blank | related_name |
|---|---|---|---|---|
| `company` | `ForeignKey(Company, on_delete=CASCADE)` | — | — | `products` |
| `category` | `ForeignKey(Category, on_delete=SET_NULL)` | True | True | `products` |
| `unit` | `ForeignKey(Unit, on_delete=PROTECT)` | — | — | `products` |
| `name` | `CharField(max_length=255)` | — | — | |
| `sku` | `CharField(max_length=100)` | — | True | Sequence PROD- |
| `barcode` | `CharField(max_length=100)` | True | True | |
| `product_type` | `CharField(max_length=20, choices=PRODUCT_TYPES, default='storable')` | — | — | |
| `image` | `ImageField(upload_to=product_image_path)` | True | True | |
| `description` | `TextField` | True | True | |
| `cost_price` | `DecimalField(max_digits=12, decimal_places=2, default=0.00)` | — | — | |
| `average_cost` | `DecimalField(max_digits=12, decimal_places=2, default=0.00)` | — | — | |
| `sale_price` | `DecimalField(max_digits=12, decimal_places=2, default=0.00)` | — | — | |
| `reorder_point` | `DecimalField(max_digits=10, decimal_places=2, default=0.00)` | — | — | |
| `income_account` | `ForeignKey('accounting.Account', on_delete=RESTRICT)` | True | True | `income_products` |
| `expense_account` | `ForeignKey('accounting.Account', on_delete=RESTRICT)` | True | True | `expense_products` |
| `is_active` | `BooleanField(default=True)` | — | — | |

**Meta:**
- `ordering = ['company', 'name']`
- `constraints`: `UniqueConstraint(fields=['company', 'sku'], condition=Q(is_deleted=False), name='unique_active_sku_per_company')`

---

### 5.4 Warehouse

| Item | Value |
|---|---|
| Module | `apps.inventory.models.warehouse` |
| Class | `Warehouse` |
| Bases | `SoftDeleteModel` |

**Choices:**

```
WAREHOUSE_TYPES = [('main', ...), ('sub', ...)]  # default 'sub'
```

**Fields:**

| Field | Type | null | blank | related_name |
|---|---|---|---|---|
| `company` | `ForeignKey(Company, on_delete=CASCADE)` | — | — | `warehouses` |
| `name` | `CharField(max_length=100)` | — | — | |
| `code` | `CharField(max_length=20)` | — | True | Sequence WH- |
| `warehouse_type` | `CharField(max_length=20, choices=WAREHOUSE_TYPES, default='sub')` | — | — | |
| `branch` | `ForeignKey(Branch, on_delete=CASCADE)` | — | — | `warehouses` |
| `keeper` | `ForeignKey(User, on_delete=SET_NULL)` | True | True | `managed_warehouses` |
| `address` | `CharField(max_length=255)` | — | True | |
| `is_active` | `BooleanField(default=True)` | — | — | |

**Meta:**
- `ordering = ['company', 'branch', 'name']`
- `constraints`: unique active `(branch, name)`; unique active `(company, code)`

---

### 5.5 StockBalance

| Item | Value |
|---|---|
| Module | `apps.inventory.models.stock_balance` |
| Class | `StockBalance` |
| Bases | `BaseModel` |

**Fields:**

| Field | Type | null | blank | related_name |
|---|---|---|---|---|
| `company` | `ForeignKey(Company, on_delete=CASCADE)` | — | — | `stock_balances` |
| `product` | `ForeignKey(Product, on_delete=PROTECT)` | — | — | `stock_balances` |
| `warehouse` | `ForeignKey(Warehouse, on_delete=PROTECT)` | — | — | `stock_balances` |
| `quantity` | `DecimalField(max_digits=12, decimal_places=2, default=0.00)` | — | — | |
| `reserved_quantity` | `DecimalField(max_digits=12, decimal_places=2, default=0.00)` | — | — | |
| `location` | `CharField(max_length=50)` | True | True | |
| `reorder_point` | `DecimalField(max_digits=10, decimal_places=2, default=0.00)` | — | — | |

**Meta:**
- `constraints`: `UniqueConstraint(fields=['company', 'product', 'warehouse'], name='unique_product_per_warehouse_per_company')`  
- No soft-delete condition (hard uniqueness). No ordering override beyond BaseModel.

**Properties:** `available_quantity = quantity - reserved_quantity`

---

### 5.6 StockTransaction

| Item | Value |
|---|---|
| Module | `apps.inventory.models.stock_transaction` |
| Class | `StockTransaction` |
| Bases | `BaseModel` |

**Choices / status:**

```
TRANSACTION_TYPES = (('IN', ...), ('OUT', ...), ('TRANSFER', ...))
STATUS_CHOICES = (('draft', ...), ('posted', ...), ('cancelled', ...))
```

**Fields:**

| Field | Type | null | blank | related_name |
|---|---|---|---|---|
| `company` | `ForeignKey(Company, on_delete=CASCADE)` | — | — | `stock_transactions` |
| `code` | `CharField(max_length=50)` | — | True | Sequence IN-/OUT-/TRF- |
| `transaction_type` | `CharField(max_length=10, choices=TRANSACTION_TYPES)` | — | — | |
| `source_warehouse` | `ForeignKey(Warehouse, on_delete=PROTECT)` | — | — | `outgoing_transactions` |
| `destination_warehouse` | `ForeignKey(Warehouse, on_delete=PROTECT)` | True | True | `incoming_transactions` |
| `date` | `DateField(default=timezone.now)` | — | — | |
| `status` | `CharField(max_length=20, choices=STATUS_CHOICES, default='draft')` | — | — | |
| `reference` | `CharField(max_length=100)` | True | True | |
| `notes` | `TextField` | True | True | |
| `journal_entry` | `OneToOneField('accounting.JournalEntry', on_delete=SET_NULL)` | True | True | `stock_transaction` |
| `posted_by` | `ForeignKey("users.User", on_delete=SET_NULL)` | True | True | `posted_stock_transactions` |
| `posted_at` | `DateTimeField` | True | True | |

**Meta:**
- `ordering = ['-date', '-created_at']`
- `constraints`: `UniqueConstraint(fields=['company', 'code'], name='unique_stock_transaction_code_per_company')`

**Properties (capability flags, not transitions):**
- `total_items` → `items.count()`
- `can_edit` → `status == 'draft'`
- `can_post` → `status == 'draft' and items.exists()`
- `can_cancel` → `status in ['draft', 'posted']`

**Note:** No `post()`/`cancel()` methods on the model — transition implementation **Unknown** at model layer.

---

### 5.7 StockMovement

| Item | Value |
|---|---|
| Module | `apps.inventory.models.stock_movement` |
| Class | `StockMovement` |
| Bases | `BaseModel` |

**Fields:**

| Field | Type | null | blank | related_name |
|---|---|---|---|---|
| `transaction` | `ForeignKey(StockTransaction, on_delete=CASCADE)` | — | — | `items` |
| `product` | `ForeignKey(Product, on_delete=PROTECT)` | — | — | `movements` |
| `quantity` | `DecimalField(max_digits=12, decimal_places=2)` | — | — | no default |
| `unit_cost` | `DecimalField(max_digits=12, decimal_places=2, default=0.00)` | — | — | |
| `note` | `CharField(max_length=255)` | True | True | |

**Meta:** `ordering = ['id']`

**Methods:** `clean()` qty>0, unit_cost≥0, company match, reject `product_type == 'service'`; `save`/`delete` blocked when `transaction.status == 'posted'`

---

## 6. App: `sales`

### 6.1 SalesInvoice

| Item | Value |
|---|---|
| Module | `apps.sales.models.sales_invoice` |
| Class | `SalesInvoice` |
| Bases | `SoftDeleteModel` |

**Status choices:**

```
STATUS_CHOICES = [('draft', ...), ('posted', ...), ('cancelled', ...)]
```

**Fields:**

| Field | Type | null | blank | related_name |
|---|---|---|---|---|
| `company` | `ForeignKey('core.Company', on_delete=RESTRICT)` | — | — | `sales_invoices` |
| `branch` | `ForeignKey('core.Branch', on_delete=RESTRICT)` | — | — | `sales_invoices` |
| `invoice_number` | `CharField(max_length=50)` | — | True | Sequence SINV- |
| `customer` | `ForeignKey('partners.Partner', on_delete=RESTRICT, limit_choices_to=customer\|both)` | — | — | `sales_invoices` |
| `warehouse` | `ForeignKey('inventory.Warehouse', on_delete=RESTRICT)` | True | True | `sales_invoices` |
| `date` | `DateField(default=timezone.now)` | — | — | |
| `status` | `CharField(max_length=20, choices=STATUS_CHOICES, default='draft')` | — | — | |
| `total_amount` | `DecimalField(max_digits=12, decimal_places=2, default=0.00, editable=False)` | — | — | |
| `amount_paid` | `DecimalField(max_digits=12, decimal_places=2, default=0.00, editable=False)` | — | — | via allocations |
| `allocations` | `GenericRelation("accounting.PaymentAllocation", ...)` | — | — | reverse GFK; `related_query_name="sales_invoice"` |
| `journal_entry` | `OneToOneField("accounting.JournalEntry", on_delete=PROTECT)` | True | True | `sales_invoice` |
| `posted_by` | `ForeignKey("users.User", on_delete=SET_NULL)` | True | True | `posted_sales_invoices` |
| `posted_at` | `DateTimeField` | True | True | |
| `cancelled_by` | `ForeignKey("users.User", on_delete=SET_NULL)` | True | True | `cancelled_sales_invoices` |
| `cancelled_at` | `DateTimeField` | True | True | |
| `cancellation_reason` | `TextField` | — | True | |
| `notes` | `TextField` | — | True | |

**Meta:**
- `ordering = ['-date', '-id']`
- `constraints`: `UniqueConstraint(fields=['branch', 'invoice_number'], condition=Q(is_deleted=False), name='unique_sales_invoice_number_per_branch')`

**Properties:**
- `amount_due = total_amount - amount_paid`
- `payment_status` → `"unpaid"` | `"paid"` | `"partially_paid"`

**Note:** No model-level `post()`/`cancel()` — status transition **Unknown** at model layer.

---

### 6.2 SalesInvoiceItem

| Item | Value |
|---|---|
| Module | `apps.sales.models.sales_invoice_item` |
| Class | `SalesInvoiceItem` |
| Bases | `BaseModel` |

**Fields:**

| Field | Type | null | blank | related_name |
|---|---|---|---|---|
| `invoice` | `ForeignKey('sales.SalesInvoice', on_delete=CASCADE)` | — | — | `items` |
| `product` | `ForeignKey('inventory.Product', on_delete=RESTRICT)` | — | — | `sales_invoice_items` |
| `quantity` | `DecimalField(max_digits=10, decimal_places=2)` | — | — | |
| `unit_price` | `DecimalField(max_digits=10, decimal_places=2)` | — | — | |
| `line_total` | `DecimalField(max_digits=12, decimal_places=2, editable=False, default=0.00)` | — | — | computed |
| `notes` | `TextField` | True | True | |

**Meta:** `ordering = ['id']`

**Methods:** `save()` sets `line_total = qty * unit_price` (ROUND_HALF_UP) then recalculates invoice `total_amount`; blocks edit/delete when invoice posted.

---

## 7. App: `purchases`

### 7.1 PurchaseInvoice

| Item | Value |
|---|---|
| Module | `apps.purchases.models.purchase_invoice` |
| Class | `PurchaseInvoice` |
| Bases | `SoftDeleteModel` |

**Status choices:** same pattern `draft` / `posted` / `cancelled`

**Fields:**

| Field | Type | null | blank | related_name |
|---|---|---|---|---|
| `company` | `ForeignKey('core.Company', on_delete=RESTRICT)` | — | — | `purchase_invoices` |
| `invoice_number` | `CharField(max_length=50)` | — | True | Sequence PINV- |
| `branch` | `ForeignKey('core.Branch', on_delete=RESTRICT)` | — | — | `purchase_invoices` |
| `supplier` | `ForeignKey('partners.Partner', on_delete=RESTRICT, limit_choices_to=supplier\|both)` | — | — | `purchase_invoices` |
| `warehouse` | `ForeignKey('inventory.Warehouse', on_delete=RESTRICT)` | — | — | `purchase_invoices` |
| `status` | `CharField(max_length=20, choices=STATUS_CHOICES, default='draft')` | — | — | |
| `invoice_date` | `DateField(default=timezone.now)` | — | — | |
| `vendor_bill_number` | `CharField(max_length=100)` | True | True | |
| `total_amount` | `DecimalField(max_digits=12, decimal_places=2, default=0.00, editable=False)` | — | — | |
| `amount_paid` | `DecimalField(max_digits=12, decimal_places=2, default=0.00, editable=False)` | — | — | |
| `allocations` | `GenericRelation("accounting.PaymentAllocation", ...)` | — | — | `related_query_name="purchase_invoice"` |
| `journal_entry` | `OneToOneField("accounting.JournalEntry", on_delete=PROTECT)` | True | True | `purchase_invoice` |
| `posted_by` | `ForeignKey("users.User", on_delete=SET_NULL)` | True | True | `posted_purchase_invoices` |
| `posted_at` | `DateTimeField` | True | True | |
| `cancelled_by` | `ForeignKey("users.User", on_delete=SET_NULL)` | True | True | `cancelled_purchase_invoices` |
| `cancelled_at` | `DateTimeField` | True | True | |
| `cancellation_reason` | `TextField` | — | True | |
| `shipping_cost` | `DecimalField(max_digits=10, decimal_places=2, default=0.00)` | — | — | |
| `clearance_cost` | `DecimalField(max_digits=10, decimal_places=2, default=0.00)` | — | — | |
| `commission_percentage` | `DecimalField(max_digits=5, decimal_places=2, default=5.00)` | — | — | |
| `notes` | `TextField` | — | True | |

**Meta:**
- `ordering = ['-invoice_date', '-id']`
- `constraints`: `UniqueConstraint(fields=['branch', 'invoice_number'], condition=Q(is_deleted=False), name='unique_purchase_invoice_number_per_branch')`

**Properties:** `amount_due`, `payment_status` (same logic as SalesInvoice)

---

### 7.2 PurchaseInvoiceItem

| Item | Value |
|---|---|
| Module | `apps.purchases.models.purchase_invoice_item` |
| Class | `PurchaseInvoiceItem` |
| Bases | `BaseModel` |

**Fields:**

| Field | Type | null | blank | related_name |
|---|---|---|---|---|
| `invoice` | `ForeignKey('purchases.PurchaseInvoice', on_delete=CASCADE)` | — | — | `items` |
| `product` | `ForeignKey('inventory.Product', on_delete=RESTRICT)` | — | — | `purchase_invoice_items` |
| `quantity` | `DecimalField(max_digits=10, decimal_places=2)` | — | — | |
| `unit_price` | `DecimalField(max_digits=10, decimal_places=2)` | — | — | |
| `line_total` | `DecimalField(max_digits=12, decimal_places=2, editable=False, default=0.00)` | — | — | |
| `notes` | `TextField` | True | True | |

**Meta:** `ordering = ['id']`

**Methods:** line_total = qty×price; invoice total = sum(line_totals) + `shipping_cost` + `clearance_cost`; blocks edit/delete when posted.

---

## 8. App: `ai_assistant`

### 8.1 Document

| Item | Value |
|---|---|
| Module | `apps.ai_assistant.models.document` |
| Class | `Document` |
| Bases | `SoftDeleteModel` |

**Choices (TextChoices):**

```
class Status(models.TextChoices):
  UPLOADED = "uploaded", "Uploaded"
  PROCESSING = "processing", "Processing"
  READY = "ready", "Ready"
  FAILED = "failed", "Failed"
```

**Constants:** `ALLOWED_EXTENSIONS = {".pdf", ".docx"}`

**Fields:**

| Field | Type | null | blank | related_name |
|---|---|---|---|---|
| `company` | `ForeignKey(Company, on_delete=CASCADE)` | — | — | `ai_documents` |
| `uploaded_by` | `ForeignKey(settings.AUTH_USER_MODEL, on_delete=SET_NULL)` | True | True | `ai_uploaded_documents` |
| `file` | `FileField(upload_to=document_upload_path)` | — | — | |
| `original_filename` | `CharField(max_length=255)` | — | True | |
| `file_type` | `CharField(max_length=10)` | — | True | |
| `file_size` | `PositiveBigIntegerField(default=0)` | — | — | |
| `status` | `CharField(max_length=20, choices=Status.choices, default=UPLOADED)` | — | — | |
| `notes` | `TextField` | — | True | |

**Meta:**
- `ordering = ["-created_at"]`
- `indexes`: `(company, status)`, `(uploaded_by)`

---

### 8.2 DocumentChunk

| Item | Value |
|---|---|
| Module | `apps.ai_assistant.models.document` |
| Class | `DocumentChunk` |
| Bases | `models.Model` (not BaseModel / SoftDeleteModel) |

**Fields:**

| Field | Type | null | blank | related_name |
|---|---|---|---|---|
| `id` | `UUIDField(primary_key=True, default=uuid.uuid4, editable=False)` | — | — | |
| `document` | `ForeignKey(Document, on_delete=CASCADE)` | — | — | `chunks` |
| `company` | `ForeignKey(Company, on_delete=CASCADE)` | — | — | `ai_document_chunks` |
| `chunk_index` | `PositiveIntegerField` | — | — | |
| `text` | `TextField` | — | — | |
| `page_number` | `PositiveIntegerField` | True | True | |
| `char_start` | `PositiveIntegerField(default=0)` | — | — | |
| `char_end` | `PositiveIntegerField(default=0)` | — | — | |
| `embedding` | `JSONField` | True | True | |
| `embedding_model` | `CharField(max_length=100)` | — | True | |
| `created_at` | `DateTimeField(auto_now_add=True)` | — | — | |

**Meta:**
- `ordering = ["document", "chunk_index"]`
- `constraints`: `UniqueConstraint(fields=["document", "chunk_index"], name="unique_ai_document_chunk_index")`
- `indexes`: `(company, document)`, `(document, chunk_index)`, `(embedding_model)`

---

## 9. Relationship index (FK / O2O / GFK / GenericRelation)

| From | Field | Kind | To | on_delete | related_name |
|---|---|---|---|---|---|
| BaseModel | created_by / updated_by | FK | AUTH_USER_MODEL | SET_NULL | `%(class)s_created` / `_updated` |
| SoftDeleteModel | deleted_by | FK | AUTH_USER_MODEL | SET_NULL | `%(class)s_deleted` |
| Branch | company | FK | core.Company | CASCADE | branches |
| FiscalYear | company | FK | core.Company | CASCADE | fiscal_years |
| Attachment | content_type + object_id | GFK | any | CASCADE (CT) | — |
| AuditLog | user | FK | AUTH_USER_MODEL | SET_NULL | default |
| AuditLog | content_type + object_id | GFK | any | CASCADE (CT) | — |
| User | company | FK | Company | CASCADE | users |
| User | branch | FK | Branch | SET_NULL | users |
| Partner | company | FK | Company | CASCADE | partners |
| Partner | responsible | FK | AUTH_USER_MODEL | SET_NULL | partners |
| Account | company | FK | Company | CASCADE | accounts |
| Account | parent | FK | Account (self) | RESTRICT | children |
| Journal | company | FK | Company | CASCADE | journals |
| Journal | default_account | FK | Account | RESTRICT | default_journals |
| JournalEntry | company | FK | Company | CASCADE | journal_entries |
| JournalEntry | journal | FK | Journal | RESTRICT | entries |
| JournalItem | entry | FK | JournalEntry | CASCADE | items |
| JournalItem | account | FK | Account | RESTRICT | journal_items |
| JournalItem | partner | FK | Partner | SET_NULL | journal_items |
| Payment | company | FK | Company | RESTRICT | payments |
| Payment | branch | FK | Branch | RESTRICT | payments |
| Payment | partner | FK | Partner | RESTRICT | payments |
| Payment | account | FK | Account | RESTRICT | payments |
| Payment | journal_entry | O2O | JournalEntry | SET_NULL | linked_payment |
| Payment | posted_by / cancelled_by | FK | users.User | SET_NULL | posted_payments / cancelled_payments |
| PaymentAllocation | payment | FK | Payment | PROTECT | allocations |
| PaymentAllocation | invoice_* | GFK | SalesInvoice \| PurchaseInvoice | PROTECT (CT) | — |
| Category | company | FK | Company | CASCADE | categories |
| Category | parent | FK | Category (self) | SET_NULL | subcategories |
| Product | company / category / unit | FK | Company / Category / Unit | CASCADE / SET_NULL / PROTECT | products |
| Product | income_account / expense_account | FK | Account | RESTRICT | income_products / expense_products |
| Warehouse | company / branch / keeper | FK | Company / Branch / User | CASCADE / CASCADE / SET_NULL | warehouses / warehouses / managed_warehouses |
| StockBalance | company / product / warehouse | FK | Company / Product / Warehouse | CASCADE / PROTECT / PROTECT | stock_balances |
| StockTransaction | company | FK | Company | CASCADE | stock_transactions |
| StockTransaction | source_warehouse | FK | Warehouse | PROTECT | outgoing_transactions |
| StockTransaction | destination_warehouse | FK | Warehouse | PROTECT | incoming_transactions |
| StockTransaction | journal_entry | O2O | JournalEntry | SET_NULL | stock_transaction |
| StockTransaction | posted_by | FK | users.User | SET_NULL | posted_stock_transactions |
| StockMovement | transaction / product | FK | StockTransaction / Product | CASCADE / PROTECT | items / movements |
| SalesInvoice | company / branch / customer / warehouse | FK | Company / Branch / Partner / Warehouse | RESTRICT | sales_invoices |
| SalesInvoice | journal_entry | O2O | JournalEntry | PROTECT | sales_invoice |
| SalesInvoice | posted_by / cancelled_by | FK | User | SET_NULL | posted_sales_invoices / cancelled_sales_invoices |
| SalesInvoice | allocations | GenericRelation | PaymentAllocation | — | related_query_name=sales_invoice |
| SalesInvoiceItem | invoice / product | FK | SalesInvoice / Product | CASCADE / RESTRICT | items / sales_invoice_items |
| PurchaseInvoice | company / branch / supplier / warehouse | FK | Company / Branch / Partner / Warehouse | RESTRICT | purchase_invoices |
| PurchaseInvoice | journal_entry | O2O | JournalEntry | PROTECT | purchase_invoice |
| PurchaseInvoice | posted_by / cancelled_by | FK | User | SET_NULL | posted_ / cancelled_purchase_invoices |
| PurchaseInvoice | allocations | GenericRelation | PaymentAllocation | — | related_query_name=purchase_invoice |
| PurchaseInvoiceItem | invoice / product | FK | PurchaseInvoice / Product | CASCADE / RESTRICT | items / purchase_invoice_items |
| Document | company / uploaded_by | FK | Company / AUTH_USER_MODEL | CASCADE / SET_NULL | ai_documents / ai_uploaded_documents |
| DocumentChunk | document / company | FK | Document / Company | CASCADE / CASCADE | chunks / ai_document_chunks |

**ManyToManyField:** none found under `backend/apps/*/models/`.

---

## 10. Balance & status notes (cross-cutting)

| Model | Balance / amount property | Status transitions on model |
|---|---|---|
| Account | `current_balance` (posted journal items) | N/A |
| Partner | `current_balance` (posted journal items + initial) | N/A |
| JournalEntry | `total_debit`, `total_credit`, `is_balanced` | `post()`, `cancel()` implemented |
| Payment | `allocated_amount`, `unallocated_amount` | fields exist; methods **Unknown** on model |
| StockBalance | `available_quantity` | N/A |
| StockTransaction | `can_edit` / `can_post` / `can_cancel` flags | methods **Unknown** on model |
| SalesInvoice / PurchaseInvoice | `amount_due`, `payment_status` | methods **Unknown** on model |
| Document | — | Status enum only; transition logic **Unknown** on model |

---

## 11. Source file map

| Absolute path |
|---|
| `/agent/repos/erp_system/backend/apps/core/models/base.py` |
| `/agent/repos/erp_system/backend/apps/core/models/company.py` |
| `/agent/repos/erp_system/backend/apps/core/models/fisical_year.py` |
| `/agent/repos/erp_system/backend/apps/core/models/attachments.py` |
| `/agent/repos/erp_system/backend/apps/core/models/audit.py` |
| `/agent/repos/erp_system/backend/apps/core/models/sequences.py` |
| `/agent/repos/erp_system/backend/apps/core/models/system_settings.py` |
| `/agent/repos/erp_system/backend/apps/users/models/user.py` |
| `/agent/repos/erp_system/backend/apps/partners/models/partner.py` |
| `/agent/repos/erp_system/backend/apps/accounting/models/account.py` |
| `/agent/repos/erp_system/backend/apps/accounting/models/journal.py` |
| `/agent/repos/erp_system/backend/apps/accounting/models/entry.py` |
| `/agent/repos/erp_system/backend/apps/accounting/models/payment.py` |
| `/agent/repos/erp_system/backend/apps/accounting/models/payment_allocation.py` |
| `/agent/repos/erp_system/backend/apps/inventory/models/category.py` |
| `/agent/repos/erp_system/backend/apps/inventory/models/unit.py` |
| `/agent/repos/erp_system/backend/apps/inventory/models/product.py` |
| `/agent/repos/erp_system/backend/apps/inventory/models/warehouse.py` |
| `/agent/repos/erp_system/backend/apps/inventory/models/stock_balance.py` |
| `/agent/repos/erp_system/backend/apps/inventory/models/stock_transaction.py` |
| `/agent/repos/erp_system/backend/apps/inventory/models/stock_movement.py` |
| `/agent/repos/erp_system/backend/apps/sales/models/sales_invoice.py` |
| `/agent/repos/erp_system/backend/apps/sales/models/sales_invoice_item.py` |
| `/agent/repos/erp_system/backend/apps/purchases/models/purchase_invoice.py` |
| `/agent/repos/erp_system/backend/apps/purchases/models/purchase_invoice_item.py` |
| `/agent/repos/erp_system/backend/apps/ai_assistant/models/document.py` |

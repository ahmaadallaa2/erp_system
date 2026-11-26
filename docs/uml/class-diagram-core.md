# Class Diagram — Core / Users / Partners / AI docs

Derived from `backend/apps/*/models/`. Abstract bases shown.

```mermaid
classDiagram
  class BaseModel {
    +UUID id
    +datetime created_at
    +datetime updated_at
    +FK created_by
    +FK updated_by
  }
  class SoftDeleteModel {
    +bool is_deleted
    +datetime deleted_at
    +FK deleted_by
  }
  SoftDeleteModel --|> BaseModel

  class Company {
    +str name
    +str code
  }
  class Branch {
    +str name
    +str code
  }
  class User {
    +str email
    +str full_name
    +str user_type
  }
  class Partner {
    +str partner_type
    +str code
    +Decimal credit_limit
  }
  class FiscalYear {
    +str name
    +date start_date
    +date end_date
  }
  class SystemSetting {
    +Decimal default_vat_percentage
    +int session_timeout_minutes
  }
  class Sequence {
    +str prefix
    +int last_number
  }
  class AuditLog {
    +str action
    +JSON changes
  }
  class Document {
    +str status
    +file file
  }
  class DocumentChunk {
    +int chunk_index
    +str text
    +JSON embedding
  }

  SoftDeleteModel <|-- Company
  SoftDeleteModel <|-- Branch
  SoftDeleteModel <|-- Partner
  SoftDeleteModel <|-- FiscalYear
  SoftDeleteModel <|-- Document
  BaseModel <|-- SystemSetting
  Company "1" --> "*" Branch
  Company "1" --> "*" User
  Branch "0..1" --> "*" User
  Company "1" --> "*" Partner
  Company "1" --> "*" FiscalYear
  Company "1" --> "*" Document
  Document "1" --> "*" DocumentChunk
```

Full field inventory: [../database/django-models-inventory.md](../database/django-models-inventory.md).

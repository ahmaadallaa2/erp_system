from django.apps import AppConfig


class EvaluationConfig(AppConfig):
    """Evaluation tooling. Has no models and no migrations."""

    name = "evaluation"
    verbose_name = "Evaluation (synthetic data, benchmark, harness)"

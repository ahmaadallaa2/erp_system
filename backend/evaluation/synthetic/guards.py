"""Safety guards of the generator (spec §16.2).

The generator wipes and fills a database with synthetic companies and users, so
it refuses to run unless the environment opts in explicitly. An opt-in flag is
used instead of checking `APP_ENV`: the demo Compose stack runs the backend with
`APP_ENV=Production`, and the generator must run inside that container (OI-03).
Real deployments never set the flag.
"""

import os

from django.core.management import call_command
from django.db import connection

from apps.core.models.company import Company

ALLOW_ENV = "WETHAQ_ALLOW_SYNTHETIC_DATA"
PASSWORD_ENV = "SYNTHETIC_USERS_PASSWORD"
COMMIT_ENV = "GIT_COMMIT"
MIN_PASSWORD_LENGTH = 12
UNKNOWN_COMMIT = "unknown"


class GuardError(Exception):
    """The generator must not run in this environment or with these options."""


def check_opt_in(environ=os.environ) -> None:
    if environ.get(ALLOW_ENV, "").strip().lower() != "true":
        raise GuardError(
            f"Refusing to generate synthetic data: set {ALLOW_ENV}=true in this environment. "
            "Never set it on a database with real data."
        )


def users_password(environ=os.environ) -> str:
    password = environ.get(PASSWORD_ENV, "")
    if len(password) < MIN_PASSWORD_LENGTH:
        raise GuardError(f"Set {PASSWORD_ENV} to a password of at least {MIN_PASSWORD_LENGTH} characters.")
    return password


def generator_commit(environ=os.environ, *, freeze: bool) -> str:
    commit = environ.get(COMMIT_ENV, "").strip() or UNKNOWN_COMMIT
    if freeze and commit == UNKNOWN_COMMIT:
        raise GuardError(
            f"--freeze needs the generator commit: build the image with "
            f"--build-arg {COMMIT_ENV}=$(git rev-parse HEAD) or set {COMMIT_ENV}."
        )
    return commit


def database_has_companies() -> bool:
    # all_objects also sees soft-deleted companies.
    return Company.all_objects.exists()


def prepare_database(*, reset: bool, confirm_wipe: bool) -> None:
    """Make sure the generator starts from an empty database."""
    if reset and not confirm_wipe:
        raise GuardError("--reset deletes every row in the database; add --confirm-wipe to confirm.")

    if reset:
        # flush re-emits post_migrate, which recreates the ERP role groups. The traces of the analytics agent are
        # append-only; --reset with --confirm-wipe is the decision to lose them with the rest (ADR-0004).
        with connection.cursor() as cursor:
            cursor.execute("SET wethaq.allow_trace_purge = 'on'")
        try:
            call_command("flush", interactive=False, verbosity=0)
        finally:
            with connection.cursor() as cursor:
                cursor.execute("RESET wethaq.allow_trace_purge")

    if database_has_companies():
        raise GuardError(
            "The database already contains companies. The generator needs an empty database: "
            "run it on a dedicated database with --reset --confirm-wipe."
        )

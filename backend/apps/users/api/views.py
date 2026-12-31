import uuid

from django.contrib.auth import get_user_model
from django.core.exceptions import ValidationError as DjangoValidationError
from django.db.models import Q
from drf_spectacular.utils import (
    OpenApiParameter,
    OpenApiTypes,
    extend_schema,
    extend_schema_view,
)
from rest_framework import status, viewsets
from rest_framework.exceptions import ValidationError
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle, SimpleRateThrottle
from rest_framework.views import APIView
from rest_framework_simplejwt.views import TokenObtainPairView, TokenRefreshView

from apps.core.services.pictures import picture_url
from apps.users.roles import is_system_admin
from apps.users.services import password_reset
from apps.users.services.user_admin_service import UserAdminService
from .permissions import CanManageUsers
from .serializers import (
    CustomTokenObtainPairSerializer,
    CustomTokenRefreshSerializer,
    ChangePasswordSerializer,
    ForgotPasswordSerializer,
    ResetPasswordSerializer,
    TokensSerializer,
    MeSerializer,
    ContextSerializer,
    ProfileSerializer,
    UserAdminSerializer,
)

User = get_user_model()


@extend_schema(
    tags=["Auth"],
    summary="Login",
    description="Authenticate user and return access and refresh tokens.",
    request=CustomTokenObtainPairSerializer,
    responses={200: CustomTokenObtainPairSerializer},
)
class LoginAPIView(TokenObtainPairView):
    serializer_class = CustomTokenObtainPairSerializer
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "auth"


@extend_schema(
    tags=["Auth"],
    summary="Refresh token",
    description="Refresh access token using a valid refresh token.",
)
class RefreshAPIView(TokenRefreshView):
    serializer_class = CustomTokenRefreshSerializer
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "auth"


@extend_schema(
    tags=["Auth"],
    summary="Current user",
    description="Return the authenticated user profile.",
    responses={200: MeSerializer},
)
class MeAPIView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        serializer = MeSerializer(request.user)
        return Response(serializer.data)

    @extend_schema(
        tags=["Auth"],
        summary="Update the own profile",
        description="Users change their own name and phone. Roles, branch and email are set by an administrator.",
        request=ProfileSerializer,
        responses={200: MeSerializer},
    )
    def patch(self, request):
        serializer = ProfileSerializer(request.user, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return Response(MeSerializer(request.user).data)


@extend_schema(
    tags=["Auth"],
    summary="Change the own password",
    description="Needs the current password. Every other device is signed out; this one goes on with the tokens of the reply.",
    request=ChangePasswordSerializer,
    responses={200: TokensSerializer},
)
class ChangePasswordAPIView(APIView):
    permission_classes = [IsAuthenticated]
    # As for sign-in: a stolen token must not allow guessing the password.
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "auth"

    def post(self, request):
        serializer = ChangePasswordSerializer(data=request.data, context={"request": request})
        serializer.is_valid(raise_exception=True)
        password_reset.set_password(request.user, serializer.validated_data["new_password"])
        token = CustomTokenObtainPairSerializer.get_token(request.user)
        return Response({"access": str(token.access_token), "refresh": str(token)})


class _PerAddress(SimpleRateThrottle):
    """A few messages an hour to one address, whoever asks: nobody fills the mailbox of someone else."""

    scope = "password_mail"

    def get_cache_key(self, request, view):
        email = str(request.data.get("email", "")).strip().lower()
        return self.cache_format % {"scope": self.scope, "ident": email} if email else None


@extend_schema(
    tags=["Auth"],
    summary="Forgot the password",
    description=(
        "Sends a link that works once, for one hour. The reply is the same whether or not there is such a user. "
        "`503` when this server has no e-mail settings."
    ),
    request=ForgotPasswordSerializer,
    responses={204: None},
)
class ForgotPasswordAPIView(APIView):
    authentication_classes = []
    permission_classes = [AllowAny]
    throttle_classes = [ScopedRateThrottle, _PerAddress]
    throttle_scope = "auth"

    def post(self, request):
        body = ForgotPasswordSerializer(data=request.data)
        body.is_valid(raise_exception=True)
        if not password_reset.is_ready():
            return Response({"detail": "This server cannot send e-mail."}, status=status.HTTP_503_SERVICE_UNAVAILABLE)
        password_reset.ask(body.validated_data["email"], body.validated_data["lang"])
        return Response(status=status.HTTP_204_NO_CONTENT)


@extend_schema(
    tags=["Auth"],
    summary="Set a new password with the link",
    description="`uid` and `token` are in the link: `/reset-password#uid.token`. Every device is signed out.",
    request=ResetPasswordSerializer,
    responses={204: None},
)
class ResetPasswordAPIView(APIView):
    authentication_classes = []
    permission_classes = [AllowAny]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "auth"

    def post(self, request):
        body = ResetPasswordSerializer(data=request.data)
        body.is_valid(raise_exception=True)
        password_reset.set_password(body.validated_data["user"], body.validated_data["new_password"])
        return Response(status=status.HTTP_204_NO_CONTENT)


@extend_schema(
    tags=["Auth"],
    summary="Auth context",
    description="Return authentication context including current user, company, and branch.",
    responses={200: ContextSerializer},
)
class ContextAPIView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        company = None
        if request.user.company:
            company = {
                "id": str(request.user.company.id),
                "name": request.user.company.name,
                "vat_registered": request.user.company.vat_registered,
                "lock_prices": request.user.company.lock_prices,
                "vat_rate": str(request.user.company.vat_rate),
                "logo": picture_url(request.user.company.logo),
            }

        branch = None
        if request.user.branch:
            branch = {
                "id": str(request.user.branch.id),
                "name": request.user.branch.name,
            }

        data = {
            "user": request.user,
            "company": company,
            "branch": branch,
        }
        serializer = ContextSerializer(data)
        return Response(serializer.data)


def _uuid_param(request, name):
    value = request.query_params.get(name)
    if not value:
        return None
    try:
        return uuid.UUID(value)
    except ValueError:
        raise ValidationError({name: "Must be a valid UUID."})


@extend_schema_view(
    list=extend_schema(
        summary="List users",
        description=(
            "System admins see every user; company admins see their company's "
            "users except superusers and system admins. Inactive users are included."
        ),
        tags=["Users"],
        parameters=[
            OpenApiParameter(
                "search", OpenApiTypes.STR, OpenApiParameter.QUERY, description="Search email or full name."
            ),
            OpenApiParameter(
                "user_type",
                OpenApiTypes.STR,
                OpenApiParameter.QUERY,
                enum=[choice for choice, _ in User.USER_TYPE_CHOICES],
            ),
            OpenApiParameter("is_active", OpenApiTypes.BOOL, OpenApiParameter.QUERY),
            OpenApiParameter("branch", OpenApiTypes.UUID, OpenApiParameter.QUERY),
            OpenApiParameter(
                "company",
                OpenApiTypes.UUID,
                OpenApiParameter.QUERY,
                description="System admins only; ignored for company admins.",
            ),
        ],
    ),
    retrieve=extend_schema(summary="Retrieve user", tags=["Users"]),
    create=extend_schema(
        summary="Create user",
        description=(
            "Company admins always create users in their own company and cannot "
            "assign the system_admin type."
        ),
        tags=["Users"],
    ),
    update=extend_schema(summary="Update user", tags=["Users"]),
    partial_update=extend_schema(summary="Partially update user", tags=["Users"]),
    destroy=extend_schema(
        summary="Deactivate user",
        description="Set is_active to false. Users are never hard-deleted through the API.",
        tags=["Users"],
    ),
)
class UserViewSet(viewsets.ModelViewSet):
    serializer_class = UserAdminSerializer
    permission_classes = [IsAuthenticated, CanManageUsers]

    def get_queryset(self):
        user = self.request.user
        params = self.request.query_params

        qs = (
            User.objects.select_related("company", "branch")
            .prefetch_related("groups")
            .order_by("full_name", "email")
        )

        if is_system_admin(user):
            company_id = _uuid_param(self.request, "company")
            if company_id:
                qs = qs.filter(company_id=company_id)
        else:
            qs = qs.filter(company_id=user.company_id, is_superuser=False).exclude(
                user_type="system_admin"
            )

        search = params.get("search")
        if search:
            qs = qs.filter(Q(email__icontains=search) | Q(full_name__icontains=search))

        user_type = params.get("user_type")
        if user_type in dict(User.USER_TYPE_CHOICES):
            # A superuser runs the system too, whatever their type says.
            runs = Q(is_superuser=True) if user_type == "system_admin" else Q()
            qs = qs.filter(Q(user_type=user_type) | runs)

        is_active = params.get("is_active")
        if is_active in ("true", "false"):
            qs = qs.filter(is_active=is_active == "true")

        branch_id = _uuid_param(self.request, "branch")
        if branch_id:
            qs = qs.filter(branch_id=branch_id)

        return qs

    def perform_destroy(self, instance):
        try:
            UserAdminService.deactivate_user(instance, actor=self.request.user)
        except DjangoValidationError as exc:
            raise ValidationError(exc.messages) from exc
